import { randomFillSync, randomUUID } from 'node:crypto';
import { mkdtemp } from 'node:fs/promises';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, onTestFailed, vi } from 'vitest';
import type { SessionDto } from '@bunny-talks/contracts';
import { vaultBootstrapSchema } from '@bunny-talks/validation';
import { createAuthentication } from '../../../src/auth/authentication';
import { deriveMobileCredential } from '../../../src/auth/expo-credential';
import { createExpoSessionWorkflow } from '../../../src/auth/sessions/expo-session-workflow';
import { createSessionPersistence } from '../../../src/auth/sessions/session-persistence';
import { createSessionWorkflow } from '../../../src/auth/sessions/session-workflow';
import { ApplicationHttpError } from '../../../src/shared/http/application-http';
import {
  initialBootstrapOperationMetadataKey,
  initializationMetadataKey as key,
} from '../../../src/vault/bootstrap/bootstrap-metadata-keys';
import type { InitialBootstrapContext } from '../../../src/vault/bootstrap/bootstrap-operation-record';
import type { BootstrapHttpClient } from '../../../src/vault/bootstrap/initial-device-bootstrap-workflow';
import { createInitialDeviceBootstrapWorkflow } from '../../../src/vault/bootstrap/initial-device-bootstrap-workflow';
import {
  createExistingBootstrapMetadataCapability,
  initializeLocalCrypto,
  isOwnedBootstrapCapability,
} from '../../../src/vault/bootstrap/local-crypto-initialization';
import { persistedSessionFixture } from '../../support/auth/persisted-session-fixture';
import {
  createNodeInitializationScenario,
  readInitializationFields as fields,
} from './fixtures/local-initialization-scenario';
import { context, nodeInitializationFixture, password } from './fixtures/node-local-initialization';

const appAdapters = vi.hoisted(() => ({
  discoverLocalStoreReservation: vi.fn(),
  openFreshStore: vi.fn(),
  openExistingStore: vi.fn(),
  createVaultNativeProvider: vi.fn(),
  createExpoSessionPersistence: vi.fn(),
  request: vi.fn(),
  requestWithStatus: vi.fn(),
  openProductAuthentication: vi.fn(),
}));

vi.mock('../../../src/auth/product-authentication', () => ({
  openProductAuthentication: appAdapters.openProductAuthentication,
  authentication: { subscribe: () => () => undefined },
}));
vi.mock('expo-crypto', () => ({ randomUUID }));
vi.mock('../../../src/shared/http/http-composition.js', () => ({
  createMobileApplicationHttpClient: () => appAdapters,
}));
vi.mock('../../../src/auth/sessions/expo-session-storage.js', () => ({
  createExpoSessionPersistence: appAdapters.createExpoSessionPersistence,
}));
vi.mock('../../../src/vault/bootstrap/expo-local-store.js', () => appAdapters);
vi.mock('../../../src/shared/crypto/vault-native-provider.js', () => ({
  createVaultNativeProvider: appAdapters.createVaultNativeProvider,
}));
vi.mock('../../../src/shared/crypto/random-provider.js', async () => ({
  expoCryptographicRandomSource: (await import('./fixtures/node-local-initialization')).random,
}));

type Fixture = ReturnType<typeof nodeInitializationFixture>;
type Store = Awaited<ReturnType<Fixture['openFreshStore']>>;

const descriptor = { version: 1, profile: 'argon2id-64m-t3-p4-v19', salt: 'A'.repeat(22) } as const;

const bootstrapContext = {
  ...context,
  device: 'd8c49125-e0fb-4a9e-bdc2-09c57ad4382a',
  sessionId: 'cbbbf3b9-b6e3-41a2-8c6c-bbe37186625f',
};

async function bootstrapFixture(
  expected: InitialBootstrapContext,
  requestWithStatus: BootstrapHttpClient['requestWithStatus'],
) {
  const identity = {
    accountId: expected.account,
    sessionId: expected.sessionId,
    deviceId: expected.device,
    expiresAt: '2099-12-16T12:00:00.000Z',
  };
  let deviceState: SessionDto['deviceState'] = 'pending';
  const persisted = persistedSessionFixture({ ...identity, deviceState });
  const owner = createSessionWorkflow(
    async (input) => {
      expect(input).toMatchObject({ path: '/v1/session', bearerToken: persisted.access });
      return {
        ...identity,
        deviceState,
        firstDeviceBootstrapEligible: true,
        credentialRevision: '17',
        credentialDescriptor: descriptor,
      };
    },
    persisted.create(),
    {
      uuid: randomUUID,
      async deriveCredential() {
        throw new Error('Unexpected login derivation');
      },
      random() {
        throw new Error('Unexpected issuance');
      },
    },
  );
  await owner.validateCurrent();
  const workflow = createInitialDeviceBootstrapWorkflow({
    recognizesLocalCapability: isOwnedBootstrapCapability,
    randomUuid: () => '77c612cf-753d-455a-9862-69059bab610a',
    session: owner,
    recoveryBackupConfirmation: {
      async confirmRecoveryBackup(input) {
        return { kind: 'user-confirmed-independent-recovery-backup', ...input };
      },
    },
    http: { requestWithStatus },
  });
  return {
    workflow,
    async setDeviceState(value: SessionDto['deviceState']) {
      deviceState = value;
      await owner.validateCurrent();
    },
  };
}

function committedReceipt(body: unknown) {
  const request = body as {
    request: {
      account: string;
      operationId: string;
      expectedCredentialRevision: string;
    };
    candidateDigest: string;
  };
  return {
    status: 200,
    body: {
      transportVersion: 1,
      status: 'committed',
      identity: {
        account: request.request.account,
        operationId: request.request.operationId,
        kind: 'initial-publication',
        expectedStorageRevision: null,
        expectedCredentialRevision: request.request.expectedCredentialRevision,
      },
      cas: {
        storageRevision: '1',
        credentialRevision: request.request.expectedCredentialRevision,
      },
      publicationDigest: request.candidateDigest,
    },
  };
}

function receiptRequest(activation: unknown) {
  const { installation, originSessionId, request, candidateDigest } =
    vaultBootstrapSchema.parse(activation);
  return { installation, originSessionId, request, candidateDigest };
}

describe('initial device façade and receipts with SQLCipher', () => {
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
    initializeLocalCrypto(
      context,
      {
        mode: 'create',
        credentialDescriptor: JSON.stringify(descriptor),
        password,
        recoveryKey: secret,
      },
      dependencies,
    );

  it.each([
    'commit',
    'ordinary login',
    'product composition',
    'background during vault derivation',
    'background after local creation',
    'warm replay cancelled by caller',
    'warm replay abandoned',
    'authentication refused',
    'cold receipt',
    'cold replay',
  ] as const)(
    'exercises the product budget through %s',
    async (outcome) => {
      const { createInitialDeviceApplication } =
        await import('../../../src/vault/bootstrap/initial-device-application.js');
      const { sessionId, ...localContext } = bootstrapContext;
      let raw: string | null = null;
      const read = vi.fn(async () => raw);
      const write = vi.fn(async (value: string) => {
        raw = value;
      });
      const createPersistence = () =>
        createSessionPersistence({
          origin: 'https://api.fixture.invalid',
          read,
          write,
        });
      const persistence = createPersistence();
      const lifetime = new AbortController();
      const derive = vi.fn(fixture.argon2.derive);
      if (outcome === 'background during vault derivation') {
        derive
          .mockImplementationOnce(fixture.argon2.derive)
          .mockImplementationOnce(async (...input) => {
            lifetime.abort();
            return fixture.argon2.derive(...input);
          });
      }
      appAdapters.createVaultNativeProvider.mockReturnValue({ derive });
      const requests: string[] = [];
      let authorized = outcome === 'ordinary login';
      let access: string | undefined;
      const identity = {
        accountId: localContext.account,
        deviceId: localContext.device,
        sessionId,
        deviceState: 'pending' as const,
        expiresAt: '2099-12-16T12:00:00.000Z',
      };
      const warmCancellation =
        outcome === 'warm replay cancelled by caller' || outcome === 'warm replay abandoned';
      if (warmCancellation) {
        onTestFailed(() => {
          const failure = derive.mock.settledResults.find(({ type }) => type === 'rejected');
          if (failure)
            console.error('Node Argon2id rejected during synthetic bootstrap', failure.value);
        });
      }
      let afterJournalWrite: ((status: string) => void) | undefined;
      let duringSessionRead: (() => Promise<void>) | undefined;
      const createSessions = (journal: typeof persistence) =>
        createSessionWorkflow(
          async ({ path, body, bearerToken }) => {
            requests.push(path);
            if (path === '/v1/auth/login/descriptor') return descriptor;
            if (path === '/v1/auth/login') {
              const { candidates } = body as { candidates: { access: string } };
              access = candidates.access;
              return {
                operationId: candidates.access.split('.')[1],
                generation: 1,
                session: identity,
              };
            }
            expect(bearerToken).toBe(access);
            await duringSessionRead?.();
            return {
              ...identity,
              deviceState: authorized ? 'authorized' : 'pending',
              firstDeviceBootstrapEligible: !authorized,
              credentialRevision: '17',
              credentialDescriptor: descriptor,
            };
          },
          journal,
          {
            uuid: randomUUID,
            random: randomFillSync,
            deriveCredential: deriveMobileCredential,
            onSessionValidationLost: () => actor.requireSessionValidation(),
          },
        );

      const track = (store: Store) => ({
        reads: vi.spyOn(store, 'getMetadata'),
        writes: vi.spyOn(store, 'compareAndSetMetadata'),
        inspections: vi.spyOn(store, 'inspectLocalIdentity'),
        inserts: vi.spyOn(store, 'initializeLocalIdentityIfAbsent'),
        closes: vi.spyOn(store, 'close'),
      });
      let tracked: ReturnType<typeof track> | undefined;
      appAdapters.discoverLocalStoreReservation.mockReset().mockResolvedValue({ status: 'none' });
      appAdapters.openExistingStore.mockReset().mockImplementation(fixture.openExistingStore);
      appAdapters.openFreshStore.mockReset().mockImplementation(async () => {
        const store = await fixture.openFreshStore();
        const compareAndSet = store.compareAndSetMetadata.bind(store);
        tracked = track(store);
        if (warmCancellation) {
          tracked.writes.mockImplementation(async (name, previous, next) => {
            const saved = await compareAndSet(name, previous, next);
            if (saved && name === initialBootstrapOperationMetadataKey && next)
              afterJournalWrite?.(JSON.parse(next).status);
            return saved;
          });
        }
        if (outcome === 'background after local creation') {
          const insert = store.initializeLocalIdentityIfAbsent.bind(store);
          tracked.inserts.mockImplementationOnce(async (...input) => {
            const result = await insert(...input);
            lifetime.abort();
            return result;
          });
        }
        return store;
      });
      appAdapters.requestWithStatus
        .mockReset()
        .mockImplementation(async ({ path, body, bearerToken }) => {
          requests.push(path);
          expect(bearerToken).toBe(access);
          if (outcome === 'authentication refused')
            throw new ApplicationHttpError('status', 401, 'UNAUTHORIZED');
          if (
            (outcome === 'cold replay' || outcome === 'cold receipt') &&
            appAdapters.requestWithStatus.mock.calls.length === 1
          ) {
            authorized = outcome === 'cold receipt';
            throw new ApplicationHttpError('timeout');
          }
          if (outcome === 'cold replay' && path.endsWith('/receipt'))
            return { status: 202, body: { transportVersion: 1, status: 'unknown' } };
          authorized = true;
          return committedReceipt(body);
        });
      const sessions = createSessions(persistence);
      const actor = createAuthentication(() => sessions);
      const app = createInitialDeviceApplication({ http: appAdapters, sessions, persistence });
      close.push(app.close);

      await actor.check();
      const verification = await actor.login({ email: 'user@example.com', password });
      if (outcome === 'ordinary login') {
        expect(verification).toBeUndefined();
        expect(actor.getSnapshot().session).toMatchObject({
          status: 'active',
          deviceState: 'authorized',
        });
        expect(requests).toEqual(['/v1/auth/login/descriptor', '/v1/auth/login', '/v1/session']);
        expect(derive).toHaveBeenCalledOnce();
        expect(read).toHaveBeenCalledTimes(7);
        expect(write).toHaveBeenCalledTimes(2);
        expect(appAdapters.discoverLocalStoreReservation).not.toHaveBeenCalled();
        expect(appAdapters.openFreshStore).not.toHaveBeenCalled();
        expect(appAdapters.openExistingStore).not.toHaveBeenCalled();
        return;
      }
      expect(verification).toBeDefined();
      if (outcome === 'product composition') {
        appAdapters.openProductAuthentication.mockResolvedValue({
          http: appAdapters,
          sessions,
          persistence,
        });
        const { inspectProductDevice, prepareFirstDevice, verifyProductLocalIdentity } =
          await import('../../../src/vault/bootstrap/product-bootstrap');
        const before = await inspectProductDevice(lifetime.signal);
        const stage = await prepareFirstDevice(verification!, lifetime.signal, before);
        expect(stage?.draft?.recoveryCode()).toHaveLength(43);
        await expect(stage?.draft?.confirm()).resolves.toEqual({
          status: 'committed',
          source: 'server',
        });
        await expect(stage?.draft?.confirm()).resolves.toBeUndefined();
        expect(stage?.draft?.recoveryCode()).toBeUndefined();
        await actor.check();

        expect(requests).toEqual([
          '/v1/auth/login/descriptor',
          '/v1/auth/login',
          '/v1/session',
          '/v1/vault/bootstrap',
          '/v1/session',
        ]);
        expect(derive).toHaveBeenCalledTimes(3);
        expect(appAdapters.discoverLocalStoreReservation).toHaveBeenCalledOnce();
        expect(appAdapters.openFreshStore).toHaveBeenCalledOnce();
        expect(tracked?.closes).toHaveBeenCalledOnce();
        expect(appAdapters.openExistingStore).not.toHaveBeenCalled();

        // The profile entry opens SQLCipher once to confirm local access. Later commands share
        // the validated session, even when a successful create response is lost.
        const context = appAdapters.openFreshStore.mock.calls[0]![0];
        appAdapters.discoverLocalStoreReservation.mockResolvedValue({
          status: 'reserved',
          context,
        });
        const routes: string[] = [];
        const posted = {
          nickname: 'Zoë',
          handle: 'zoe-test',
          visibility: 'private' as const,
        };
        let persistedProfile: object | null = null;
        appAdapters.request
          .mockReset()
          .mockImplementation(async ({ path, method, bearerToken, body }) => {
            expect(bearerToken).toBe(access);
            routes.push(`${method} ${path}`);
            if (path.endsWith('/handle-availability')) return { available: true };
            if (method === 'GET') return { profile: persistedProfile };
            expect(body).toEqual(posted);
            persistedProfile = { ...posted, gender: null, country: null, city: null };
            throw new ApplicationHttpError('timeout');
          });
        const { createProfileAccess } = await import('../../../src/profile/profile-access');
        const abandoned = new AbortController();
        const profile = createProfileAccess(
          actor,
          () => Promise.resolve({ http: appAdapters, sessions }),
          async (context, signal, assertNeeded) => {
            const verified = await verifyProductLocalIdentity(context, signal, assertNeeded);
            abandoned.abort();
            return verified;
          },
        );
        let finishReconciliation!: () => void;
        const held = new Promise<void>((resolve) => {
          finishReconciliation = resolve;
        });
        duringSessionRead = () => held;
        const reconciliation = actor.check();
        let inspection: ReturnType<typeof profile.open>;
        try {
          await vi.waitFor(() => expect(requests.slice(5)).toEqual(['/v1/session']));
          const wait = vi.spyOn(sessions, 'waitForSessionOperation');
          inspection = profile.open(abandoned.signal);
          await vi.waitFor(() => expect(wait).toHaveBeenCalledOnce());
          expect(profile.getSnapshot()).toBe('loading');
          expect(appAdapters.openExistingStore).not.toHaveBeenCalled();
        } finally {
          duringSessionRead = undefined;
          finishReconciliation();
        }
        await reconciliation;
        const reads = read.mock.calls.length;
        const writes = write.mock.calls.length;
        await inspection;
        expect(routes).toEqual([]);
        expect(appAdapters.openExistingStore).toHaveBeenCalledOnce();
        const identityLifetime = new AbortController();
        const stopIdentity = actor.observeSession();
        const first = profile.open(identityLifetime.signal);
        expect(profile.open(new AbortController().signal)).toBe(first);
        await first;
        expect(profile.getSnapshot()).toBe('missing');
        await expect(profile.checkHandle(posted.handle, identityLifetime.signal)).resolves.toEqual({
          available: true,
        });
        await Promise.all([
          profile.submit(posted, identityLifetime.signal),
          profile.submit(posted, identityLifetime.signal),
        ]);
        expect(profile.getSnapshot()).toEqual(persistedProfile);
        stopIdentity();
        identityLifetime.abort();
        const stopHome = actor.observeSession();
        try {
          const homeLifetime = new AbortController();
          await profile.open(homeLifetime.signal);
          expect(profile.getSnapshot()).toEqual(persistedProfile);
          expect(routes).toEqual([
            'GET /v1/me/profile',
            'POST /v1/me/profile/handle-availability',
            'POST /v1/me/profile',
            'GET /v1/me/profile',
          ]);
          expect(requests.slice(5)).toEqual(['/v1/session']);
          expect(read).toHaveBeenCalledTimes(reads);
          expect(write).toHaveBeenCalledTimes(writes);
          expect(derive).toHaveBeenCalledTimes(3);
          expect(appAdapters.openExistingStore).toHaveBeenCalledOnce();

          homeLifetime.abort();
          actor.reconcileOnForeground();
          await actor.check();
          await profile.open(new AbortController().signal);
          expect(profile.getSnapshot()).toEqual(persistedProfile);
          expect(requests.slice(5)).toEqual(['/v1/session', '/v1/session']);
          expect(write).toHaveBeenCalledTimes(writes);
          expect(derive).toHaveBeenCalledTimes(3);
        } finally {
          stopHome();
        }
        actor.requireSessionValidation();
        expect(profile.getSnapshot()).toBe('unobserved');
        await profile.open(lifetime.signal);
        expect(routes).toHaveLength(4);
        expect(appAdapters.openExistingStore).toHaveBeenCalledOnce();

        await actor.check();
        await profile.open(lifetime.signal);
        await profile.open(new AbortController().signal);
        expect(profile.getSnapshot()).toEqual(persistedProfile);
        expect(requests.slice(7)).toEqual(['/v1/session']);
        expect(routes.slice(4)).toEqual(['GET /v1/me/profile']);
        expect(appAdapters.openExistingStore).toHaveBeenCalledTimes(2);
        expect(write).toHaveBeenCalledTimes(writes);
        expect(derive).toHaveBeenCalledTimes(3);
        return;
      }

      const creation = {
        context: localContext,
        mode: 'create' as const,
        verifiedLogin: verification!.proof,
        signal: lifetime.signal,
      };
      // Even authentic evidence cannot authorize substituting a caller-supplied password.
      const wrongKey = Uint8Array.from(recoveryKey);
      await expect(
        app.initializeLocal({
          ...creation,
          recoveryKey: wrongKey,
          password: 'a different password',
        } as never),
      ).rejects.toMatchObject({ code: 'INVALID_LOCAL_INITIALIZATION_INPUT' });
      expect(wrongKey).toEqual(new Uint8Array(32));
      expect(appAdapters.openFreshStore).not.toHaveBeenCalled();
      await expect(app.inspectCurrentDevice()).resolves.toMatchObject({
        local: { status: 'none' },
      });
      const initialization = app.initializeLocal({
        ...creation,
        recoveryKey: Uint8Array.from(recoveryKey),
      });
      if (outcome === 'background during vault derivation') {
        await expect(initialization).rejects.toMatchObject({ code: 'UNAVAILABLE' });
        await expect(
          app.initializeLocal({
            ...creation,
            signal: new AbortController().signal,
            recoveryKey: Uint8Array.from(recoveryKey),
          }),
        ).rejects.toMatchObject({ code: 'SESSION_VALIDATION_REQUIRED' });
        expect(derive).toHaveBeenCalledTimes(2);
        expect(appAdapters.openFreshStore).not.toHaveBeenCalled();
        expect(appAdapters.requestWithStatus).not.toHaveBeenCalled();
        expect(requests).toEqual(['/v1/auth/login/descriptor', '/v1/auth/login', '/v1/session']);
        return;
      }
      if (outcome === 'background after local creation') {
        await expect(initialization).rejects.toMatchObject({
          code: 'INITIAL_DEVICE_ATTEMPT_ABANDONED',
        });
        await expect(
          app.initializeLocal({
            ...creation,
            signal: new AbortController().signal,
            recoveryKey: Uint8Array.from(recoveryKey),
          }),
        ).rejects.toMatchObject({ code: 'SESSION_VALIDATION_REQUIRED' });
        expect(derive).toHaveBeenCalledTimes(2);
        expect(appAdapters.openFreshStore).toHaveBeenCalledOnce();
        expect(tracked?.closes).toHaveBeenCalledOnce();
        expect(appAdapters.requestWithStatus).not.toHaveBeenCalled();
        const store = await fixture.openExistingStore();
        try {
          expect(JSON.parse((await store.getMetadata(key))!).status).toBe('ready');
          expect(await store.getMetadata(initialBootstrapOperationMetadataKey)).toBeNull();
        } finally {
          await store.close();
        }
        return;
      }

      const opened = await initialization;
      expect(opened.status).toBe('local-attempt-open');
      if (warmCancellation) {
        afterJournalWrite = (status) => {
          if (status === 'prepared') lifetime.abort();
        };
        await expect(opened.activate!(Uint8Array.from(recoveryKey), localContext)).resolves.toEqual(
          { status: 'not-sent' },
        );

        const controller = new AbortController();
        let abandonment: Promise<void> | undefined;
        afterJournalWrite = (status) => {
          if (status !== 'emission-uncertain') return;
          if (outcome === 'warm replay abandoned') abandonment = app.abandonLocalAttempt();
          else controller.abort();
        };
        await expect(
          app.replayActivation({ password, signal: controller.signal }),
        ).resolves.toEqual({ status: 'not-sent' });
        await (abandonment ?? app.abandonLocalAttempt());
        expect(appAdapters.requestWithStatus).not.toHaveBeenCalled();
        expect(derive).toHaveBeenCalledTimes(4);
        expect(tracked?.closes).toHaveBeenCalledOnce();
        const store = await fixture.openExistingStore();
        try {
          expect(
            JSON.parse((await store.getMetadata(initialBootstrapOperationMetadataKey))!).status,
          ).toBe('emission-uncertain');
        } finally {
          await store.close();
        }
        return;
      }

      if (outcome === 'authentication refused') {
        await expect(opened.activate!(Uint8Array.from(recoveryKey), localContext)).resolves.toEqual(
          { status: 'activation-auth-refused' },
        );
        expect(actor.getSnapshot().session).toEqual({ status: 'validationRequired' });
        expect(requests).toEqual([
          '/v1/auth/login/descriptor',
          '/v1/auth/login',
          '/v1/session',
          '/v1/vault/bootstrap',
        ]);
        await actor.check();
        expect(actor.getSnapshot().session).toMatchObject({
          status: 'active',
          deviceState: 'pending',
        });
        await expect(app.recoverReceipt()).resolves.toEqual({ status: 'receipt-unavailable' });
        expect(actor.getSnapshot().session).toEqual({ status: 'validationRequired' });
        expect(requests.slice(4)).toEqual(['/v1/session', '/v1/vault/bootstrap/receipt']);
        expect(derive).toHaveBeenCalledTimes(3);
        expect(write).toHaveBeenCalledTimes(2);
        return;
      }

      await expect(opened.activate!(Uint8Array.from(recoveryKey), localContext)).resolves.toEqual(
        outcome === 'commit'
          ? { status: 'committed', source: 'server' }
          : { status: 'emission-uncertain' },
      );
      await expect(
        opened.activate!(Uint8Array.from(recoveryKey), localContext),
      ).rejects.toMatchObject({ code: 'ORIGINAL_SESSION_REQUIRED' });
      await app.abandonLocalAttempt();

      if (outcome !== 'commit') {
        const journal = createPersistence();
        const restoredSessions = createSessions(journal);
        const restored = createInitialDeviceApplication({
          http: appAdapters,
          sessions: restoredSessions,
          persistence: journal,
        });
        close.push(restored.close);
        await restoredSessions.validateCurrent();
        const providers = appAdapters.createVaultNativeProvider.mock.calls.length;
        const replay = outcome === 'cold replay';
        const recovered = replay
          ? await restored.replayActivation({ context: localContext, password })
          : await restored.recoverReceipt(localContext);
        expect(recovered).toEqual({ status: 'committed', source: 'server' });
        expect(derive).toHaveBeenCalledTimes(replay ? 4 : 3);
        expect(appAdapters.openExistingStore).toHaveBeenCalledTimes(2);
        expect(appAdapters.createVaultNativeProvider).toHaveBeenCalledTimes(
          providers + (replay ? 1 : 0),
        );
        expect(requests.slice(5)).toEqual([
          '/v1/vault/bootstrap/receipt',
          ...(replay ? ['/v1/vault/bootstrap'] : []),
        ]);
        const [activation, receipt, resent] = appAdapters.requestWithStatus.mock.calls;
        expect(receipt![0].body).toEqual(receiptRequest(activation![0].body));
        if (replay) expect(resent![0]).toEqual(activation![0]);
        return;
      }

      await expect(
        app.initializeLocal({
          ...creation,
          recoveryKey: Uint8Array.from(recoveryKey),
        }),
      ).rejects.toMatchObject({ code: 'SESSION_VALIDATION_REQUIRED' });
      await actor.check();
      expect(actor.getSnapshot().session).toMatchObject({
        status: 'active',
        deviceState: 'authorized',
        firstDeviceBootstrapEligible: false,
      });
      expect(requests).toEqual([
        '/v1/auth/login/descriptor',
        '/v1/auth/login',
        '/v1/session',
        '/v1/vault/bootstrap',
        '/v1/session',
      ]);
      expect(derive).toHaveBeenCalledTimes(3);
      expect(read).toHaveBeenCalledTimes(8);
      expect(write).toHaveBeenCalledTimes(2);
      expect(tracked?.reads).toHaveBeenCalledTimes(8);
      expect(tracked?.writes).toHaveBeenCalledTimes(5);
      expect(tracked?.inspections).toHaveBeenCalledTimes(5);
      expect(tracked?.inserts).toHaveBeenCalledOnce();
      expect(tracked?.closes).toHaveBeenCalledOnce();
      expect(appAdapters.discoverLocalStoreReservation).toHaveBeenCalledOnce();
      expect(appAdapters.openFreshStore).toHaveBeenCalledOnce();
      expect(appAdapters.openExistingStore).not.toHaveBeenCalled();
    },
    15_000,
  );

  it.each([
    ['cold snapshot close', 1],
    ['cold receipt CAS close', 2],
  ] as const)(
    'blocks the façade when the %s fails',
    async (_phase, failOnClose) => {
      const ready = await initializeLocalCrypto(
        bootstrapContext,
        { mode: 'create', credentialDescriptor: JSON.stringify(descriptor), password, recoveryKey },
        fixture,
      );
      const { workflow } = await bootstrapFixture(bootstrapContext, async () => {
        throw new ApplicationHttpError('timeout');
      });
      await expect(
        workflow.activate({
          context: bootstrapContext,
          local: ready.bootstrap,
          password,
          recoveryKey,
        }),
      ).resolves.toEqual({ status: 'emission-uncertain' });
      await ready.close();

      const { createInitialDeviceApplication } =
        await import('../../../src/vault/bootstrap/initial-device-application.js');
      const identity = {
        accountId: bootstrapContext.account,
        deviceId: bootstrapContext.device,
        sessionId: bootstrapContext.sessionId,
        expiresAt: '2099-12-16T12:00:00.000Z',
      };
      const persistence = persistedSessionFixture({
        ...identity,
        deviceState: 'authorized',
      }).create();
      appAdapters.createExpoSessionPersistence.mockReturnValue(persistence);
      appAdapters.discoverLocalStoreReservation.mockResolvedValue({
        status: 'reserved',
        context: {
          account: bootstrapContext.account,
          device: bootstrapContext.device,
          vaultId: bootstrapContext.vaultId,
        },
      });
      appAdapters.request.mockResolvedValue({
        ...identity,
        deviceState: 'authorized',
        firstDeviceBootstrapEligible: true,
        credentialRevision: '17',
        credentialDescriptor: descriptor,
      });
      appAdapters.createVaultNativeProvider.mockClear();
      const opens = vi.fn();
      const closes = vi.fn();
      appAdapters.openExistingStore.mockImplementation(async () => {
        const store = await fixture.openExistingStore();
        const closeStore = store.close.bind(store);
        opens();
        vi.spyOn(store, 'close').mockImplementation(async () => {
          closes();
          await closeStore();
          if (closes.mock.calls.length === failOnClose) {
            throw new Error('Synthetic close response lost');
          }
        });
        return store;
      });
      appAdapters.requestWithStatus.mockImplementation(async (request) =>
        committedReceipt(request.body),
      );
      const app = createInitialDeviceApplication({
        ...createExpoSessionWorkflow({
          origin: 'https://api.fixture.invalid',
          timeoutMs: 1_000,
          maxResponseBytes: 131_072,
        }),
        recoveryBackupConfirmation: { confirmRecoveryBackup: async () => null },
      });

      await expect(app.recoverReceipt()).rejects.toMatchObject({
        code: 'INITIAL_DEVICE_STORE_CLOSE_FAILED',
      });
      expect(appAdapters.createVaultNativeProvider).not.toHaveBeenCalled();
      expect(appAdapters.openFreshStore).not.toHaveBeenCalled();
      expect(opens).toHaveBeenCalledTimes(failOnClose);
      expect(closes).toHaveBeenCalledTimes(failOnClose);
      expect(appAdapters.request).toHaveBeenCalledOnce();
      expect(appAdapters.requestWithStatus).toHaveBeenCalledTimes(failOnClose === 1 ? 0 : 1);

      await expect(
        app.runWithoutLocalAttempt(async () => {
          throw new Error('must not dispatch');
        }),
      ).rejects.toMatchObject({
        code: 'INITIAL_DEVICE_STORE_CLOSE_FAILED',
      });
      await expect(app.discoverLocalContext()).rejects.toMatchObject({
        code: 'INITIAL_DEVICE_STORE_CLOSE_FAILED',
      });
      await expect(
        app.initializeLocal({
          context: { ...bootstrapContext },
          mode: 'resume-recovery',
          recoveryKey: new Uint8Array(32).fill(12),
        }),
      ).rejects.toMatchObject({ code: 'INITIAL_DEVICE_STORE_CLOSE_FAILED' });
      await expect(app.close()).rejects.toMatchObject({
        code: 'INITIAL_DEVICE_STORE_CLOSE_FAILED',
      });
      await expect(app.close()).rejects.toMatchObject({
        code: 'INITIAL_DEVICE_STORE_CLOSE_FAILED',
      });
      expect(closes).toHaveBeenCalledTimes(failOnClose);

      const reopened = await fixture.openExistingStore();
      try {
        const raw = await reopened.getMetadata(initialBootstrapOperationMetadataKey);
        expect(JSON.parse(raw!).status).toBe(
          failOnClose === 1 ? 'emission-uncertain' : 'committed',
        );
      } finally {
        await reopened.close();
      }
    },
    15_000,
  );

  it('refuses a real local attempt belonging to another device of the authenticated account', async () => {
    const derive = vi.fn(fixture.argon2.derive);
    const ready = await create({ ...fixture, argon2: { derive } });
    close.push(ready.close);
    const requestWithStatus = vi.fn().mockRejectedValue(new ApplicationHttpError('timeout'));
    const { workflow } = await bootstrapFixture(bootstrapContext, requestWithStatus);
    const input = { context: bootstrapContext, local: ready.bootstrap, password, recoveryKey };

    await expect(workflow.activate(input)).rejects.toMatchObject({ code: 'INVALID_INPUT' });
    await expect(workflow.replayActivation(input)).rejects.toMatchObject({ code: 'INVALID_INPUT' });
    await expect(workflow.recoverReceipt(input)).rejects.toMatchObject({ code: 'INVALID_INPUT' });
    expect(requestWithStatus).not.toHaveBeenCalled();
    expect(await ready.bootstrap.bootstrapOperationMetadata.read()).toBeNull();
    expect(derive).toHaveBeenCalledTimes(1);
  });

  it('refuses mixed capabilities from two real attempts with the same context', async () => {
    const otherRoot = await mkdtemp(join(directory, 'other-attempt-'));
    const derive = vi.fn(fixture.argon2.derive);
    const request = {
      mode: 'create',
      credentialDescriptor: JSON.stringify(descriptor),
      password,
      recoveryKey,
    } as const;
    const first = await initializeLocalCrypto(bootstrapContext, request, {
      ...fixture,
      argon2: { derive },
    });
    close.push(first.close);
    const second = await initializeLocalCrypto(bootstrapContext, request, {
      ...nodeInitializationFixture(otherRoot),
      argon2: { derive },
    });
    close.push(second.close);
    const requestWithStatus = vi.fn();
    const { workflow } = await bootstrapFixture(bootstrapContext, requestWithStatus);
    const input = { context: bootstrapContext, password, recoveryKey };
    const mixedJournal = {
      ...first.bootstrap,
      bootstrapOperationMetadata: second.bootstrap.bootstrapOperationMetadata,
    };
    const mixedVerifier = {
      ...first.bootstrap,
      verifyRecoveryKey: second.bootstrap.verifyRecoveryKey,
    };
    expect(first.bootstrap.publicationDigest).not.toEqual(second.bootstrap.publicationDigest);
    for (const local of [mixedJournal, mixedVerifier]) {
      await expect(workflow.activate({ ...input, local })).rejects.toMatchObject({
        code: 'INVALID_INPUT',
      });
      await expect(workflow.replayActivation({ ...input, local })).rejects.toMatchObject({
        code: 'INVALID_INPUT',
      });
      await expect(workflow.recoverReceipt({ ...input, local })).rejects.toMatchObject({
        code: 'INVALID_INPUT',
      });
    }
    expect(requestWithStatus).not.toHaveBeenCalled();
    expect(derive).toHaveBeenCalledTimes(2);
    expect(await first.bootstrap.bootstrapOperationMetadata.read()).toBeNull();
    expect(await second.bootstrap.bootstrapOperationMetadata.read()).toBeNull();
  });

  it('refuses cold context substitution at the capability and persisted attempt boundaries', async () => {
    const ready = await create();
    close.push(ready.close);
    await ready.close();
    const openExistingStore = vi.fn(fixture.openExistingStore);
    const requestWithStatus = vi.fn();
    const { workflow } = await bootstrapFixture(bootstrapContext, requestWithStatus);
    const cold = createExistingBootstrapMetadataCapability(context, { openExistingStore });
    await expect(
      workflow.recoverReceipt({ context: bootstrapContext, local: cold }),
    ).rejects.toMatchObject({ code: 'INVALID_INPUT' });
    await expect(
      workflow.recoverReceipt({
        context: bootstrapContext,
        local: { ...cold, context: bootstrapContext },
      }),
    ).rejects.toMatchObject({ code: 'INVALID_INPUT' });
    expect(openExistingStore).not.toHaveBeenCalled();

    // The injected opener returns the real first device's file for the other device.
    const wrongStore = createExistingBootstrapMetadataCapability(bootstrapContext, {
      openExistingStore,
    });
    await expect(
      workflow.recoverReceipt({ context: bootstrapContext, local: wrongStore }),
    ).rejects.toMatchObject({ code: 'CONTEXT' });
    expect(openExistingStore).toHaveBeenCalledOnce();
    expect(requestWithStatus).not.toHaveBeenCalled();
    const original = createExistingBootstrapMetadataCapability(context, fixture);
    expect((await original.readAttempt()).operationMetadata).toBeNull();
  });

  it('recovers a durably prepared journal after SQLCipher closes without sending or writing', async () => {
    const warmStore = await fixture.openFreshStore();
    const warmClose = vi.spyOn(warmStore, 'close');
    const ready = await initializeLocalCrypto(
      bootstrapContext,
      { mode: 'create', credentialDescriptor: JSON.stringify(descriptor), password, recoveryKey },
      { ...fixture, openFreshStore: async () => warmStore },
    );
    close.push(ready.close);
    const write = warmStore.compareAndSetMetadata.bind(warmStore);
    const beforeEmission = vi.fn<(previous: string, next: string | null) => never>(() => {
      throw new Error('Synthetic stop before persisting emission');
    });
    vi.spyOn(warmStore, 'compareAndSetMetadata').mockImplementation((name, previous, next) => {
      if (name === initialBootstrapOperationMetadataKey && previous !== null) {
        beforeEmission(previous, next);
      }
      return write(name, previous, next);
    });
    const requestWithStatus = vi.fn<BootstrapHttpClient['requestWithStatus']>();
    const { workflow } = await bootstrapFixture(bootstrapContext, requestWithStatus);
    await expect(
      workflow.activate({
        context: bootstrapContext,
        local: ready.bootstrap,
        recoveryKey,
        password,
      }),
    ).resolves.toEqual({ status: 'not-sent' });
    const prepared = await warmStore.getMetadata(initialBootstrapOperationMetadataKey);
    expect(JSON.parse(prepared!)).toMatchObject({ status: 'prepared' });
    expect(beforeEmission).toHaveBeenCalledExactlyOnceWith(prepared, expect.any(String));
    expect(JSON.parse(beforeEmission.mock.calls[0]![1]!)).toMatchObject({
      status: 'emission-uncertain',
    });
    await ready.close();
    expect(warmClose).toHaveBeenCalledOnce();

    const coldStore = await fixture.openExistingStore();
    expect(coldStore).not.toBe(warmStore);
    const coldRead = vi.spyOn(coldStore, 'getMetadata');
    const coldClose = vi.spyOn(coldStore, 'close');
    const coldSet = vi.spyOn(coldStore, 'setMetadata');
    const coldCompareAndSet = vi.spyOn(coldStore, 'compareAndSetMetadata');
    const openExistingStore = vi.fn(async () => coldStore);
    const metadata = createExistingBootstrapMetadataCapability(bootstrapContext, {
      openExistingStore,
    });
    const { workflow: coldWorkflow } = await bootstrapFixture(bootstrapContext, requestWithStatus);
    await expect(
      coldWorkflow.recoverReceipt({ context: bootstrapContext, local: metadata }),
    ).resolves.toEqual({ status: 'not-sent' });
    expect(openExistingStore).toHaveBeenCalledOnce();
    expect(coldClose).toHaveBeenCalledOnce();
    expect(await coldRead.mock.results[1]?.value).toBe(prepared);
    expect(coldRead).toHaveBeenNthCalledWith(2, initialBootstrapOperationMetadataKey);
    expect(requestWithStatus).not.toHaveBeenCalled();
    expect(coldSet).not.toHaveBeenCalled();
    expect(coldCompareAndSet).not.toHaveBeenCalled();
  });

  it('counts real vault opens and SQLCipher journal I/O through activation, replay and cold receipt', async () => {
    const argon2 = { derive: vi.fn(fixture.argon2.derive) };
    const warm = { opens: 0, closes: 0, reads: 0, writes: 0 };
    const cold = { opens: 0, closes: 0, reads: 0, writes: 0 };
    function instrument(store: Store, counts: typeof warm) {
      counts.opens++;
      const read = store.getMetadata.bind(store);
      vi.spyOn(store, 'getMetadata').mockImplementation(async (name) => {
        if (name === initialBootstrapOperationMetadataKey) counts.reads++;
        return read(name);
      });
      const write = store.compareAndSetMetadata.bind(store);
      vi.spyOn(store, 'compareAndSetMetadata').mockImplementation(async (name, previous, next) => {
        if (name === initialBootstrapOperationMetadataKey) counts.writes++;
        return write(name, previous, next);
      });
      const closeStore = store.close.bind(store);
      vi.spyOn(store, 'close').mockImplementation(async () => {
        counts.closes++;
        await closeStore();
      });
      return store;
    }
    const ready = await initializeLocalCrypto(
      bootstrapContext,
      { mode: 'create', credentialDescriptor: JSON.stringify(descriptor), password, recoveryKey },
      {
        ...fixture,
        argon2,
        async openFreshStore() {
          return instrument(await fixture.openFreshStore(), warm);
        },
      },
    );
    close.push(ready.close);
    expect(warm).toEqual({ opens: 1, closes: 0, reads: 0, writes: 0 });
    const recoveryProof = await ready.bootstrap.verifyRecoveryKey({
      account: context.account,
      vaultId: context.vaultId,
      publicationBytes: ready.bootstrap.publication,
      recoveryKey,
    });
    expect(recoveryProof.method).toBe('account-vault-v1-recovery-open');
    expect(argon2.derive).toHaveBeenCalledTimes(1);
    await expect(
      ready.bootstrap.verifyActivationPassword({
        account: 'another-account',
        vaultId: context.vaultId,
        publicationBytes: ready.bootstrap.publication,
        password,
        credentialDescriptor: JSON.stringify(descriptor),
      }),
    ).rejects.toMatchObject({ code: 'ACCESS' });
    const divergentPublication = Uint8Array.from(ready.bootstrap.publication);
    divergentPublication[0] = (divergentPublication[0] ?? 0) ^ 1;
    await expect(
      ready.bootstrap.verifyActivationPassword({
        account: context.account,
        vaultId: context.vaultId,
        publicationBytes: divergentPublication,
        password,
        credentialDescriptor: JSON.stringify(descriptor),
      }),
    ).rejects.toMatchObject({ code: 'ACCESS' });
    expect(argon2.derive).toHaveBeenCalledTimes(1);

    const sent: unknown[] = [];
    let receiptKnown = false;
    await expect(
      ready.bootstrap.verifyActivationPassword({
        account: context.account,
        vaultId: context.vaultId,
        publicationBytes: ready.bootstrap.publication,
        password: 'synthetic incompatible password',
        credentialDescriptor: JSON.stringify(descriptor),
      }),
    ).rejects.toMatchObject({ code: 'ACCESS' });
    expect(argon2.derive).toHaveBeenCalledTimes(2);
    const { workflow, setDeviceState } = await bootstrapFixture(bootstrapContext, async (input) => {
      sent.push(input.body);
      if (!input.path.endsWith('/receipt')) {
        throw new ApplicationHttpError('timeout');
      }
      expect(cold.closes).toBe(cold.opens);
      if (!receiptKnown) return { status: 202, body: { transportVersion: 1, status: 'unknown' } };
      return committedReceipt(input.body);
    });
    const input = {
      context: bootstrapContext,
      local: ready.bootstrap,
      recoveryKey,
    };
    await setDeviceState('authorized');
    await expect(workflow.activate({ ...input, password })).rejects.toMatchObject({
      code: 'INVALID_STATE',
    });
    expect(warm).toEqual({ opens: 1, closes: 0, reads: 0, writes: 0 });
    expect(argon2.derive).toHaveBeenCalledTimes(2);
    expect(sent).toHaveLength(0);
    await setDeviceState('pending');
    await expect(
      workflow.activate({ ...input, password: 'synthetic incompatible password' }),
    ).rejects.toMatchObject({ code: 'ACCESS' });
    expect(sent).toHaveLength(0);
    expect(await ready.bootstrap.bootstrapOperationMetadata.read()).toBeNull();
    expect(argon2.derive).toHaveBeenCalledTimes(3);

    const beforeActivation = { ...warm };
    await expect(workflow.activate({ ...input, password })).resolves.toEqual({
      status: 'emission-uncertain',
    });
    expect(sent).toHaveLength(1);
    expect(argon2.derive).toHaveBeenCalledTimes(4);
    expect(warm).toEqual({ opens: 1, closes: 0, reads: beforeActivation.reads + 3, writes: 2 });

    // The activation may have succeeded although the response was lost.
    await setDeviceState('authorized');
    await expect(workflow.replayActivation({ ...input, password })).resolves.toEqual({
      status: 'emission-uncertain',
    });
    expect(sent).toHaveLength(3);
    expect(argon2.derive).toHaveBeenCalledTimes(5);
    expect(warm).toEqual({ opens: 1, closes: 0, reads: beforeActivation.reads + 5, writes: 2 });
    receiptKnown = true;
    await ready.close();
    expect(warm.closes).toBe(1);

    const metadata = createExistingBootstrapMetadataCapability(bootstrapContext, {
      async openExistingStore() {
        return instrument(await fixture.openExistingStore(), cold);
      },
    });
    const coldInput = {
      context: bootstrapContext,
      local: metadata,
    };
    await expect(workflow.recoverReceipt(coldInput)).resolves.toEqual({
      status: 'committed',
      source: 'server',
    });
    expect(cold).toEqual({ opens: 2, closes: 2, reads: 2, writes: 1 });
    expect(sent).toHaveLength(4);
    const original = vaultBootstrapSchema.parse(sent[0]);
    expect(original.descriptor).toEqual(descriptor);
    expect(sent[1]).toEqual(receiptRequest(original));
    expect(sent[2]).toEqual(original);
    expect(sent[3]).toEqual(receiptRequest(original));
    await expect(workflow.recoverReceipt(coldInput)).resolves.toEqual({
      status: 'committed',
      source: 'local-journal',
    });
    expect(cold).toEqual({ opens: 3, closes: 3, reads: 3, writes: 1 });
    expect(sent).toHaveLength(4);
    expect(argon2.derive).toHaveBeenCalledTimes(5);
  }, 15000);

  it('does not confirm a cold receipt if the persisted publication changes before CAS', async () => {
    const derive = vi.fn(fixture.argon2.derive);
    const ready = await initializeLocalCrypto(
      bootstrapContext,
      { mode: 'create', credentialDescriptor: JSON.stringify(descriptor), password, recoveryKey },
      { ...fixture, argon2: { derive } },
    );
    close.push(ready.close);
    let modifiedManifest: string | undefined;
    const requestWithStatus = vi.fn<BootstrapHttpClient['requestWithStatus']>(async (input) => {
      if (!input.path.endsWith('/receipt')) throw new ApplicationHttpError('timeout');
      // This disposable fixture replaces only the publication after the cold reader closed.
      const store = await fixture.openExistingStore();
      try {
        const manifest = await store.getMetadata(key);
        const publication = fields(manifest).publication!;
        const changed = `${publication.slice(0, -2)} ${publication.slice(-2)}`;
        modifiedManifest = JSON.stringify({ ...JSON.parse(manifest!), publication: changed });
        await store.setMetadata(key, modifiedManifest);
      } finally {
        await store.close();
      }
      return committedReceipt(input.body);
    });
    const { workflow } = await bootstrapFixture(bootstrapContext, requestWithStatus);
    await expect(
      workflow.activate({
        context: bootstrapContext,
        local: ready.bootstrap,
        password,
        recoveryKey,
      }),
    ).resolves.toEqual({ status: 'emission-uncertain' });
    const originalJournal = await ready.bootstrap.bootstrapOperationMetadata.read();
    expect(originalJournal).toContain('emission-uncertain');
    await ready.close();

    const differentSession = {
      ...bootstrapContext,
      sessionId: '41b90184-edc8-4e1c-8a03-85fe49576149',
    };
    const replacement = await bootstrapFixture(differentSession, requestWithStatus);

    const compareAndSet = vi.fn();
    const openExistingStore = vi.fn(async () => {
      const store = await fixture.openExistingStore();
      const compare = store.compareAndSetMetadata.bind(store);
      vi.spyOn(store, 'compareAndSetMetadata').mockImplementation(async (...args) => {
        compareAndSet(...args);
        return compare(...args);
      });
      return store;
    });
    const local = createExistingBootstrapMetadataCapability(bootstrapContext, {
      openExistingStore,
    });
    await expect(
      replacement.workflow.recoverReceipt({ context: differentSession, local }),
    ).resolves.toEqual({ status: 'emission-uncertain' });
    expect(openExistingStore).toHaveBeenCalledTimes(2);
    expect(compareAndSet).not.toHaveBeenCalled();
    expect(derive).toHaveBeenCalledTimes(2);
    expect(requestWithStatus).toHaveBeenCalledTimes(2);
    const sent = requestWithStatus.mock.calls.map(([request]) => request.body);
    expect(sent[1]).toEqual(receiptRequest(sent[0]));
    expect((await inspect()).raw === modifiedManifest).toBe(true);
    expect(await local.read()).toBe(originalJournal);
  });
});
