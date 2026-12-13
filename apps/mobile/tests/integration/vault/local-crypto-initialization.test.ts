import { fork, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import { createSignalProtocolClient } from '@open-e2ee/signal-protocol-sdk/client';
import { base64ToBytes } from '@open-e2ee/signal-protocol-sdk/encoding';
import {
  generateEcOneTimePreKeys,
  generateEcSignedPreKey,
  generateIdentityKeyPair,
  generateKyberLastResortPreKey,
} from '@open-e2ee/signal-protocol-sdk/keys';
import { inMemoryStore } from '@open-e2ee/signal-protocol-sdk/local/store/memory';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createAccountVault,
  generateRecoveryKey,
  openAccountVaultWithPassword,
  openAccountVaultWithRecoveryKey,
} from '@bunny-talks/crypto-backup';
import { decodeRecoveryPayloadV1, serializeRecoveryPayloadV1 } from '@bunny-talks/crypto-backup';
import {
  initialBootstrapOperationMetadataKey,
  initializationMetadataKey as key,
} from '../../../src/vault/bootstrap/bootstrap-metadata-keys';
import {
  createExistingBootstrapMetadataCapability,
  initializeLocalCrypto,
  initializeLocalCryptoForQualification,
  inspectExistingLocalInitialization,
} from '../../../src/vault/bootstrap/local-crypto-initialization';
import {
  createNodeInitializationScenario,
  matchesLocalIdentity,
  readInitializationFields as fields,
  readLocalIdentity,
} from './fixtures/local-initialization-scenario';
import type { nodeInitializationFixture } from './fixtures/node-local-initialization';
import { context, credentialDescriptor, password } from './fixtures/node-local-initialization';

type Fixture = ReturnType<typeof nodeInitializationFixture>;
type Store = Awaited<ReturnType<Fixture['openFreshStore']>>;
type Phase = 'reservation' | 'identity' | 'ready';
type Fault = (phase: Phase, timing: 'before' | 'after', value?: string | null) => void;

function monitor(store: Store, fault: Fault) {
  const compare = store.compareAndSetMetadata.bind(store);
  vi.spyOn(store, 'compareAndSetMetadata').mockImplementation(async (name, previous, next) => {
    const phase = previous === null ? 'reservation' : 'ready';
    fault(phase, 'before', next);
    const result = await compare(name, previous, next);
    fault(phase, 'after', next);
    return result;
  });
  const write = store.initializeLocalIdentityIfAbsent.bind(store);
  vi.spyOn(store, 'initializeLocalIdentityIfAbsent').mockImplementation(async (...input) => {
    fault('identity', 'before');
    const result = await write(...input);
    fault('identity', 'after');
    return result;
  });
  return store;
}

const interruptionFixture = fileURLToPath(
  new URL('./fixtures/local-initialization-interruption.mjs', import.meta.url),
);

async function startFixtureProcess(
  directory: string,
  phase: Phase | 'busy' | 'identity-uncommitted',
) {
  const child = spawn(process.execPath, [interruptionFixture, directory, phase], {
    stdio: 'ignore',
  });
  return once(child, 'exit');
}

describe('local cryptographic initialization with SQLCipher', () => {
  let scenario: Awaited<ReturnType<typeof createNodeInitializationScenario>>;
  let directory: string;
  let fixture: Fixture;
  let recoveryKey: Uint8Array;
  let close: (() => Promise<void>)[];
  let inspect: typeof scenario.inspect;

  beforeEach(async () => {
    scenario = await createNodeInitializationScenario();
    ({ directory, fixture, recoveryKey, close, inspect } = scenario);
  });

  afterEach(() => scenario?.dispose());

  const create = (dependencies = fixture, secret = recoveryKey) =>
    initializeLocalCryptoForQualification(
      context,
      { mode: 'create', credentialDescriptor, password, recoveryKey: secret },
      dependencies,
    );
  const resume = (dependencies = fixture) =>
    initializeLocalCryptoForQualification(
      context,
      { mode: 'resume', access: { type: 'password', password } },
      dependencies,
    );

  async function seedBootstrapJournal(
    status: 'pending' | 'ready',
    archiveKeys: { version: number; key: Uint8Array }[],
  ) {
    const identity = { ...(await generateIdentityKeyPair()), registrationId: 41 };
    // Populate the durable V1 state without going through the current initializer.
    const keys = {
      dhPublicKey: base64ToBytes(identity.dhKey.publicKey),
      dhPrivateKey: base64ToBytes(identity.dhKey.privateKey),
      signingPublicKey: base64ToBytes(identity.signingKey.publicKey),
      signingPrivateKey: base64ToBytes(identity.signingKey.privateKey),
    };
    const encoded = serializeRecoveryPayloadV1({ identity: keys, archiveKeys });
    if (!encoded.ok) throw new Error(encoded.code);
    const publication = await createAccountVault(
      context,
      password,
      credentialDescriptor,
      recoveryKey,
      encoded.bytes,
      fixture.random,
      fixture.argon2,
    ).finally(() => {
      encoded.bytes.fill(0);
      for (const rawKey of Object.values(keys)) rawKey.fill(0);
    });
    const raw = JSON.stringify({
      version: 1,
      ...context,
      status,
      registrationId: identity.registrationId,
      publication: new TextDecoder().decode(publication),
    });
    const store = await fixture.openFreshStore();
    try {
      await store.setMetadata(key, raw);
      if (status === 'ready') await store.storeIdentityKey(identity, 'aci');
    } finally {
      await store.close();
    }
    return { identity, raw, publication };
  }

  it('resumes an existing V1 journal and its exact registration from SQLCipher', async () => {
    const { identity, raw, publication } = await seedBootstrapJournal('ready', []);
    const resumed = await initializeLocalCrypto(
      context,
      { mode: 'resume', access: { type: 'recovery', recoveryKey } },
      fixture,
    );
    try {
      expect(Object.keys(resumed).sort()).toEqual(['bootstrap', 'close']);
      expect(resumed.bootstrap.publication).toEqual(publication);
    } finally {
      await resumed.close();
    }
    const persisted = await inspect();
    expect(persisted.raw === raw).toBe(true);
    expect(matchesLocalIdentity(persisted.local, identity)).toBe(true);
  });

  it('refuses archive roots before installing a pending bootstrap identity', async () => {
    const { raw } = await seedBootstrapJournal('pending', [
      { version: 1, key: new Uint8Array(32).fill(17) },
    ]);
    await expect(
      initializeLocalCrypto(
        context,
        { mode: 'resume', access: { type: 'recovery', recoveryKey } },
        fixture,
      ),
    ).rejects.toMatchObject({ code: 'STATE' });
    const reopened = await fixture.openExistingStore();
    try {
      expect(await reopened.getMetadata(key)).toBe(raw);
      expect(await reopened.inspectLocalIdentity('aci')).toMatchObject({ status: 'absent' });
    } finally {
      await reopened.close();
    }
  });

  it('inspects an interrupted reservation as pending without repairing or replacing it', async () => {
    expect(await startFixtureProcess(directory, 'reservation')).toEqual([null, 'SIGKILL']);
    const before = await inspect();
    const state = await inspectExistingLocalInitialization(context, fixture);
    const after = await inspect();
    expect(state).toEqual({ status: 'pending', operationMetadata: null });
    expect(after.raw).toBe(before.raw);
    expect(after.local).toEqual(before.local);
  }, 15000);

  it('inspects a ready attempt without constructing or exposing an SDK client', async () => {
    const ready = await create();
    await ready.close();
    const closeStore = vi.fn();
    const dependencies = {
      ...fixture,
      async openExistingStore() {
        const store = await fixture.openExistingStore();
        const close = store.close.bind(store);
        vi.spyOn(store, 'close').mockImplementation(async () => {
          closeStore();
          await close();
        });
        return store;
      },
    };
    await expect(inspectExistingLocalInitialization(context, dependencies)).resolves.toEqual({
      status: 'ready',
      operationMetadata: null,
    });
    expect(closeStore).toHaveBeenCalledOnce();
  }, 15000);

  it('closes SQLCipher when startup inspection rejects partial initialization metadata', async () => {
    const ready = await create();
    await ready.close();
    const closeStore = vi.fn();
    const dependencies = {
      ...fixture,
      async openExistingStore() {
        const store = await fixture.openExistingStore();
        await store.setMetadata(key, '{malformed');
        const close = store.close.bind(store);
        vi.spyOn(store, 'close').mockImplementation(async () => {
          closeStore();
          await close();
        });
        return store;
      },
    };
    await expect(inspectExistingLocalInitialization(context, dependencies)).rejects.toMatchObject({
      code: 'STATE',
    });
    expect(closeStore).toHaveBeenCalledOnce();
  }, 15000);

  it('reserves one of two candidates and opens the exact publication through both real envelopes', async () => {
    const argon2 = { derive: vi.fn(fixture.argon2.derive) };
    let reserved: string | null | undefined;
    let store: Store | undefined;
    const dependencies = {
      ...fixture,
      argon2,
      async openFreshStore() {
        store = monitor(await fixture.openFreshStore(), (phase, timing, value) => {
          if (phase === 'reservation' && timing === 'after') reserved = value;
        });
        const setLogger = store.setLogger.bind(store);
        vi.spyOn(store, 'setLogger').mockImplementation((logger) => {
          expect(store?.initializeLocalIdentityIfAbsent).toHaveBeenCalledTimes(1);
          expect(store?.compareAndSetMetadata).toHaveBeenCalledTimes(2);
          setLogger(logger);
        });
        return store;
      },
    };
    const otherKey = await generateRecoveryKey(fixture.random);
    try {
      const results = await Promise.allSettled([
        create(dependencies),
        create(dependencies, otherKey),
      ]);
      const [winner] = results.filter((item) => item.status === 'fulfilled');
      if (winner) close.push(winner.value.close);
      expect(results.filter((item) => item.status === 'fulfilled')).toHaveLength(1);
      expect(results.filter((item) => item.status === 'rejected')).toHaveLength(1);
      expect(winner).toBeDefined();
      const ready = winner!.value;
      expect(ready.client.address().deviceId).toBe(1);
      await expect(fixture.openExistingStore()).rejects.toMatchObject({ code: 'INVALID_STATE' });
      expect(await startFixtureProcess(directory, 'busy')).toEqual([0, null]);
      expect(argon2.derive).toHaveBeenCalledTimes(1);
      const publication = new TextDecoder().decode(ready.publication);
      expect(publication === fields(reserved ?? null).publication).toBe(true);
      const opened = await openAccountVaultWithPassword(
        ready.publication,
        password,
        context,
        fixture.argon2,
      );
      const keyResults = await Promise.all([
        openAccountVaultWithRecoveryKey(ready.publication, recoveryKey, context),
        openAccountVaultWithRecoveryKey(ready.publication, otherKey, context),
      ]);
      expect(keyResults.map((item) => item.ok)).toEqual([
        results[0]?.status === 'fulfilled',
        results[1]?.status === 'fulfilled',
      ]);
      try {
        expect(opened.ok).toBe(true);
        if (opened.ok) {
          const decoded = decodeRecoveryPayloadV1(opened.plaintext);
          expect(decoded.ok && decoded.payload.archiveKeys.length === 0).toBe(true);
          if (decoded.ok)
            for (const bytes of Object.values(decoded.payload.identity)) bytes.fill(0);
        }
      } finally {
        for (const item of [opened, ...keyResults]) if (item.ok) item.plaintext.fill(0);
      }
      await ready.close();
      const durable = await inspect();
      expect(fields(durable.raw).publication === publication).toBe(true);
      expect(fields(durable.raw).status).toBe('ready');
    } finally {
      otherKey.fill(0);
    }
  }, 15000);

  it.each([
    ['account', { toString: () => context.account }],
    ['device', { toString: () => context.device }],
    ['vaultId', { toString: () => context.vaultId }],
    ['account', 123],
  ] as const)('refuses invalid type for %s before opening a store', async (field, value) => {
    // Runtime input deliberately violates the TypeScript contract.
    const invalid = { ...context, [field]: value } as typeof context;
    const dependencies = {
      ...fixture,
      openFreshStore: vi.fn(fixture.openFreshStore),
      openExistingStore: vi.fn(fixture.openExistingStore),
    };
    await expect(
      initializeLocalCryptoForQualification(
        invalid,
        { mode: 'create', credentialDescriptor, password, recoveryKey },
        dependencies,
      ),
    ).rejects.toMatchObject({ code: 'CONTEXT' });
    await expect(inspectExistingLocalInitialization(invalid, dependencies)).rejects.toMatchObject({
      code: 'CONTEXT',
    });
    expect(() => createExistingBootstrapMetadataCapability(invalid, dependencies)).toThrow(
      'CONTEXT',
    );
    expect(dependencies.openFreshStore).not.toHaveBeenCalled();
    expect(dependencies.openExistingStore).not.toHaveBeenCalled();
  });

  it.each(['reservation', 'identity-uncommitted', 'identity', 'ready'] as const)(
    'reopens after SIGKILL at %s and performs only the missing writes',
    async (phase) => {
      const result = await startFixtureProcess(directory, phase);
      expect(result).toEqual([null, 'SIGKILL']);
      const before = await inspect();
      expect(fields(before.raw).status).toBe(phase === 'ready' ? 'ready' : 'pending');
      const beforeCommit = phase === 'reservation' || phase === 'identity-uncommitted';
      expect(before.local.identity !== null).toBe(!beforeCommit);
      const writes: Phase[] = [];
      const ready = await resume({
        ...fixture,
        openExistingStore: async () =>
          monitor(await fixture.openExistingStore(), (name, timing) => {
            if (timing === 'after') writes.push(name);
          }),
      });
      close.push(ready.close);
      expect(writes).toEqual(
        beforeCommit ? ['identity', 'ready'] : phase === 'identity' ? ['ready'] : [],
      );
      expect(new TextDecoder().decode(ready.publication) === fields(before.raw).publication).toBe(
        true,
      );
      await ready.close();
      const after = await inspect();
      expect(fields(after.raw).status).toBe('ready');
      expect(after.local.registrationId).toBe(fields(before.raw).registrationId);
      if (before.local.identity)
        expect(matchesLocalIdentity(after.local, before.local.identity)).toBe(true);
    },
    15000,
  );

  it.each([
    ['reservation', 'before'],
    ['reservation', 'after'],
    ['identity', 'before'],
    ['identity', 'after'],
    ['ready', 'before'],
    ['ready', 'after'],
  ] as const)(
    'reconciles uncertainty on %s %s the write',
    async (phase, timing) => {
      const dependency = {
        ...fixture,
        openFreshStore: async () =>
          monitor(await fixture.openFreshStore(), (candidate, when) => {
            if (candidate === phase && when === timing) throw new Error('Synthetic write fault');
          }),
      };
      if (timing === 'after') {
        const result = await create(dependency);
        close.push(result.close);
        await result.close();
        expect(fields((await inspect()).raw).status).toBe('ready');
        return;
      }
      await expect(create(dependency)).rejects.toMatchObject({ code: 'OUTCOME_UNKNOWN' });
      const before = await inspect();
      if (phase === 'reservation') {
        expect(before.raw).toBeNull();
        expect(before.local.identity).toBeNull();
        await expect(resume()).rejects.toMatchObject({ code: 'STATE' });
        return;
      }
      expect(fields(before.raw).status).toBe('pending');
      expect(before.local.hasIdentity).toBe(phase === 'ready');
      const result = await resume();
      close.push(result.close);
      expect(new TextDecoder().decode(result.publication) === fields(before.raw).publication).toBe(
        true,
      );
    },
    15000,
  );

  it.each(['reservation', 'identity', 'ready'] as const)(
    'leaves an unreadable %s outcome for the next owner to reconcile',
    async (phase) => {
      let started = false;
      const dependencies = {
        ...fixture,
        async openFreshStore() {
          let unreadable = false;
          const store = monitor(await fixture.openFreshStore(), (current, timing) => {
            if (current === phase && timing === 'after') {
              unreadable = true;
              throw new Error('Synthetic lost write response');
            }
          });
          const metadata = store.getMetadata.bind(store);
          vi.spyOn(store, 'getMetadata').mockImplementation(async (name) => {
            if (unreadable) throw new Error('Synthetic lost connection');
            return metadata(name);
          });
          const identity = store.inspectLocalIdentity.bind(store);
          vi.spyOn(store, 'inspectLocalIdentity').mockImplementation(async (type) => {
            if (unreadable) throw new Error('Synthetic lost connection');
            return identity(type);
          });
          vi.spyOn(store, 'setLogger').mockImplementation(() => {
            started = true;
          });
          return store;
        },
      };
      await expect(create(dependencies)).rejects.toMatchObject({ code: 'OUTCOME_UNKNOWN' });
      expect(started).toBe(false);
      const durable = await inspect();
      const ready = await resume();
      close.push(ready.close);
      expect(new TextDecoder().decode(ready.publication) === fields(durable.raw).publication).toBe(
        true,
      );
      if (durable.local.identity) {
        expect(
          matchesLocalIdentity(await readLocalIdentity(ready.storage), durable.local.identity),
        ).toBe(true);
      }
    },
    15000,
  );

  it('refuses an absent store on resume and leaves its namespace available for creation', async () => {
    await expect(resume()).rejects.toMatchObject({ code: 'UNAVAILABLE' });
    const ready = await create();
    close.push(ready.close);
    expect(ready.status).toBe('ready');
  });

  it('verifies the exact recovery envelope against the locally imported identity without another KDF', async () => {
    const derive = vi.fn(fixture.argon2.derive);
    const ready = await create({ ...fixture, argon2: { derive } });
    close.push(ready.close);
    const countAfterCreation = derive.mock.calls.length;
    const proof = await ready.bootstrap.verifyRecoveryKey({
      account: context.account,
      vaultId: context.vaultId,
      publicationBytes: Uint8Array.from(ready.publication),
      recoveryKey,
    });
    expect(proof).toEqual({
      method: 'account-vault-v1-recovery-open',
      account: context.account,
      vaultId: context.vaultId,
      publicationDigest: createHash('sha256').update(ready.publication).digest('base64url'),
      recoveryRevision: 1,
    });
    expect(derive).toHaveBeenCalledTimes(countAfterCreation);
    await expect(
      ready.bootstrap.verifyRecoveryKey({
        account: context.account,
        vaultId: context.vaultId,
        publicationBytes: Uint8Array.from(ready.publication),
        recoveryKey: new Uint8Array(32).fill(9),
      }),
    ).rejects.toThrow();
    const changed = Uint8Array.from(ready.publication);
    changed[0] = changed[0]! ^ 1;
    await expect(
      ready.bootstrap.verifyRecoveryKey({
        account: context.account,
        vaultId: context.vaultId,
        publicationBytes: changed,
        recoveryKey,
      }),
    ).rejects.toThrow();
    expect(derive).toHaveBeenCalledTimes(countAfterCreation);
  });

  it('rejects a present identity and registration-only state without modifying either', async () => {
    const store = await fixture.openFreshStore();
    const identity = { ...(await generateIdentityKeyPair()), registrationId: 41 };
    try {
      await store.setLocalRegistrationId(41);
    } finally {
      await store.close();
    }
    await expect(resume()).rejects.toMatchObject({ code: 'STATE' });
    const partial = await inspect();
    expect(partial.local.identity).toBeNull();
    expect(partial.local.registrationId).toBe(41);
    const opened = await fixture.openExistingStore();
    await opened.storeIdentityKey(identity);
    await opened.close();
    await expect(
      create({ ...fixture, openFreshStore: fixture.openExistingStore }),
    ).rejects.toMatchObject({ code: 'STATE' });
    await expect(resume()).rejects.toMatchObject({ code: 'STATE' });
    expect(matchesLocalIdentity((await inspect()).local, identity)).toBe(true);
  });

  it('refuses wrong credentials, contexts and damaged records, then resumes by recovery key', async () => {
    const ready = await create();
    close.push(ready.close);
    await ready.close();
    const before = await inspect();
    const attempt = before.raw!;
    const derive = vi.fn(fixture.argon2.derive);
    const dependencies = { ...fixture, argon2: { derive } };
    for (const password of ['', 'é'.repeat(513)]) {
      await expect(
        initializeLocalCryptoForQualification(
          context,
          { mode: 'resume', access: { type: 'password', password } },
          dependencies,
        ),
      ).rejects.toMatchObject({ code: 'ACCESS' });
    }
    expect(derive).not.toHaveBeenCalled();
    derive.mockRejectedValueOnce(new Error('Synthetic native exception'));
    await expect(
      initializeLocalCryptoForQualification(
        context,
        { mode: 'resume', access: { type: 'password', password } },
        dependencies,
      ),
    ).rejects.toMatchObject({
      code: 'ACCESS',
      message: 'Local cryptographic initialization: ACCESS',
    });
    expect(derive).toHaveBeenCalledOnce();
    for (const access of [
      { type: 'password', password: 'incorrect' },
      { type: 'recovery', recoveryKey: new Uint8Array(32) },
    ] as const) {
      await expect(
        initializeLocalCryptoForQualification(context, { mode: 'resume', access }, dependencies),
      ).rejects.toMatchObject({ code: 'ACCESS' });
    }
    expect(derive).toHaveBeenCalledTimes(2);
    for (const wrong of [
      { ...context, device: 'wrong-device' },
      { ...context, account: context.vaultId },
      { ...context, vaultId: context.account },
    ]) {
      await expect(
        initializeLocalCryptoForQualification(
          wrong,
          { mode: 'resume', access: { type: 'password', password } },
          fixture,
        ),
      ).rejects.toMatchObject({ code: 'CONTEXT' });
    }
    const damagedRecords = [
      ['{', 'STATE'],
      [attempt.replace('{"version":1,', '{"version":1,"version":1,'), 'STATE'],
      [JSON.stringify({ ...fields(attempt), extra: 0 }), 'STATE'],
      [attempt.replace('"publication":"', '"publication":"altered'), 'ACCESS'],
      [attempt.replace(/"registrationId":\d+/u, '"registrationId":0'), 'STATE'],
    ] as const;
    for (const [raw, code] of damagedRecords) {
      const store = await fixture.openExistingStore();
      await store.setMetadata(key, raw);
      await store.close();
      await expect(
        initializeLocalCryptoForQualification(
          context,
          { mode: 'resume', access: { type: 'password', password } },
          dependencies,
        ),
      ).rejects.toMatchObject({ code });
      const unchanged = await inspect();
      expect(
        unchanged.raw === raw && matchesLocalIdentity(unchanged.local, before.local.identity!),
      ).toBe(true);
    }
    const store = await fixture.openExistingStore();
    await store.setMetadata(key, attempt);
    await store.close();
    expect(derive).toHaveBeenCalledTimes(2);
    const resumed = await initializeLocalCryptoForQualification(
      context,
      { mode: 'resume', access: { type: 'recovery', recoveryKey } },
      fixture,
    );
    close.push(resumed.close);
    expect(new TextDecoder().decode(resumed.publication) === fields(attempt).publication).toBe(
      true,
    );
  }, 15000);

  it.each(['missing identity', 'different identity', 'different ID', 'read failure'] as const)(
    'preserves durable state on %s under ready',
    async (scenario) => {
      const ready = await create();
      close.push(ready.close);
      await ready.close();
      const store = await fixture.openExistingStore();
      const raw = await store.getMetadata(key);
      if (scenario === 'missing identity') await store.deleteIdentityKey('aci');
      if (scenario === 'different identity')
        await store.storeIdentityKey({
          ...(await generateIdentityKeyPair()),
          registrationId: fields(raw).registrationId!,
        });
      if (scenario === 'different ID') {
        await store.setLocalRegistrationId(fields(raw).registrationId === 1 ? 2 : 1);
      }
      await store.close();
      const before = await inspect();
      await expect(
        initializeLocalCryptoForQualification(
          context,
          { mode: 'resume', access: { type: 'password', password } },
          {
            ...fixture,
            async openExistingStore() {
              const opened = await fixture.openExistingStore();
              if (scenario === 'read failure')
                vi.spyOn(opened, 'inspectLocalIdentity').mockRejectedValueOnce(
                  new Error('Synthetic read failure'),
                );
              return opened;
            },
          },
        ),
      ).rejects.toMatchObject({ code: scenario === 'read failure' ? 'UNAVAILABLE' : 'STATE' });
      const after = await inspect();
      expect(after.raw === before.raw).toBe(true);
      expect(after.local.registrationId).toBe(before.local.registrationId);
      if (before.local.identity)
        expect(matchesLocalIdentity(after.local, before.local.identity)).toBe(true);
      else expect(after.local.identity).toBeNull();
    },
    15000,
  );

  it('rejects a failed startup read without forwarding the SDK fallback identity write', async () => {
    let writes = 0;
    let startupReads = 0;
    await expect(
      create({
        ...fixture,
        async openFreshStore() {
          const store = monitor(await fixture.openFreshStore(), (phase, timing) => {
            if (phase === 'identity' && timing === 'after') writes++;
          });
          let start = false;
          const hasIdentityKey = store.hasIdentityKey.bind(store);
          vi.spyOn(store, 'hasIdentityKey').mockImplementation(async (...args) => {
            if (!start) return hasIdentityKey(...args);
            startupReads++;
            return false;
          });
          const setLogger = store.setLogger.bind(store);
          vi.spyOn(store, 'setLogger').mockImplementation((logger) => {
            start = true;
            setLogger(logger);
          });
          return store;
        },
      }),
    ).rejects.toMatchObject({ code: 'UNAVAILABLE' });
    expect(writes).toBe(1);
    expect(startupReads).toBe(1);
    const durable = await inspect();
    expect(fields(durable.raw).status).toBe('ready');
    const resumed = await resume();
    close.push(resumed.close);
    expect(
      matchesLocalIdentity(await readLocalIdentity(resumed.storage), durable.local.identity!),
    ).toBe(true);
  }, 15000);

  it('protects SDK registration metadata and rejects a mixed batch without applying any part', async () => {
    const initial = await create();
    await initial.close();
    const rawStore = await fixture.openExistingStore();
    await rawStore.setLocalRegistrationId(57, 'pni');
    const protectedKeys = [
      key,
      initialBootstrapOperationMetadataKey,
      'registrationId:aci',
      'registrationId:pni',
    ];
    const rawBefore = await Promise.all(protectedKeys.map((name) => rawStore.getMetadata(name)));
    const identityBefore = await readLocalIdentity(rawStore);
    expect(rawBefore[2] === String(identityBefore.registrationId) && rawBefore[3] === '57').toBe(
      true,
    );
    await rawStore.close();

    const ready = await resume();
    close.push(ready.close);
    const { storage } = ready;
    const ordinary = 'synthetic:receive-state';
    await storage.setMetadata(ordinary, 'before');
    const work = {
      workId: 'synthetic-work',
      revision: 1,
      stage: 'receipt-due',
      origin: 'caller',
      arrivalSeq: 1,
      receivedAt: 1,
      dueAt: 1,
      sizeBytes: 0,
      senderUserId: 'synthetic-peer',
      senderDeviceId: 1,
      messageId: 'synthetic-message',
    } as const;
    expect(await storage.putReceiveWork(work, null)).toBe(true);

    for (const [index, name] of protectedKeys.entries()) {
      for (const call of [
        () => storage.getMetadata(name),
        () => storage.setMetadata(name, '61'),
        () => storage.deleteMetadata(name),
        () => storage.compareAndSetMetadata(name, rawBefore[index]!, '61'),
        () =>
          storage.completeReceiveWork(work.workId, work.revision, [
            { key: ordinary, value: 'changed' },
            { key: name, value: null },
          ]),
      ])
        await expect(call()).rejects.toThrow('Local identity store access denied');
      expect(await storage.getMetadata(ordinary)).toBe('before');
      expect(await storage.getReceiveWork(work.workId)).toMatchObject(work);
    }
    expect(await storage.listMetadataKeys?.({ prefix: 'registrationId:' })).toEqual([]);
    expect(await storage.compareAndSetMetadata(ordinary, 'before', 'changed')).toBe(true);
    expect(
      await storage.completeReceiveWork(work.workId, work.revision, [
        { key: ordinary, value: 'completed' },
      ]),
    ).toBe(true);
    expect(await storage.getReceiveWork(work.workId)).toBeNull();
    expect(await storage.getMetadata(ordinary)).toBe('completed');
    await storage.deleteMetadata(ordinary);
    expect(await storage.getMetadata(ordinary)).toBeNull();
    await ready.close();

    const reopened = await fixture.openExistingStore();
    try {
      const after = await Promise.all(protectedKeys.map((name) => reopened.getMetadata(name)));
      expect(after.every((value, index) => value === rawBefore[index])).toBe(true);
      expect(
        matchesLocalIdentity(await readLocalIdentity(reopened), identityBefore.identity!),
      ).toBe(true);
      expect(await reopened.getLocalRegistrationId('pni')).toBe(57);
    } finally {
      await reopened.close();
    }
  }, 15000);

  it('refuses a ready store with a missing registration ID and preserves the hidden identity', async () => {
    const ready = await create();
    await ready.close();
    const store = await fixture.openExistingStore();
    const identity = (await readLocalIdentity(store)).identity!;
    const reservation = await store.getMetadata(key);
    await store.deleteMetadata('registrationId:aci');
    await store.close();

    await expect(resume()).rejects.toMatchObject({ code: 'STATE' });
    const reopened = await fixture.openExistingStore();
    try {
      expect((await reopened.getMetadata(key)) === reservation).toBe(true);
      expect(await reopened.getMetadata('registrationId:aci')).toBeNull();
      // Reveal the hidden keys in the synthetic store without writing either pair.
      await reopened.setLocalRegistrationId(identity.registrationId, 'aci');
      expect(matchesLocalIdentity(await readLocalIdentity(reopened), identity)).toBe(true);
    } finally {
      await reopened.close();
    }
  }, 15000);

  it('refuses a pending store with only a registration ID and keeps the original attempt', async () => {
    expect(await startFixtureProcess(directory, 'reservation')).toEqual([null, 'SIGKILL']);
    const store = await fixture.openExistingStore();
    const reservation = await store.getMetadata(key);
    const registrationId = fields(reservation).registrationId!;
    await store.setLocalRegistrationId(registrationId, 'aci');
    await store.close();

    await expect(resume()).rejects.toMatchObject({ code: 'STATE' });
    const after = await inspect();
    expect(after.raw === reservation).toBe(true);
    expect(after.local.identity).toBeNull();
    expect(after.local.registrationId).toBe(registrationId);
  }, 15000);

  it('preserves pending keys whose registration ID is missing', async () => {
    expect(await startFixtureProcess(directory, 'reservation')).toEqual([null, 'SIGKILL']);
    const store = await fixture.openExistingStore();
    expect(await store.inspectLocalIdentity()).toEqual({ status: 'absent' });
    const reservation = await store.getMetadata(key);
    const foreign = { ...(await generateIdentityKeyPair()), registrationId: 59 };
    await store.storeIdentityKey(foreign, 'aci');
    await store.deleteMetadata('registrationId:aci');
    expect(await store.inspectLocalIdentity()).toEqual({ status: 'partial' });
    await store.close();

    await expect(resume()).rejects.toMatchObject({ code: 'STATE' });
    const reopened = await fixture.openExistingStore();
    try {
      expect((await reopened.getMetadata(key)) === reservation).toBe(true);
      expect(await reopened.inspectLocalIdentity()).toEqual({ status: 'partial' });
      await reopened.setLocalRegistrationId(foreign.registrationId, 'aci');
      expect(matchesLocalIdentity(await readLocalIdentity(reopened), foreign)).toBe(true);
    } finally {
      await reopened.close();
    }
  }, 15000);

  it('blocks replacement, reset and metadata paths and allows real sessions and prekeys', async () => {
    const ready = await create();
    close.push(ready.close);
    const { storage, client } = ready;
    const before = await readLocalIdentity(storage);
    const otherIdentity = { ...(await generateIdentityKeyPair()), registrationId: 40 };
    for (const call of [
      () => storage.storeIdentityKey(otherIdentity, 'aci'),
      () => storage.deleteIdentityKey('aci'),
      () => storage.setLocalRegistrationId(12, 'aci'),
      () => storage.clearAllKeys(),
      () => storage.clearAllSessions(),
      () => storage.getMetadata(key),
      () => storage.setMetadata(key, 'other'),
      () => storage.deleteMetadata(key),
      () => storage.compareAndSetMetadata(key, null, 'other'),
      () => storage.completeReceiveWork('work', 1, [{ key, value: null }]),
    ])
      await expect(call()).rejects.toThrow('Local identity store access denied');
    expect(Reflect.get(storage, 'initializeLocalIdentityIfAbsent')).toBeUndefined();
    expect(Reflect.get(storage, 'inspectLocalIdentity')).toBeUndefined();
    expect(Reflect.get(storage, 'close')).toBeUndefined();
    expect(Reflect.get(storage, 'storage')).toBeUndefined();
    expect(await storage.listMetadataKeys?.({ prefix: key })).toEqual([]);
    await storage.setMetadata('synthetic:key', 'kept');
    expect(await storage.getMetadata('synthetic:key')).toBe('kept');
    const ownPrekeys = await generateEcOneTimePreKeys(1);
    await storage.storeEcOneTimePreKeys(ownPrekeys, 'aci');
    expect((await storage.getEcOneTimePreKeys('aci')).length).toBeGreaterThan(0);

    const peerStore = inMemoryStore();
    await peerStore.storeIdentityKey(otherIdentity, 'aci');
    await peerStore.setLocalRegistrationId(otherIdentity.registrationId, 'aci');
    const signed = await generateEcSignedPreKey(otherIdentity);
    const kem = await generateKyberLastResortPreKey(otherIdentity);
    await peerStore.storeEcSignedPreKey(signed, 'aci');
    await peerStore.storeKyberPreKey(kem, 'aci');
    const peer = await createSignalProtocolClient({
      identity: { userId: 'synthetic-peer' },
      adapters: { storage: peerStore },
      protocol: { contentRecovery: { mode: 'off' } },
    });

    close.push(() => peer.stop());
    await client.establishSession(peer.address(), {
      registrationId: otherIdentity.registrationId,
      deviceId: 1,
      identity: {
        version: 1,
        x25519PublicKey: otherIdentity.dhKey.publicKey,
        ed25519PublicKey: otherIdentity.signingKey.publicKey,
      },
      ecSignedPreKey: {
        keyId: signed.keyId,
        publicKey: signed.publicKey,
        signature: signed.signature,
      },
      kemLastResortPreKey: { keyId: kem.keyId, publicKey: kem.publicKey, signature: kem.signature },
    });
    expect(
      await peer.decryptMessage(
        client.address(),
        await client.encryptMessage(peer.address(), 'synthetic message'),
      ),
    ).toBe('synthetic message');
    await expect(client.clearAllData()).rejects.toThrow('Local identity store access denied');
    await expect(client.forceCompleteKeyReset()).rejects.toThrow('relay not configured');
    expect(await storage.hasSession(peer.address())).toBe(true);
    expect(matchesLocalIdentity(await readLocalIdentity(storage), before.identity!)).toBe(true);
    await ready.close();
    expect(fields((await inspect()).raw).status).toBe('ready');
  }, 15000);

  it('limits bootstrap journal access to the dedicated capability and reopens the exact local publication', async () => {
    const ready = await create();
    close.push(ready.close);
    const operation = JSON.stringify({
      version: 1,
      account: context.account,
      device: context.device,
      vaultId: context.vaultId,
      state: 'prepared',
    });
    expect(
      await ready.bootstrap.bootstrapOperationMetadata.compareAndSet(
        null,
        operation,
        ready.bootstrap.publicationDigest,
      ),
    ).toEqual({
      acquired: true,
      observed: operation,
    });
    expect(await ready.bootstrap.bootstrapOperationMetadata.read()).toBe(operation);
    await expect(ready.storage.getMetadata(initialBootstrapOperationMetadataKey)).rejects.toThrow();
    await expect(
      ready.storage.setMetadata(initialBootstrapOperationMetadataKey, 'ordinary-write'),
    ).rejects.toThrow();
    const publication = Uint8Array.from(ready.publication);
    await ready.close();

    const reopened = await createExistingBootstrapMetadataCapability(
      context,
      fixture,
    ).readAttempt();
    expect(reopened.operationMetadata).toBe(operation);
    expect(reopened.publicationBytes).toEqual(publication);

    const nextOperation = JSON.stringify({
      version: 1,
      account: context.account,
      device: context.device,
      vaultId: context.vaultId,
      state: 'emission-uncertain',
    });
    const afterLostResponse = createExistingBootstrapMetadataCapability(context, {
      async openExistingStore() {
        const store = await fixture.openExistingStore();
        const compare = store.compareAndSetMetadata.bind(store);
        vi.spyOn(store, 'compareAndSetMetadata').mockImplementation(
          async (name, previous, next) => {
            await compare(name, previous, next);
            throw new Error('fixture lost CAS response');
          },
        );
        return store;
      },
    });
    expect(
      await afterLostResponse.compareAndSet(
        operation,
        nextOperation,
        ready.bootstrap.publicationDigest,
      ),
    ).toEqual({
      acquired: undefined,
      observed: nextOperation,
    });
    expect(await afterLostResponse.read()).toBe(nextOperation);
  });
  it('does not replace the identity when two processes compete for the same empty store', async () => {
    const empty = await fixture.openFreshStore();
    await empty.close();
    const candidates = [
      { ...(await generateIdentityKeyPair()), registrationId: 41 },
      { ...(await generateIdentityKeyPair()), registrationId: 42 },
    ] as const;
    const racers = candidates.map((candidate) => {
      const child = fork(interruptionFixture, [directory, 'competing-open'], { timeout: 8000 });
      return { candidate, child, exited: once(child, 'exit') };
    });
    try {
      const signal = AbortSignal.timeout(6000);
      const nextMessage = async ({ child }: (typeof racers)[number]) =>
        (await once(child, 'message', { signal }))[0];
      expect(await Promise.all(racers.map(nextMessage))).toEqual(['ready', 'ready']);

      const responses = racers.map(nextMessage);
      for (const { child, candidate } of racers) child.send(candidate);
      const states = await Promise.all(responses);
      expect(states.every((state) => state === 'created' || state === 'busy')).toBe(true);
      expect(states.filter((state) => state === 'created').length).toBeLessThanOrEqual(1);
      const winner = states.indexOf('created');
      process.stdout.write(`Concurrent SQLCipher opens: ${states.join(', ')}\n`);
      racers[winner]?.child.send('close');
      expect(await Promise.all(racers.map(({ exited }) => exited))).toEqual([
        [0, null],
        [0, null],
      ]);

      const reopened = await fixture.openExistingStore();
      try {
        if (winner === -1) {
          expect(await reopened.inspectLocalIdentity()).toEqual({ status: 'absent' });
          expect(await reopened.initializeLocalIdentityIfAbsent(candidates[0])).toBe('created');
        }
        expect(
          await reopened.initializeLocalIdentityIfAbsent(candidates[winner === 1 ? 0 : 1]),
        ).toBe('complete');
        const expected = candidates[winner === 1 ? 1 : 0];
        expect(await reopened.inspectLocalIdentity()).toEqual({
          status: 'complete',
          identity: expected,
        });
      } finally {
        await reopened.close();
      }
    } finally {
      for (const { child } of racers) {
        if (child.exitCode === null && child.signalCode === null) child.kill();
      }
      await Promise.allSettled(racers.map(({ exited }) => exited));
    }
  }, 10000);

  it('refuses an already owned store without closing it or releasing the legitimate owner', async () => {
    let owned!: Store;
    const ready = await create({
      ...fixture,
      async openFreshStore() {
        owned = await fixture.openFreshStore();
        vi.spyOn(owned, 'close');
        return owned;
      },
    });
    close.push(ready.close);
    const duplicate = {
      ...fixture,
      async openExistingStore() {
        return owned;
      },
    };
    const metadata = createExistingBootstrapMetadataCapability(context, duplicate);
    await expect(metadata.readAttempt()).rejects.toMatchObject({
      code: 'UNAVAILABLE',
    });
    await expect(metadata.read()).rejects.toMatchObject({ code: 'UNAVAILABLE' });
    await expect(
      metadata.compareAndSet(null, 'unexpected', ready.bootstrap.publicationDigest),
    ).rejects.toMatchObject({
      code: 'UNAVAILABLE',
    });
    expect(owned.close).not.toHaveBeenCalled();
    expect(
      await ready.bootstrap.bootstrapOperationMetadata.compareAndSet(
        null,
        'owned-journal',
        ready.bootstrap.publicationDigest,
      ),
    ).toEqual({
      acquired: true,
      observed: 'owned-journal',
    });
    await expect(metadata.readAttempt()).rejects.toMatchObject({ code: 'UNAVAILABLE' });
    expect(await ready.bootstrap.bootstrapOperationMetadata.read()).toBe('owned-journal');
    expect(owned.close).not.toHaveBeenCalled();
    await ready.close();
    expect(owned.close).toHaveBeenCalledOnce();
  });

  it('keeps uncertain ownership after a cold close fails', async () => {
    const ready = await create();
    close.push(ready.close);
    await ready.close();
    const store = await fixture.openExistingStore();
    const originalClose = store.close.bind(store);
    close.push(originalClose);
    const failedClose = vi
      .spyOn(store, 'close')
      .mockRejectedValue(new Error('fixture close failure'));
    const dependencies = {
      ...fixture,
      async openExistingStore() {
        return store;
      },
    };
    const metadata = createExistingBootstrapMetadataCapability(context, dependencies);
    await expect(metadata.readAttempt()).rejects.toMatchObject({ code: 'UNAVAILABLE' });
    expect(failedClose).toHaveBeenCalledOnce();
    await expect(metadata.read()).rejects.toMatchObject({ code: 'UNAVAILABLE' });
    expect(failedClose).toHaveBeenCalledOnce();
  });

  it('waits for a real password open during close and withholds the verification proof', async () => {
    const derive = vi.fn(fixture.argon2.derive);
    let owned!: Store;
    const ready = await create({
      ...fixture,
      argon2: { derive },
      async openFreshStore() {
        owned = await fixture.openFreshStore();
        vi.spyOn(owned, 'close');
        return owned;
      },
    });
    close.push(ready.close);
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    derive.mockImplementationOnce(async (...args) => {
      await gate;
      return fixture.argon2.derive(...args);
    });
    const proof = ready.bootstrap.verifyActivationPassword({
      ...context,
      publicationBytes: ready.publication,
      password,
      credentialDescriptor,
    });
    const refused = expect(proof).rejects.toMatchObject({ code: 'UNAVAILABLE' });
    try {
      await vi.waitFor(() => expect(derive).toHaveBeenCalledTimes(2));
      const closing = ready.close();
      await expect(ready.bootstrap.bootstrapOperationMetadata.read()).rejects.toMatchObject({
        code: 'UNAVAILABLE',
      });
      expect(owned.close).not.toHaveBeenCalled();
      release();
      await refused;
      await closing;
      expect(owned.close).toHaveBeenCalledOnce();
    } finally {
      release();
    }
  });

  it('waits for journal CAS during close and recovers the durable value only by reopening', async () => {
    let owned!: Store;
    const ready = await create({
      ...fixture,
      async openFreshStore() {
        owned = await fixture.openFreshStore();
        vi.spyOn(owned, 'close');
        return owned;
      },
    });
    close.push(ready.close);
    const compare = owned.compareAndSetMetadata.bind(owned);
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    let written = false;
    vi.spyOn(owned, 'compareAndSetMetadata').mockImplementation(async (...args) => {
      const acquired = await compare(...args);
      written = true;
      await gate;
      return acquired;
    });
    const writing = ready.bootstrap.bootstrapOperationMetadata.compareAndSet(
      null,
      'journal-before-close',
      ready.bootstrap.publicationDigest,
    );
    const refused = expect(writing).rejects.toMatchObject({ code: 'UNAVAILABLE' });
    try {
      await vi.waitFor(() => expect(written).toBe(true));
      const closing = ready.close();
      expect(owned.close).not.toHaveBeenCalled();
      release();
      await refused;
      await closing;
      expect(owned.close).toHaveBeenCalledOnce();
    } finally {
      release();
    }
    const reopened = await createExistingBootstrapMetadataCapability(
      context,
      fixture,
    ).readAttempt();
    expect(reopened).toEqual({
      publicationBytes: ready.publication,
      operationMetadata: 'journal-before-close',
    });
    expect(Object.keys(reopened).sort()).toEqual(['operationMetadata', 'publicationBytes']);
  });
});
