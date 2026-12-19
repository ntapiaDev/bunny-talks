import { sha256 } from '@noble/hashes/sha2.js';
import type { IdentityKeyPair } from '@open-e2ee/signal-protocol-sdk/keys';
import { MAX_REGISTRATION_ID, MIN_REGISTRATION_ID } from '@open-e2ee/signal-protocol-sdk/types';
import type { SessionDto } from '@bunny-talks/contracts';
import type {
  AccountVaultAccess,
  Argon2idProvider,
  CryptographicRandomSource,
} from '@bunny-talks/crypto-backup';
import {
  createAccountVault,
  decodeRecoveryPayloadV1,
  encodeEnvelopePassword,
  openAccountVaultForAuthentication,
  openAccountVaultWithPassword,
  openAccountVaultWithRecoveryKey,
  serializeRecoveryPayloadV1,
} from '@bunny-talks/crypto-backup';
import { encodeBase64Url } from '@bunny-talks/crypto-backup/base64url';
import type { SqliteIdentityStore } from '@bunny-talks/crypto-engine/open-e2ee';
import type { PasswordChange } from '@bunny-talks/validation';
import { passwordChangeSchema, sessionDtoSchema } from '@bunny-talks/validation';
import {
  initialBootstrapOperationMetadataKey,
  initializationMetadataKey,
  passwordChangeMetadataKey,
} from './bootstrap-metadata-keys.ts';
import type { ExistingBootstrapMetadataStore } from './bootstrap-operation-metadata.ts';
import {
  compareAndReadMetadata,
  createBootstrapOperationMetadataStore,
} from './bootstrap-operation-metadata.ts';
import type { BootstrapStoreContext } from './bootstrap-store-context.ts';
import { validBootstrapStoreContext } from './bootstrap-store-context.ts';
import type {
  LocalBootstrapAttempt,
  LocalBootstrapHandle,
  LocalBootstrapRequest,
} from './local-bootstrap-capabilities.ts';
import { createBootstrapCapabilityAuthority } from './local-bootstrap-capabilities.ts';
import { LocalStoreCloseError } from './local-store-close-error.ts';
import { createRestrictedSignalStore } from './restricted-signal-store.ts';

interface Dependencies {
  /** Takes exclusive custody of a provably new, reserved store for this context. */
  openFreshStore(
    context: BootstrapStoreContext,
    assertCurrent?: () => void,
  ): Promise<SqliteIdentityStore>;
  /** Takes exclusive custody of the existing store. Must refuse missing files/keys. */
  openExistingStore(context: BootstrapStoreContext): Promise<SqliteIdentityStore>;
  random: CryptographicRandomSource;
  argon2: Argon2idProvider;
}

interface Attempt {
  version: 1;
  account: string;
  device: string;
  vaultId: string;
  status: 'pending' | 'ready';
  registrationId: number;
  publication: string;
}

type Failure = 'CONTEXT' | 'STATE' | 'ACCESS' | 'OUTCOME_UNKNOWN' | 'UNAVAILABLE';

export class LocalCryptoInitializationError extends Error {
  readonly code: Failure;

  constructor(code: Failure) {
    super(`Local cryptographic initialization: ${code}`);
    this.name = 'LocalCryptoInitializationError';
    this.code = code;
  }
}

function snapshotContext(expected: BootstrapStoreContext): BootstrapStoreContext {
  if (!expected || typeof expected !== 'object') {
    throw new LocalCryptoInitializationError('CONTEXT');
  }
  const context = Object.freeze({
    account: expected.account,
    device: expected.device,
    vaultId: expected.vaultId,
  });
  if (!validBootstrapStoreContext(context)) throw new LocalCryptoInitializationError('CONTEXT');
  return context;
}

const { issue: issueBootstrapCapability, recognizes: isOwnedBootstrapCapability } =
  createBootstrapCapabilityAuthority();
export { isOwnedBootstrapCapability };

const ownedStores = new WeakSet<SqliteIdentityStore>();
const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
const encoder = new TextEncoder();
const maxPublicationBytes = 131072;

function acquireStore(store: SqliteIdentityStore): SqliteIdentityStore {
  if (ownedStores.has(store)) throw new LocalCryptoInitializationError('UNAVAILABLE');
  ownedStores.add(store);
  return store;
}

async function releaseStore(store: SqliteIdentityStore): Promise<void> {
  try {
    await store.close();
  } catch {
    // A failed close leaves custody uncertain for this store object.
    throw new LocalStoreCloseError();
  }
  ownedStores.delete(store);
}

function requireProtectedStore(store: SqliteIdentityStore) {
  if (store.protection.atRest !== 'file-cipher') {
    throw new LocalCryptoInitializationError('UNAVAILABLE');
  }
}

async function readReadyAttempt(store: SqliteIdentityStore, context: BootstrapStoreContext) {
  const raw = await store.getMetadata(initializationMetadataKey);
  if (raw === null) throw new LocalCryptoInitializationError('STATE');
  const attempt = readAttempt(raw, context);
  if (attempt.status !== 'ready') throw new LocalCryptoInitializationError('STATE');
  return attempt;
}

async function withExistingBootstrapStore<T>(
  context: BootstrapStoreContext,
  dependencies: Pick<Dependencies, 'openExistingStore'>,
  work: (store: SqliteIdentityStore, attempt: Attempt) => Promise<T>,
): Promise<T> {
  let owned: SqliteIdentityStore | undefined;
  try {
    owned = acquireStore(await dependencies.openExistingStore(context));
    requireProtectedStore(owned);
    return await work(owned, await readReadyAttempt(owned, context));
  } catch (error) {
    if (error instanceof LocalCryptoInitializationError || error instanceof LocalStoreCloseError) {
      throw error;
    }
    throw new LocalCryptoInitializationError('UNAVAILABLE');
  } finally {
    if (owned) await releaseStore(owned);
  }
}

/** Reads durable attempt state for startup routing without opening the SDK client or mutating data. */
export async function inspectExistingLocalInitialization(
  expected: BootstrapStoreContext,
  dependencies: Pick<Dependencies, 'openExistingStore'>,
  requireIdentity = false,
): Promise<{ readonly status: 'pending' | 'ready'; readonly operationMetadata: string | null }> {
  const context = snapshotContext(expected);
  let owned: SqliteIdentityStore | undefined;
  try {
    owned = acquireStore(await dependencies.openExistingStore(context));
    requireProtectedStore(owned);
    const raw = await owned.getMetadata(initializationMetadataKey);
    if (raw === null) throw new LocalCryptoInitializationError('STATE');
    const attempt = readAttempt(raw, context);
    if (requireIdentity) {
      const local = await owned.inspectLocalIdentity();
      if (local.status !== 'complete' || local.identity.registrationId !== attempt.registrationId)
        throw new LocalCryptoInitializationError('STATE');
    }
    return {
      status: attempt.status,
      operationMetadata: await owned.getMetadata(initialBootstrapOperationMetadataKey),
    };
  } catch (error) {
    if (error instanceof LocalCryptoInitializationError || error instanceof LocalStoreCloseError) {
      throw error;
    }
    throw new LocalCryptoInitializationError('UNAVAILABLE');
  } finally {
    if (owned) await releaseStore(owned);
  }
}

function readBootstrapAttempt(
  context: BootstrapStoreContext,
  dependencies: Pick<Dependencies, 'openExistingStore'>,
) {
  return withExistingBootstrapStore(context, dependencies, async (store, attempt) => ({
    publicationBytes: encoder.encode(attempt.publication),
    operationMetadata: await store.getMetadata(initialBootstrapOperationMetadataKey),
  }));
}

/** Protected first-device journal for the internal ordinary-change capability. */
export function createPasswordChangeJournal(
  expected: BootstrapStoreContext,
  session: SessionDto,
  dependencies: Pick<Dependencies, 'openExistingStore'>,
) {
  const context = snapshotContext(expected);
  const actor = sessionDtoSchema.parse(session);
  if (
    actor.accountId !== context.account ||
    actor.deviceId !== context.device ||
    actor.deviceState !== 'authorized'
  )
    throw new LocalCryptoInitializationError('CONTEXT');

  function record(candidate: unknown) {
    const change = passwordChangeSchema.parse(candidate);
    const { request } = change;
    if (request.account !== context.account || request.vaultId !== context.vaultId)
      throw new LocalCryptoInitializationError('CONTEXT');
    return { version: 1, device: actor.deviceId, sessionId: actor.sessionId, change };
  }
  function requireSource(attempt: Attempt, expectedDigest: string) {
    if (digestPublication(encoder.encode(attempt.publication)) !== expectedDigest)
      throw new LocalCryptoInitializationError('STATE');
  }
  return {
    async retain(candidate: PasswordChange) {
      const saved = record(candidate);
      if (saved.change.request.expected.credentialRevision !== actor.credentialRevision)
        throw new LocalCryptoInitializationError('CONTEXT');
      const next = JSON.stringify(saved);
      await withExistingBootstrapStore(context, dependencies, async (store, attempt) => {
        requireSource(attempt, saved.change.expectedPublicationDigest);
        const { acquired, observed } = await compareAndReadMetadata(
          store,
          passwordChangeMetadataKey,
          null,
          next,
        );
        if (observed !== next)
          throw new LocalCryptoInitializationError(
            acquired === false ? 'STATE' : 'OUTCOME_UNKNOWN',
          );
      });
    },
    read(expectedPublicationDigest?: string) {
      return withExistingBootstrapStore(context, dependencies, async (store, attempt) => {
        if (expectedPublicationDigest !== undefined)
          requireSource(attempt, expectedPublicationDigest);
        const raw = await store.getMetadata(passwordChangeMetadataKey);
        if (raw === null) return null;
        if (raw.length > Math.ceil((maxPublicationBytes * 4) / 3) + 4096)
          throw new LocalCryptoInitializationError('STATE');
        const saved = record(JSON.parse(raw).change);
        if (JSON.stringify(saved) !== raw) throw new LocalCryptoInitializationError('STATE');
        return saved.change;
      });
    },
  };
}

/** Opens SQLCipher only for a snapshot read or a journal CAS with readback. */
export function createExistingBootstrapMetadataCapability(
  expected: BootstrapStoreContext,
  dependencies: Pick<Dependencies, 'openExistingStore'>,
): ExistingBootstrapMetadataStore {
  const context = snapshotContext(expected);
  return issueBootstrapCapability({
    context,
    ...createBootstrapOperationMetadataStore(
      (work, expectedDigest) =>
        withExistingBootstrapStore(context, dependencies, (store, attempt) => {
          if (
            expectedDigest !== undefined &&
            expectedDigest !== digestPublication(encoder.encode(attempt.publication))
          ) {
            throw new LocalCryptoInitializationError('STATE');
          }
          return work(store);
        }),
      () => undefined,
    ),
    readAttempt: () => readBootstrapAttempt(context, dependencies),
  });
}

function createBootstrapStoreLifetime() {
  let closed = false;
  const pending = new Set<Promise<void>>();
  function assertAvailable() {
    if (closed) throw new LocalCryptoInitializationError('UNAVAILABLE');
  }
  return {
    assertAvailable,
    async run<T>(work: () => Promise<T>): Promise<T> {
      assertAvailable();
      let finish!: () => void;
      const operation = new Promise<void>((resolve) => {
        finish = resolve;
      });
      pending.add(operation);
      try {
        const value = await work();
        assertAvailable();
        return value;
      } finally {
        pending.delete(operation);
        finish();
      }
    },
    async drain() {
      closed = true;
      await Promise.all(pending);
    },
  };
}

function bytesEqual(left: Uint8Array, right: Uint8Array): boolean {
  return left.length === right.length && left.every((value, index) => value === right[index]);
}

function digestPublication(bytes: Uint8Array): string {
  return encodeBase64Url(sha256(bytes));
}

function validRegistrationId(id: unknown): id is number {
  return (
    typeof id === 'number' &&
    Number.isSafeInteger(id) &&
    id >= MIN_REGISTRATION_ID &&
    id <= MAX_REGISTRATION_ID
  );
}

function readAttempt(raw: string, context: BootstrapStoreContext): Attempt {
  if (raw.length > 6 * maxPublicationBytes + 512) {
    throw new LocalCryptoInitializationError('STATE');
  }
  let value: Partial<Attempt> | null;
  try {
    value = JSON.parse(raw) as Partial<Attempt> | null;
  } catch {
    throw new LocalCryptoInitializationError('STATE');
  }
  if (
    !value ||
    value.version !== 1 ||
    (value.status !== 'pending' && value.status !== 'ready') ||
    !validRegistrationId(value.registrationId) ||
    typeof value.publication !== 'string' ||
    value.publication.length === 0 ||
    value.publication.length > maxPublicationBytes ||
    typeof value.account !== 'string' ||
    typeof value.device !== 'string' ||
    typeof value.vaultId !== 'string'
  ) {
    throw new LocalCryptoInitializationError('STATE');
  }
  const attempt: Attempt = {
    version: 1,
    account: value.account,
    device: value.device,
    vaultId: value.vaultId,
    status: value.status,
    registrationId: value.registrationId,
    publication: value.publication,
  };
  // Exact canonical bytes reject duplicate, missing and additional properties.
  if (JSON.stringify(attempt) !== raw) throw new LocalCryptoInitializationError('STATE');
  if (
    attempt.account !== context.account ||
    attempt.device !== context.device ||
    attempt.vaultId !== context.vaultId
  ) {
    throw new LocalCryptoInitializationError('CONTEXT');
  }
  return attempt;
}

async function persistAttempt(store: SqliteIdentityStore, prior: string | null, next: string) {
  try {
    await store.compareAndSetMetadata(initializationMetadataKey, prior, next);
  } catch {
    // The durable read decides whether a reported failure followed a commit.
  }
  try {
    if ((await store.getMetadata(initializationMetadataKey)) === next) return;
  } catch {
    // Report an uncertain write while the store cannot be read.
  }
  throw new LocalCryptoInitializationError('OUTCOME_UNKNOWN');
}

async function prepareAttempt(
  context: BootstrapStoreContext,
  request: Extract<LocalBootstrapRequest, { mode: 'create' }>,
  { random, argon2 }: Dependencies,
) {
  const [
    { generateIdentityKeyPair, generateRegistrationId },
    { prepareImportedIdentity, decodeExportedIdentityKeyPairs },
  ] = await Promise.all([
    import('@open-e2ee/signal-protocol-sdk/keys'),
    import('@bunny-talks/crypto-engine/open-e2ee'),
  ]);
  const generated = await generateIdentityKeyPair();
  let registrationId = generated.registrationId;
  while (!validRegistrationId(registrationId)) registrationId = await generateRegistrationId();
  const identity = prepareImportedIdentity(generated, registrationId);
  const keys = decodeExportedIdentityKeyPairs(identity);
  try {
    const payload = serializeRecoveryPayloadV1({ identity: keys, archiveKeys: [] });
    if (!payload.ok) throw new LocalCryptoInitializationError('STATE');
    try {
      const bytes = await createAccountVault(
        context,
        request.password,
        request.credentialDescriptor,
        request.recoveryKey,
        payload.bytes,
        random,
        argon2,
      );
      const attempt: Attempt = {
        version: 1,
        ...context,
        status: 'pending',
        registrationId,
        publication: decoder.decode(bytes),
      };
      return { attempt, identity };
    } finally {
      payload.bytes.fill(0);
    }
  } finally {
    for (const bytes of Object.values(keys)) bytes.fill(0);
  }
}

async function openVaultIdentity(
  publication: Uint8Array,
  registrationId: number,
  context: BootstrapStoreContext,
  access: AccountVaultAccess,
  argon2: Argon2idProvider,
): Promise<IdentityKeyPair> {
  const opened =
    access.type === 'password'
      ? await openAccountVaultWithPassword(publication, access.password, context, argon2)
      : await openAccountVaultWithRecoveryKey(publication, access.recoveryKey, context);
  if (!opened.ok) throw new LocalCryptoInitializationError('ACCESS');
  return decodeInitialVaultIdentity(opened, registrationId);
}

async function decodeInitialVaultIdentity(
  opened: Extract<Awaited<ReturnType<typeof openAccountVaultWithPassword>>, { ok: true }>,
  registrationId: number,
): Promise<IdentityKeyPair> {
  try {
    const revisions = opened.revisions;
    if (
      revisions.generation !== 1 ||
      revisions.contentRevision !== 1 ||
      revisions.passwordRevision !== 1 ||
      revisions.recoveryRevision !== 1
    ) {
      throw new LocalCryptoInitializationError('STATE');
    }
    return await decodeRecoveryIdentity(opened.plaintext, registrationId);
  } finally {
    opened.plaintext.fill(0);
  }
}

async function decodeRecoveryIdentity(
  plaintext: Uint8Array,
  registrationId: number,
): Promise<IdentityKeyPair> {
  const decoded = decodeRecoveryPayloadV1(plaintext);
  if (!decoded.ok) throw new LocalCryptoInitializationError('STATE');
  const { identity, archiveKeys } = decoded.payload;
  try {
    if (archiveKeys.length !== 0) throw new LocalCryptoInitializationError('STATE');
    const { prepareImportedIdentityFromKeyPairs } =
      await import('@bunny-talks/crypto-engine/open-e2ee');
    return prepareImportedIdentityFromKeyPairs(identity, registrationId);
  } finally {
    for (const key of Object.values(identity)) key.fill(0);
    for (const entry of archiveKeys) entry.key.fill(0);
  }
}

function matchesLocalIdentity(
  state: Awaited<ReturnType<SqliteIdentityStore['inspectLocalIdentity']>>,
  expected: IdentityKeyPair,
): boolean {
  if (state.status !== 'complete') return false;
  const stored = state.identity;
  return (
    stored.registrationId === expected.registrationId &&
    stored.dhKey.publicKey === expected.dhKey.publicKey &&
    stored.dhKey.privateKey === expected.dhKey.privateKey &&
    stored.signingKey.publicKey === expected.signingKey.publicKey &&
    stored.signingKey.privateKey === expected.signingKey.privateKey
  );
}

async function completeInitialization(
  store: SqliteIdentityStore,
  context: BootstrapStoreContext,
  request: Exclude<LocalBootstrapRequest, { mode: 'replay' }>,
  dependencies: Dependencies,
  prepared?: Awaited<ReturnType<typeof prepareAttempt>>,
) {
  const existing = await store.getMetadata(initializationMetadataKey);
  const local = await store.inspectLocalIdentity();
  let pending: string;
  let attempt: Attempt;
  let identity: IdentityKeyPair;
  if (request.mode === 'create') {
    if (existing !== null || local.status !== 'absent') {
      throw new LocalCryptoInitializationError('STATE');
    }
    ({ attempt, identity } = prepared ?? (await prepareAttempt(context, request, dependencies)));
    pending = JSON.stringify(attempt);
    await persistAttempt(store, null, pending);
  } else {
    if (existing === null) throw new LocalCryptoInitializationError('STATE');
    pending = existing;
    attempt = readAttempt(existing, context);
    identity = await openVaultIdentity(
      encoder.encode(attempt.publication),
      attempt.registrationId,
      context,
      request.access,
      dependencies.argon2,
    );
  }
  if (attempt.status === 'pending' && local.status === 'absent') {
    try {
      await store.initializeLocalIdentityIfAbsent(identity);
    } catch {
      // The write may already have committed. Decide from storage before proceeding.
    }
    const observed = await store.inspectLocalIdentity().catch(() => undefined);
    if (!observed || observed.status === 'absent') {
      throw new LocalCryptoInitializationError('OUTCOME_UNKNOWN');
    }
    if (!matchesLocalIdentity(observed, identity)) {
      throw new LocalCryptoInitializationError('STATE');
    }
  } else if (!matchesLocalIdentity(local, identity)) {
    throw new LocalCryptoInitializationError('STATE');
  }
  const ready = JSON.stringify({ ...attempt, status: 'ready' });
  if (attempt.status === 'pending') await persistAttempt(store, pending, ready);
  if (
    (await store.getMetadata(initializationMetadataKey)) !== ready ||
    !matchesLocalIdentity(await store.inspectLocalIdentity(), identity)
  ) {
    throw new LocalCryptoInitializationError('STATE');
  }
  return attempt;
}

export async function initializeLocalCrypto(
  expected: BootstrapStoreContext,
  input: LocalBootstrapRequest,
  dependencies: Dependencies,
): Promise<LocalBootstrapHandle> {
  const { bootstrap, close } = await openLocalCrypto(expected, input, dependencies);
  return { bootstrap, close: () => close() };
}

/** Experimental access for diagnostics and tests that exercise the protocol and its store. */
export async function initializeLocalCryptoForQualification(
  context: BootstrapStoreContext,
  request: Exclude<LocalBootstrapRequest, { mode: 'replay' }>,
  dependencies: Dependencies,
) {
  const local = await openLocalCrypto(context, request, dependencies);
  try {
    const { createSignalProtocolClient } = await import('@open-e2ee/signal-protocol-sdk/client');
    const storage = createRestrictedSignalStore(local.store);
    const client = await createSignalProtocolClient({
      identity: { userId: local.bootstrap.context.account, enablePniKeys: false },
      adapters: { storage },
    });
    let closing: Promise<void> | undefined;
    return {
      status: 'ready' as const,
      publication: local.bootstrap.publication,
      storage,
      client,
      bootstrap: local.bootstrap,
      close() {
        closing ??= local.close(() => client.stop());
        return closing;
      },
    };
  } catch (error) {
    await local.close();
    if (error instanceof LocalCryptoInitializationError || error instanceof LocalStoreCloseError)
      throw error;
    throw new LocalCryptoInitializationError('UNAVAILABLE');
  }
}

async function openLocalCrypto(
  expected: BootstrapStoreContext,
  input: LocalBootstrapRequest,
  dependencies: Dependencies,
) {
  const context = snapshotContext(expected);
  if (input.mode === 'create') {
    try {
      encodeEnvelopePassword(input.password).fill(0);
      if (input.recoveryKey.length !== 32 || typeof input.credentialDescriptor !== 'string')
        throw new Error();
    } catch {
      throw new LocalCryptoInitializationError('ACCESS');
    }
  }
  const request: LocalBootstrapRequest =
    input.mode === 'create'
      ? {
          mode: 'create',
          password: input.password,
          recoveryKey: Uint8Array.from(input.recoveryKey),
          credentialDescriptor: input.credentialDescriptor,
          ...(input.assertCurrent && { assertCurrent: input.assertCurrent }),
        }
      : input.mode === 'replay'
        ? input
        : {
            mode: 'resume',
            access:
              input.access.type === 'password'
                ? { type: 'password', password: input.access.password }
                : { type: 'recovery', recoveryKey: Uint8Array.from(input.access.recoveryKey) },
          };
  const recoveryKey =
    request.mode === 'create'
      ? request.recoveryKey
      : request.mode === 'resume' && request.access.type === 'recovery'
        ? request.access.recoveryKey
        : undefined;
  let owned: SqliteIdentityStore | undefined;
  try {
    const assertCurrent = request.mode === 'create' ? request.assertCurrent : undefined;
    let prepared;
    if (request.mode === 'create' && assertCurrent) {
      // Keep cancellation during the KDF on the non-durable side of the reservation.
      assertCurrent();
      prepared = await prepareAttempt(context, request, dependencies);
      assertCurrent();
    }
    const store = acquireStore(
      request.mode === 'create'
        ? await dependencies.openFreshStore(context, assertCurrent)
        : await dependencies.openExistingStore(context),
    );
    owned = store;
    requireProtectedStore(store);
    const attempt =
      request.mode === 'replay'
        ? await readReadyAttempt(store, context)
        : await completeInitialization(store, context, request, dependencies, prepared);
    const verificationPublication = encoder.encode(attempt.publication);
    const localRegistrationId = attempt.registrationId;
    const lifetime = createBootstrapStoreLifetime();
    const publicationDigest = digestPublication(verificationPublication);
    async function verifyOpenedIdentity(access: AccountVaultAccess) {
      const recovered = await openVaultIdentity(
        verificationPublication,
        localRegistrationId,
        context,
        access,
        dependencies.argon2,
      );
      await requireMatchingIdentity(recovered);
    }

    async function requireMatchingIdentity(recovered: IdentityKeyPair) {
      lifetime.assertAvailable();
      if (!matchesLocalIdentity(await store.inspectLocalIdentity(), recovered)) {
        throw new LocalCryptoInitializationError('STATE');
      }
    }

    function requirePublication(input: {
      account: string;
      vaultId: string;
      publicationBytes: Uint8Array;
    }) {
      if (
        input.account !== context.account ||
        input.vaultId !== context.vaultId ||
        !(input.publicationBytes instanceof Uint8Array) ||
        !bytesEqual(input.publicationBytes, verificationPublication)
      )
        throw new LocalCryptoInitializationError('ACCESS');
    }

    const bootstrap = issueBootstrapCapability<LocalBootstrapAttempt>({
      context,
      publicationDigest,
      get publication() {
        lifetime.assertAvailable();
        return Uint8Array.from(verificationPublication);
      },
      bootstrapOperationMetadata: Object.freeze(
        createBootstrapOperationMetadataStore(
          (work, expectedDigest) =>
            lifetime.run(() => {
              if (expectedDigest !== undefined && expectedDigest !== publicationDigest) {
                throw new LocalCryptoInitializationError('STATE');
              }
              return work(store);
            }),
          lifetime.assertAvailable,
        ),
      ),
      async verifyRecoveryKey(input: {
        readonly account: string;
        readonly vaultId: string;
        readonly publicationBytes: Uint8Array;
        readonly recoveryKey: Uint8Array;
      }) {
        return lifetime.run(async () => {
          requirePublication(input);
          const key = input.recoveryKey;
          if (!(key instanceof Uint8Array) || key.length !== 32) {
            throw new LocalCryptoInitializationError('ACCESS');
          }
          const recoveryKey = Uint8Array.from(key);
          try {
            await verifyOpenedIdentity({ type: 'recovery', recoveryKey });
            return {
              method: 'account-vault-v1-recovery-open' as const,
              account: context.account,
              vaultId: context.vaultId,
              publicationDigest,
              recoveryRevision: 1 as const,
            };
          } finally {
            recoveryKey.fill(0);
          }
        });
      },
      async verifyActivationPassword(input: {
        readonly account: string;
        readonly vaultId: string;
        readonly publicationBytes: Uint8Array;
        readonly password: string;
        readonly credentialDescriptor: string;
      }) {
        return lifetime.run(async () => {
          requirePublication(input);
          const password = input.password;
          try {
            encodeEnvelopePassword(password).fill(0);
          } catch {
            throw new LocalCryptoInitializationError('ACCESS');
          }
          const opened = await openAccountVaultForAuthentication(
            verificationPublication,
            password,
            input.credentialDescriptor,
            context,
            dependencies.argon2,
          );
          const credentialSecret = opened.credentialSecret;
          try {
            if (!opened.ok || !credentialSecret) {
              if (opened.ok) opened.plaintext.fill(0);
              throw new LocalCryptoInitializationError('ACCESS');
            }
            const recovered = await decodeInitialVaultIdentity(opened, localRegistrationId);
            await requireMatchingIdentity(recovered);
          } catch (error) {
            credentialSecret?.fill(0);
            throw error;
          }
          return {
            method: 'account-vault-v1-password-open' as const,
            account: context.account,
            vaultId: context.vaultId,
            publicationDigest,
            credentialSecret,
          };
        });
      },
    });

    let closing: Promise<void> | undefined;
    return {
      store,
      bootstrap,
      close(stop?: () => Promise<void>) {
        closing ??= (async () => {
          await lifetime.drain();
          verificationPublication.fill(0);
          try {
            await stop?.();
          } finally {
            await releaseStore(store);
          }
        })();
        return closing;
      },
    };
  } catch (error) {
    if (owned) await releaseStore(owned);
    if (error instanceof LocalCryptoInitializationError || error instanceof LocalStoreCloseError) {
      throw error;
    }
    throw new LocalCryptoInitializationError('UNAVAILABLE');
  } finally {
    recoveryKey?.fill(0);
  }
}
