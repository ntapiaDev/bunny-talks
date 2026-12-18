import { beforeEach, expect, it, vi } from 'vitest';

const registrationDetails = { birthDate: '2000-02-29', termsVersion: 'qualification-fixture' };

const ids = {
  account: 'synthetic-account',
  device: 'd8c49125-e0fb-4a9e-bdc2-09c57ad4382a',
  vaultId: 'AQEBAQEBAQEBAQEBAQEBAQ',
  sessionId: 'cbbbf3b9-b6e3-41a2-8c6c-bbe37186625f',
};

const fixture = vi.hoisted(() => ({
  http: { request: vi.fn(), requestWithStatus: vi.fn() },
  login: vi.fn(),
  validateCurrent: vi.fn(),
  readRegistrationReceipt: vi.fn(),
  persistedRead: vi.fn(),
  discoverReservation: vi.fn(),
  inspect: vi.fn(),
  initialize: vi.fn(),
  openFreshStore: vi.fn(),
  openExistingStore: vi.fn(),
  createProvider: vi.fn(),
  confirmCallback: vi.fn(),
  confirmation: undefined as
    | undefined
    | {
        confirmRecoveryBackup(input: {
          account: string;
          vaultId: string;
          publicationDigest: string;
        }): Promise<unknown>;
      },
  local: undefined as
    | undefined
    | {
        bootstrap: {
          context: unknown;
          publicationDigest: string;
          bootstrapOperationMetadata: { read: ReturnType<typeof vi.fn> };
        };
        client: object;
        close: ReturnType<typeof vi.fn>;
      },
  bootstrap: {
    activate: vi.fn(),
    recoverReceipt: vi.fn(),
    replayActivation: vi.fn(),
  },
}));

vi.mock('expo-crypto', () => ({
  randomUUID: () => '77c612cf-753d-455a-9862-69059bab610a',
}));
vi.mock('../../../src/shared/http/http-composition.js', () => ({
  createMobileApplicationHttpClient: () => fixture.http,
  mobilePasswordRange: async () => {
    throw new Error('Synthetic HIBP transport interruption');
  },
}));
vi.mock('../../../src/auth/sessions/expo-session-storage.js', () => ({
  createExpoSessionPersistence: () => ({ read: fixture.persistedRead }),
}));
vi.mock('../../../src/auth/sessions/session-workflow.js', async (importOriginal) => ({
  ...(await importOriginal<typeof sessionComposition>()),
  createSessionWorkflow: () => ({
    login: fixture.login,
    validateCurrent: fixture.validateCurrent,
    readRegistrationReceipt: fixture.readRegistrationReceipt,
    requestRegistration: async () => {
      const result = await fixture.http.requestWithStatus({
        path: '/v1/auth/registration/request',
        expectedStatuses: [202],
      });
      if (result.body.status !== 'accepted')
        throw Object.assign(new Error(), { code: 'INVALID_RESPONSE' });
      return { status: 'accepted' };
    },
    completeRegistration: async (body: unknown) => {
      await fixture.http.requestWithStatus({
        path: '/v1/auth/registration/complete',
        body,
        expectedStatuses: [200],
      });
      return { status: 'account-created' };
    },
    bootstrapSession: {
      withValidatedSession: (callback: (current: object) => unknown) => callback({ session }),
    },
  }),
}));
vi.mock('../../../src/vault/bootstrap/initial-device-bootstrap-workflow.js', () => ({
  createInitialDeviceBootstrapWorkflow: (dependencies: { recoveryBackupConfirmation: unknown }) => {
    fixture.confirmation = dependencies.recoveryBackupConfirmation as typeof fixture.confirmation;
    return fixture.bootstrap;
  },
}));
vi.mock('../../../src/shared/crypto/random-provider.js', () => ({
  expoCryptographicRandomSource: { fill: vi.fn() },
}));
vi.mock('../../../src/vault/bootstrap/local-crypto-initialization.js', () => ({
  inspectExistingLocalInitialization: fixture.inspect,
  initializeLocalCrypto: fixture.initialize,
  isOwnedBootstrapCapability: () => false,
}));
vi.mock('../../../src/vault/bootstrap/expo-local-store.js', () => ({
  discoverLocalStoreReservation: fixture.discoverReservation,
  openFreshStore: fixture.openFreshStore,
  openExistingStore: fixture.openExistingStore,
}));
vi.mock('../../../src/shared/crypto/vault-native-provider.js', () => ({
  createVaultNativeProvider: fixture.createProvider,
}));

import * as sessionComposition from '../../../src/auth/sessions/session-workflow';
import { ApplicationHttpError } from '../../../src/shared/http/application-http';
import { createInitialDeviceApplication } from '../../../src/vault/bootstrap/initial-device-application';
import {
  InitialDeviceStoreCloseError,
  LocalStoreCloseError,
} from '../../../src/vault/bootstrap/local-store-close-error';

const config = {
  origin: 'https://api.fixture.invalid',
  timeoutMs: 5_000,
  maxResponseBytes: 20_000,
  recoveryBackupConfirmation: {
    confirmRecoveryBackup: fixture.confirmCallback,
  },
};
const session = {
  accountId: ids.account,
  deviceId: ids.device,
  sessionId: ids.sessionId,
  deviceState: 'pending',
  expiresAt: '2099-12-16T12:00:00.000Z',
  credentialRevision: '17',
  credentialDescriptor: {
    version: 1,
    profile: 'argon2id-64m-t3-p4-v19',
    salt: 'A'.repeat(22),
  } as const,
};
const identity = {
  accountId: ids.account,
  deviceId: ids.device,
  sessionId: ids.sessionId,
  expiresAt: session.expiresAt,
};
const localContext = { account: ids.account, device: ids.device, vaultId: ids.vaultId };
const backupConfirmation = {
  kind: 'user-confirmed-independent-recovery-backup',
  account: ids.account,
  vaultId: ids.vaultId,
  publicationDigest: 'digest-fixture',
} as const;

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}

function barrier<T>() {
  const entered = deferred<void>();
  const pending = deferred<T>();
  return {
    entered: entered.promise,
    wait() {
      entered.resolve();
      return pending.promise;
    },
    resolve: pending.resolve,
    reject: pending.reject,
  };
}

function localAttempt() {
  return {
    bootstrap: {
      context: localContext,
      publicationDigest: 'digest-fixture',
      bootstrapOperationMetadata: { read: vi.fn(async () => null) },
    },
    client: {},
    close: vi.fn(async () => undefined),
  };
}

function operationRecord(status: string) {
  return JSON.stringify({
    format: 'bootstrap-operation-v1',
    account: ids.account,
    device: ids.device,
    sessionId: ids.sessionId,
    vaultId: ids.vaultId,
    operationId: '77c612cf-753d-455a-9862-69059bab610a',
    expectedCredentialRevision: '17',
    candidateDigest: 'A'.repeat(43),
    status,
  });
}

function application() {
  return createInitialDeviceApplication(config);
}

function openLocal(app = application()) {
  fixture.persistedRead.mockResolvedValue({ status: 'active', session });
  fixture.validateCurrent.mockResolvedValue({ status: 'active', session });
  fixture.discoverReservation.mockResolvedValue({ status: 'none' });
  fixture.local = localAttempt();
  fixture.initialize.mockResolvedValue(fixture.local);
  return app
    .initializeLocal({
      context: localContext,
      mode: 'create',
      password: 'synthetic-password',
      recoveryKey: new Uint8Array(32).fill(7),
    })
    .then(() => app);
}

beforeEach(() => {
  vi.clearAllMocks();
  fixture.persistedRead.mockResolvedValue({ status: 'none' });
  fixture.validateCurrent.mockResolvedValue({ status: 'none' });
  fixture.discoverReservation.mockResolvedValue({ status: 'none' });
  fixture.inspect.mockResolvedValue({ status: 'ready', operationMetadata: null });
  fixture.local = localAttempt();
  fixture.initialize.mockImplementation(async () => fixture.local);
  fixture.createProvider.mockReturnValue({ derive: vi.fn() });
  fixture.confirmCallback.mockResolvedValue(backupConfirmation);
  fixture.bootstrap.activate.mockResolvedValue({ status: 'committed', source: 'server' });
  fixture.bootstrap.recoverReceipt.mockResolvedValue({ status: 'receipt-unknown' });
  fixture.bootstrap.replayActivation.mockResolvedValue({ status: 'unknown' });
});

it('uses the existing registration DTOs and response contracts without exposing app capabilities', async () => {
  fixture.http.requestWithStatus
    .mockResolvedValueOnce({ status: 202, body: { status: 'accepted' } })
    .mockResolvedValueOnce({ status: 200, body: { status: 'account-created' } });
  const app = application();
  await expect(app.requestEmailVerification({ email: 'user@example.com' })).resolves.toEqual({
    status: 'accepted',
  });
  await expect(
    app.completeEmailVerification({
      ...registrationDetails,
      token: 'e1.synthetic-proof',
      password: 'synthetic-password',
    }),
  ).resolves.toEqual({ status: 'account-created' });
  expect(fixture.http.requestWithStatus.mock.calls.map(([request]) => request)).toEqual([
    expect.objectContaining({ path: '/v1/auth/registration/request', expectedStatuses: [202] }),
    expect.objectContaining({
      path: '/v1/auth/registration/complete',
      expectedStatuses: [200],
      body: { ...registrationDetails, token: 'e1.synthetic-proof', password: 'synthetic-password' },
    }),
  ]);
  for (const property of ['http', 'sessions', 'bootstrap']) {
    expect(app).not.toHaveProperty(property);
  }
});

it('rejects malformed registration responses and never reports delivery or account identifiers', async () => {
  fixture.http.requestWithStatus.mockResolvedValueOnce({ status: 202, body: { status: 'sent' } });
  const app = application();
  await expect(app.requestEmailVerification({ email: 'user@example.com' })).rejects.toMatchObject({
    code: 'INVALID_RESPONSE',
  });
  fixture.http.requestWithStatus.mockResolvedValueOnce({
    status: 200,
    body: { status: 'account-created', accountId: 'unexpected' },
  });
  await expect(
    app.completeEmailVerification({ ...registrationDetails, token: 'e1.proof', password: 'x' }),
  ).resolves.toEqual({ status: 'account-created' });
});

it('releases the temporary password approval once a separate email receipt resolves', async () => {
  const app = application();
  const password = 'Synthetic-password42!';
  await expect(app.checkNewPassword(password)).resolves.toBe('unavailable');
  expect(app.confirmNewPassword(password)).toBe(true);
  fixture.readRegistrationReceipt.mockResolvedValueOnce({ status: 'account-created' });
  await expect(app.readEmailVerificationReceipt('e1.proof')).resolves.toEqual({
    status: 'account-created',
  });
  expect(app.confirmNewPassword(password)).toBe(false);
});

it('serializes login and session validation and rejects them after close', async () => {
  fixture.login.mockResolvedValue({ status: 'needs-validation', session: identity });
  fixture.validateCurrent.mockResolvedValue({ status: 'active', session });
  const app = application();
  await expect(
    app.login({ email: 'user@example.com', password: 'synthetic-password' }),
  ).resolves.toMatchObject({
    status: 'needs-validation',
  });
  await expect(app.validateOriginalSession()).resolves.toMatchObject({ status: 'active' });
  await app.close();
  await expect(app.login({})).rejects.toMatchObject({ code: 'INITIAL_DEVICE_APPLICATION_CLOSED' });
  await expect(app.validateOriginalSession()).rejects.toMatchObject({
    code: 'INITIAL_DEVICE_APPLICATION_CLOSED',
  });
});

it.each([
  ['no session', { status: 'none' }, 'none', 'none'],
  ['partial session', { status: 'partial' }, 'unused', 'partial'],
  ['no reservation', { status: 'active', session }, 'none', 'none'],
  ['partial reservation', { status: 'active', session }, 'reservation-partial', 'partial'],
  [
    'unavailable reservation',
    { status: 'active', session },
    'reservation-unavailable',
    'unavailable',
  ],
  ['reserved interrupted attempt', { status: 'active', session }, 'pending', 'pending'],
  [
    'ready without operation',
    { status: 'needs-validation', session },
    'ready-empty',
    'ready-empty',
  ],
  ['prepared operation', { status: 'active', session }, 'prepared', 'prepared'],
  ['uncertain operation', { status: 'active', session }, 'emission-uncertain', 'uncertain'],
  ['unknown receipt', { status: 'active', session }, 'unknown', 'uncertain'],
  ['terminal receipt', { status: 'active', session }, 'committed', 'terminal'],
  ['malformed journal', { status: 'active', session }, 'malformed', 'partial'],
  [
    'inaccessible local store',
    { status: 'active', session },
    'inspection-unavailable',
    'unavailable',
  ],
  ['partial local metadata', { status: 'active', session }, 'inspection-state', 'partial'],
  ['divergent local metadata', { status: 'active', session }, 'inspection-context', 'divergent'],
  [
    'prepared journal from the previous session',
    { status: 'active', session },
    'previous-session',
    'prepared',
  ],
])('discovers %s without mutation', async (_label, persisted, discoveryState, expected) => {
  fixture.persistedRead.mockResolvedValue(persisted);
  if (discoveryState === 'none') {
    fixture.discoverReservation.mockResolvedValue({ status: 'none' });
  } else if (discoveryState === 'reservation-partial') {
    fixture.discoverReservation.mockResolvedValue({ status: 'partial' });
  } else if (discoveryState === 'reservation-unavailable') {
    fixture.discoverReservation.mockResolvedValue({ status: 'unavailable' });
  } else if (discoveryState === 'unused') {
    // This branch is supplied by a malformed persisted-session result above.
  } else {
    fixture.discoverReservation.mockResolvedValue({ status: 'reserved', context: localContext });
    if (discoveryState === 'inspection-unavailable') {
      fixture.inspect.mockRejectedValueOnce(Object.assign(new Error(), { code: 'UNAVAILABLE' }));
    } else if (discoveryState === 'inspection-state') {
      fixture.inspect.mockRejectedValueOnce(Object.assign(new Error(), { code: 'STATE' }));
    } else if (discoveryState === 'inspection-context') {
      fixture.inspect.mockRejectedValueOnce(Object.assign(new Error(), { code: 'CONTEXT' }));
    } else if (discoveryState === 'pending')
      fixture.inspect.mockResolvedValue({ status: 'pending', operationMetadata: null });
    else if (discoveryState === 'ready-empty')
      fixture.inspect.mockResolvedValue({ status: 'ready', operationMetadata: null });
    else if (discoveryState === 'malformed')
      fixture.inspect.mockResolvedValue({ status: 'ready', operationMetadata: '{' });
    else if (discoveryState === 'previous-session')
      fixture.inspect.mockResolvedValue({
        status: 'ready',
        operationMetadata: operationRecord('prepared').replace(
          ids.sessionId,
          'd8c49125-e0fb-4a9e-bdc2-09c57ad4382b',
        ),
      });
    else
      fixture.inspect.mockResolvedValue({
        status: 'ready',
        operationMetadata: operationRecord(discoveryState as string),
      });
  }
  const app = application();
  const result = await app.discoverLocalContext();
  if (expected === 'pending')
    expect(result).toEqual({ status: 'reserved-pending', context: localContext });
  else if (expected === 'ready-empty')
    expect(result).toEqual({ status: 'ready-without-operation', context: localContext });
  else if (expected === 'prepared' || expected === 'uncertain') {
    expect(result).toEqual({ status: 'operation-prepared-or-uncertain', context: localContext });
  } else if (expected === 'terminal')
    expect(result).toEqual({ status: 'terminal-historical', context: localContext });
  else expect(result).toEqual({ status: expected });
  expect(fixture.initialize).not.toHaveBeenCalled();
  expect(fixture.openFreshStore).not.toHaveBeenCalled();
});

it('initializes a new attempt only after validating the original session and zeroes the transferred key', async () => {
  fixture.validateCurrent.mockResolvedValue({ status: 'active', session });
  fixture.discoverReservation.mockResolvedValue({ status: 'none' });
  fixture.local = localAttempt();
  fixture.initialize.mockResolvedValue(fixture.local);
  const app = application();
  const key = new Uint8Array(32).fill(9);
  await expect(
    app.initializeLocal({
      context: localContext,
      mode: 'create',
      password: 'synthetic-password',
      recoveryKey: key,
    }),
  ).resolves.toEqual({ status: 'local-attempt-open' });
  expect(fixture.validateCurrent).toHaveBeenCalledOnce();
  expect(fixture.initialize).toHaveBeenCalledOnce();
  expect(fixture.initialize.mock.calls[0]?.[0]).toEqual(localContext);
  expect(key.every((byte) => byte === 0)).toBe(true);
  expect(Object.keys(app)).not.toContain('client');
  await app.abandonLocalAttempt();
  expect(fixture.local!.close).toHaveBeenCalledOnce();
});

it.each([
  ['warm', 'missing', 'ready-without-operation', 0],
  ['warm', 'accepted', 'operation-prepared-or-uncertain', 1],
  ['cold', 'accepted', 'operation-prepared-or-uncertain', 1],
  ['warm', 'oversized', 'partial', 0],
  ['cold', 'oversized', 'partial', 0],
])('discovers a %s store with a %s journal', async (mode, size, status, count) => {
  const record = operationRecord('prepared');
  const raw = size === 'missing' ? null : size === 'oversized' ? record.padEnd(4097) : record;
  const app = application();
  if (mode === 'warm') {
    await openLocal(app);
    fixture.local!.bootstrap.bootstrapOperationMetadata.read.mockResolvedValueOnce(raw);
  } else {
    fixture.persistedRead.mockResolvedValue({ status: 'active', session });
    fixture.discoverReservation.mockResolvedValue({ status: 'reserved', context: localContext });
    fixture.inspect.mockResolvedValue({ status: 'ready', operationMetadata: raw });
  }
  const journal = fixture.local!.bootstrap.bootstrapOperationMetadata;
  const parse = vi.spyOn(JSON, 'parse');
  try {
    const result = await app.discoverLocalContext();
    expect(parse.mock.calls.filter(([input]) => input === raw)).toHaveLength(count);
    expect(result).toMatchObject({ status });
    if (size === 'missing') expect(result).toEqual({ status, context: localContext });
  } finally {
    parse.mockRestore();
    await app.close();
  }
  if (mode === 'warm') {
    expect(journal.read).toHaveBeenCalledOnce();
    expect(fixture.discoverReservation).toHaveBeenCalledOnce();
    expect(fixture.inspect).not.toHaveBeenCalled();
    expect(fixture.initialize).toHaveBeenCalledOnce();
  } else {
    expect(journal.read).not.toHaveBeenCalled();
    expect(fixture.inspect).toHaveBeenCalledOnce();
    expect(fixture.initialize).not.toHaveBeenCalled();
  }
  expect(fixture.openFreshStore).not.toHaveBeenCalled();
  expect(fixture.bootstrap.activate).not.toHaveBeenCalled();
});

it('wires activation, receipt and replay to the original session and same local capability', async () => {
  const app = await openLocal();
  const activationKey = new Uint8Array(32).fill(13);
  await expect(
    app.activate({ password: 'synthetic-password', recoveryKey: activationKey }),
  ).resolves.toEqual({
    status: 'committed',
    source: 'server',
  });
  await expect(app.recoverReceipt()).resolves.toEqual({ status: 'receipt-unknown' });
  await expect(app.replayActivation({ password: 'synthetic-password' })).resolves.toEqual({
    status: 'unknown',
  });
  expect(activationKey.every((byte) => byte === 0)).toBe(true);
  const expectedContext = { ...localContext, sessionId: ids.sessionId };
  expect(fixture.bootstrap.activate.mock.calls[0]?.[0]).toMatchObject({
    context: expectedContext,
    local: fixture.local!.bootstrap,
  });
  expect(fixture.bootstrap.recoverReceipt.mock.calls[0]?.[0]).toMatchObject({
    context: expectedContext,
    local: fixture.local!.bootstrap,
  });
  expect(fixture.bootstrap.replayActivation.mock.calls[0]?.[0]).toMatchObject({
    context: expectedContext,
    local: fixture.local!.bootstrap,
    password: 'synthetic-password',
  });
  await app.abandonLocalAttempt();
});

it.each([
  [
    'resume-password',
    { mode: 'resume', access: { type: 'password', password: 'synthetic-password' } },
  ],
  [
    'resume-recovery',
    { mode: 'resume', access: { type: 'recovery', recoveryKey: expect.any(Uint8Array) } },
  ],
])(
  'wires %s to the existing local initializer and requires its reserved vault',
  async (mode, expected) => {
    fixture.validateCurrent.mockResolvedValue({ status: 'active', session });
    fixture.discoverReservation.mockResolvedValue({ status: 'reserved', context: localContext });
    fixture.inspect.mockResolvedValue({ status: 'ready', operationMetadata: null });
    const app = application();
    const key = mode === 'resume-recovery' ? new Uint8Array(32).fill(3) : undefined;
    const result = await app.initializeLocal({
      context: localContext,
      mode: mode as 'resume-password' | 'resume-recovery',
      password: 'synthetic-password',
      ...(key ? { recoveryKey: key } : {}),
    });
    expect(result).toEqual({ status: 'local-attempt-open' });
    expect(fixture.initialize.mock.calls[0]?.[1]).toEqual(expected);
    expect(fixture.inspect).not.toHaveBeenCalled();
    if (key) expect(key.every((byte) => byte === 0)).toBe(true);
    await app.abandonLocalAttempt();
  },
);

it('reserves initialization synchronously and prevents duplicate validation, opens and KDF setup', async () => {
  const validation = deferred<{ status: string; session: typeof session }>();
  fixture.validateCurrent.mockReturnValueOnce(validation.promise);
  const app = application();
  const first = app.initializeLocal({
    context: localContext,
    mode: 'create',
    password: 'synthetic-password',
    recoveryKey: new Uint8Array(32).fill(1),
  });
  const secondKey = new Uint8Array(32).fill(2);
  await expect(
    app.initializeLocal({
      context: localContext,
      mode: 'create',
      password: 'synthetic-password',
      recoveryKey: secondKey,
    }),
  ).rejects.toMatchObject({ code: 'INITIAL_DEVICE_OPERATION_BUSY' });
  expect(secondKey.every((byte) => byte === 0)).toBe(true);
  expect(fixture.validateCurrent).toHaveBeenCalledOnce();
  expect(fixture.initialize).not.toHaveBeenCalled();
  validation.resolve({ status: 'active', session });
  await expect(first).resolves.toEqual({ status: 'local-attempt-open' });
  expect(fixture.initialize).toHaveBeenCalledOnce();
  expect(fixture.createProvider).toHaveBeenCalledOnce();
  await app.abandonLocalAttempt();
});

it('excludes local discovery while initial session validation owns the attempt', async () => {
  const validation = deferred<{ status: string; session: typeof session }>();
  fixture.validateCurrent.mockReturnValueOnce(validation.promise);
  fixture.persistedRead.mockResolvedValue({ status: 'none' });
  const app = application();
  const initialization = app.initializeLocal({
    context: localContext,
    mode: 'create',
    password: 'synthetic-password',
    recoveryKey: new Uint8Array(32).fill(21),
  });
  await expect(app.discoverLocalContext()).rejects.toMatchObject({
    code: 'INITIAL_DEVICE_OPERATION_BUSY',
  });
  await expect(app.validateOriginalSession()).rejects.toMatchObject(busy);
  expect(fixture.validateCurrent).toHaveBeenCalledOnce();
  expect(fixture.persistedRead).not.toHaveBeenCalled();
  validation.resolve({ status: 'active', session });
  await initialization;
  await app.abandonLocalAttempt();
});

it('cancels during session validation, waits for the old attempt, then permits a fresh attempt', async () => {
  const validation = barrier<{ status: string; session: typeof session }>();
  fixture.validateCurrent
    .mockImplementationOnce(validation.wait)
    .mockResolvedValue({ status: 'active', session });
  const app = application();
  const key = new Uint8Array(32).fill(4);
  const first = app.initializeLocal({ ...createInput(), recoveryKey: key });
  await validation.entered;
  const abandoned = app.abandonLocalAttempt();
  const nextKey = new Uint8Array(32).fill(18);
  await expect(
    app.initializeLocal({
      context: localContext,
      mode: 'create',
      password: 'synthetic-password',
      recoveryKey: nextKey,
    }),
  ).rejects.toMatchObject({ code: 'INITIAL_DEVICE_OPERATION_BUSY' });
  expect(nextKey.every((byte) => byte === 0)).toBe(true);
  validation.resolve({ status: 'active', session });
  await expect(first).rejects.toMatchObject({ code: 'INITIAL_DEVICE_ATTEMPT_ABANDONED' });
  await abandoned;
  expect(key).toEqual(new Uint8Array(32));
  expect(fixture.discoverReservation).not.toHaveBeenCalled();
  expect(fixture.initialize).not.toHaveBeenCalled();
  const next = await app.initializeLocal({
    context: localContext,
    mode: 'create',
    password: 'synthetic-password',
    recoveryKey: new Uint8Array(32).fill(5),
  });
  expect(next).toEqual({ status: 'local-attempt-open' });
  await app.abandonLocalAttempt();
  expect(fixture.local!.close).toHaveBeenCalledOnce();
});

it('cancels during reservation discovery before loading cryptography or initializing a store', async () => {
  fixture.validateCurrent.mockResolvedValue({ status: 'active', session });
  const reservation = barrier<{ status: string }>();
  fixture.discoverReservation.mockImplementationOnce(reservation.wait);
  const app = application();
  const init = app.initializeLocal({
    context: localContext,
    mode: 'create',
    password: 'synthetic-password',
    recoveryKey: new Uint8Array(32).fill(14),
  });
  await reservation.entered;
  const abandoning = app.abandonLocalAttempt();
  reservation.resolve({ status: 'none' });
  await expect(init).rejects.toMatchObject({ code: 'INITIAL_DEVICE_ATTEMPT_ABANDONED' });
  await abandoning;
  expect(fixture.initialize).not.toHaveBeenCalled();
  expect(fixture.createProvider).not.toHaveBeenCalled();
});

it('closes a store that opens after cancellation and does not publish it to a later attempt', async () => {
  fixture.validateCurrent.mockResolvedValue({ status: 'active', session });
  fixture.discoverReservation.mockResolvedValue({ status: 'none' });
  const opening = barrier<ReturnType<typeof localAttempt>>();
  fixture.initialize.mockImplementationOnce(opening.wait);
  const app = application();
  const init = app.initializeLocal({
    context: localContext,
    mode: 'create',
    password: 'synthetic-password',
    recoveryKey: new Uint8Array(32).fill(6),
  });
  await opening.entered;
  const abandoned = app.abandonLocalAttempt();
  const late = localAttempt();
  opening.resolve(late);
  await expect(init).rejects.toMatchObject({ code: 'INITIAL_DEVICE_ATTEMPT_ABANDONED' });
  await abandoned;
  expect(late.close).toHaveBeenCalledOnce();
  expect(
    await app.initializeLocal({
      context: localContext,
      mode: 'create',
      password: 'synthetic-password',
      recoveryKey: new Uint8Array(32).fill(7),
    }),
  ).toEqual({ status: 'local-attempt-open' });
  await app.abandonLocalAttempt();
  expect(late.close).toHaveBeenCalledOnce();
});

it('clears a rejected lazy dependency composition and permits a later explicit retry', async () => {
  fixture.validateCurrent.mockResolvedValue({ status: 'active', session });
  fixture.discoverReservation.mockResolvedValue({ status: 'none' });
  fixture.createProvider.mockImplementationOnce(() => {
    throw new Error('Synthetic provider construction failure');
  });
  const app = application();
  await expect(
    app.initializeLocal({
      context: localContext,
      mode: 'create',
      password: 'synthetic-password',
      recoveryKey: new Uint8Array(32).fill(15),
    }),
  ).rejects.toThrow('Synthetic provider construction failure');
  expect(fixture.initialize).not.toHaveBeenCalled();
  await expect(
    app.initializeLocal({
      context: localContext,
      mode: 'create',
      password: 'synthetic-password',
      recoveryKey: new Uint8Array(32).fill(16),
    }),
  ).resolves.toEqual({ status: 'local-attempt-open' });
  expect(fixture.createProvider).toHaveBeenCalledTimes(2);
  expect(fixture.initialize).toHaveBeenCalledOnce();
  await app.abandonLocalAttempt();
});

it.each([
  ['closed façade', 'closed'],
  ['invalid session', 'session'],
  ['unavailable local context', 'discovery'],
  ['invalid recovery key', 'key'],
  ['invalid mode', 'mode'],
])('wipes a transferred recovery buffer on the %s early-refusal path', async (_label, failure) => {
  const app = application();
  const key = new Uint8Array(failure === 'key' ? 31 : 32).fill(17);
  if (failure === 'closed') await app.close();
  if (failure === 'discovery') {
    fixture.validateCurrent.mockResolvedValue({ status: 'active', session });
    fixture.discoverReservation.mockResolvedValue({ status: 'unavailable' });
  }
  if (failure === 'mode') {
    await expect(
      app.initializeLocal({
        context: localContext,
        mode: 'invalid' as never,
        password: 'synthetic-password',
        recoveryKey: key,
      }),
    ).rejects.toMatchObject({ code: 'INVALID_LOCAL_INITIALIZATION_INPUT' });
  } else {
    await expect(
      app.initializeLocal({
        context: localContext,
        mode: 'create',
        password: 'synthetic-password',
        recoveryKey: key,
      }),
    ).rejects.toBeDefined();
  }
  expect(key.every((byte) => byte === 0)).toBe(true);
  expect(fixture.initialize).not.toHaveBeenCalled();
  if (failure !== 'closed') await app.close();
});

it('aborts an outstanding backup confirmation and closes only after the workflow settles', async () => {
  const app = await openLocal();
  const confirmation = barrier<unknown>();
  fixture.confirmCallback.mockImplementationOnce(confirmation.wait);
  const workflowEntered = deferred<void>();
  fixture.bootstrap.activate.mockImplementationOnce(async () => {
    workflowEntered.resolve();
    const result = await fixture.confirmation!.confirmRecoveryBackup({
      account: ids.account,
      vaultId: ids.vaultId,
      publicationDigest: 'digest-fixture',
    });
    expect(result).toBeNull();
    return { status: 'not-sent' };
  });
  const key = new Uint8Array(32).fill(8);
  const activation = app.activate({ password: 'synthetic-password', recoveryKey: key });
  await workflowEntered.promise;
  expect(key.every((byte) => byte === 0)).toBe(true);
  await confirmation.entered;
  const signal = fixture.confirmCallback.mock.calls[0]?.[0].signal as AbortSignal;
  let reentrantAbandon: Promise<void> | undefined;
  signal.addEventListener('abort', () => {
    reentrantAbandon = app.abandonLocalAttempt();
  });
  const abandoning = app.abandonLocalAttempt();
  expect(signal.aborted).toBe(true);
  expect(reentrantAbandon).toBe(abandoning);
  await expect(activation).resolves.toEqual({ status: 'not-sent' });
  await abandoning;
  expect(fixture.local!.close).toHaveBeenCalledOnce();
  confirmation.resolve(backupConfirmation);
});

it('waits for an already emitted bootstrap operation before closing and preserves its uncertain result', async () => {
  const app = await openLocal();
  const request = barrier<{ status: string }>();
  fixture.bootstrap.activate.mockImplementationOnce(request.wait);
  const activation = app.activate({
    password: 'synthetic-password',
    recoveryKey: new Uint8Array(32).fill(10),
  });
  await request.entered;
  const closing = app.close();
  expect(fixture.local!.close).not.toHaveBeenCalled();
  await expect(app.recoverReceipt()).rejects.toMatchObject({
    code: 'INITIAL_DEVICE_APPLICATION_CLOSED',
  });
  request.resolve({ status: 'emission-uncertain' });
  await expect(activation).resolves.toEqual({ status: 'emission-uncertain' });
  await closing;
  await app.close();
  expect(fixture.local!.close).toHaveBeenCalledOnce();
});

it('excludes receipt and replay while another owned bootstrap operation is in flight', async () => {
  const app = await openLocal();
  const activationResult = barrier<{ status: string }>();
  fixture.bootstrap.activate.mockImplementationOnce(activationResult.wait);
  const activation = app.activate({
    password: 'synthetic-password',
    recoveryKey: new Uint8Array(32).fill(19),
  });
  await activationResult.entered;
  await expect(app.recoverReceipt()).rejects.toMatchObject({
    code: 'INITIAL_DEVICE_OPERATION_BUSY',
  });
  await expect(app.replayActivation({ password: 'synthetic-password' })).rejects.toMatchObject({
    code: 'INITIAL_DEVICE_OPERATION_BUSY',
  });
  await expect(app.validateOriginalSession()).rejects.toMatchObject(busy);
  expect(fixture.validateCurrent).toHaveBeenCalledOnce();
  expect(fixture.bootstrap.recoverReceipt).not.toHaveBeenCalled();
  expect(fixture.bootstrap.replayActivation).not.toHaveBeenCalled();
  activationResult.resolve({ status: 'emission-uncertain' });
  await expect(activation).resolves.toEqual({ status: 'emission-uncertain' });
  await app.abandonLocalAttempt();
});

it('keeps the validated context and owned local capability when activation input has extra fields', async () => {
  fixture.bootstrap.activate.mockResolvedValueOnce({ status: 'activated' });
  const app = await openLocal();
  await app.activate({
    password: 'synthetic-password',
    recoveryKey: new Uint8Array(32).fill(22),
    context: { account: 'attacker-account', device: 'attacker-device', vaultId: 'attacker-vault' },
    local: { bootstrapOperationMetadata: { read: vi.fn() } },
  } as never);
  const [activation] = fixture.bootstrap.activate.mock.calls[0]!;
  expect(activation.context).toEqual({ ...localContext, sessionId: ids.sessionId });
  expect(activation.local).toBe(fixture.local!.bootstrap);
  await app.abandonLocalAttempt();
});

it('rejects session/context changes and all sensitive actions after abandonment', async () => {
  fixture.validateCurrent.mockResolvedValue({
    status: 'active',
    session: { ...session, accountId: 'different-account' },
  });
  const app = application();
  await expect(
    app.initializeLocal({
      context: localContext,
      mode: 'create',
      password: 'synthetic-password',
      recoveryKey: new Uint8Array(32).fill(11),
    }),
  ).rejects.toMatchObject({ code: 'ORIGINAL_SESSION_REQUIRED' });
  expect(fixture.discoverReservation).not.toHaveBeenCalled();
  expect(fixture.initialize).not.toHaveBeenCalled();
  await expect(
    app.activate({ password: 'x', recoveryKey: new Uint8Array(32).fill(12) }),
  ).rejects.toMatchObject({ code: 'LOCAL_ATTEMPT_REQUIRED' });
  await app.close();
  await expect(app.discoverLocalContext()).rejects.toMatchObject({
    code: 'INITIAL_DEVICE_APPLICATION_CLOSED',
  });
});

function createInput() {
  return {
    context: { ...localContext },
    mode: 'create' as const,
    password: 'synthetic-password',
    recoveryKey: new Uint8Array(32).fill(42),
  };
}

const activeSession = { status: 'active', session };
const reserved = { status: 'reserved', context: localContext };
const inspected = { status: 'ready', operationMetadata: null };
const busy = { code: 'INITIAL_DEVICE_OPERATION_BUSY' };
const closed = { code: 'INITIAL_DEVICE_APPLICATION_CLOSED' };
const failedClose = { code: 'INITIAL_DEVICE_STORE_CLOSE_FAILED' };
const credentials = { email: 'user@example.com', password: 'synthetic-password' };

it('reports the same session substep for manual validation and failed local revalidation', async () => {
  const failure = new ApplicationHttpError('network');
  fixture.validateCurrent.mockImplementation(
    async (progress: sessionComposition.SessionValidationProgress) => {
      sessionComposition.SessionValidationProgress.record(progress, 'authenticated-request');
      throw failure;
    },
  );
  const app = application();
  const observe = vi.fn();
  await expect(app.validateOriginalSession(observe)).rejects.toBe(failure);
  expect(observe).toHaveBeenCalledExactlyOnceWith({
    step: 'session-validation',
    sessionStep: 'authenticated-request',
  });
  observe.mockClear();

  const input = createInput();
  await expect(app.initializeLocal(input, observe)).rejects.toBe(failure);
  expect(observe).toHaveBeenCalledExactlyOnceWith({
    step: 'session-revalidation',
    sessionStep: 'authenticated-request',
  });
  expect(fixture.validateCurrent).toHaveBeenCalledTimes(2);
  expect(fixture.discoverReservation).not.toHaveBeenCalled();
  expect(fixture.createProvider).not.toHaveBeenCalled();
  expect(fixture.initialize).not.toHaveBeenCalled();
  expect(input.recoveryKey).toEqual(new Uint8Array(32));
});

it.each(['reservation', 'dependencies', 'local-crypto'] as const)(
  'reports the last local step when %s fails after session revalidation',
  async (step) => {
    const failure = new Error('Synthetic local fault');
    fixture.validateCurrent.mockResolvedValue(activeSession);
    if (step === 'reservation') fixture.discoverReservation.mockResolvedValue(reserved);
    if (step === 'dependencies') {
      fixture.createProvider.mockImplementationOnce(() => {
        throw failure;
      });
    }
    if (step === 'local-crypto') fixture.initialize.mockRejectedValueOnce(failure);

    const app = application();
    const observe = vi.fn();
    const attempt = app.initializeLocal(createInput(), observe);
    if (step === 'reservation') {
      await expect(attempt).rejects.toMatchObject({ code: 'LOCAL_CONTEXT_ALREADY_EXISTS' });
    } else {
      await expect(attempt).rejects.toBe(failure);
    }
    expect(observe).toHaveBeenCalledExactlyOnceWith({ step });
    expect(fixture.validateCurrent).toHaveBeenCalledOnce();
    expect(fixture.discoverReservation).toHaveBeenCalledOnce();
    expect(fixture.initialize).toHaveBeenCalledTimes(step === 'local-crypto' ? 1 : 0);
  },
);

it.each(['session read', 'reservation', 'SQLCipher inspection'] as const)(
  'excludes other operations while cold discovery waits for %s',
  async (phase) => {
    const read = barrier<typeof activeSession>();
    const reservation = barrier<typeof reserved>();
    const inspection = barrier<typeof inspected>();
    fixture.persistedRead.mockResolvedValue(activeSession);
    fixture.discoverReservation.mockResolvedValue(reserved);
    if (phase === 'session read') fixture.persistedRead.mockImplementationOnce(read.wait);
    if (phase === 'reservation') {
      fixture.discoverReservation.mockImplementationOnce(reservation.wait);
    }
    if (phase === 'SQLCipher inspection') fixture.inspect.mockImplementationOnce(inspection.wait);

    const app = application();
    const discovery = app.discoverLocalContext();
    await { 'session read': read, reservation, 'SQLCipher inspection': inspection }[phase].entered;
    const input = createInput();
    await expect(app.initializeLocal(input)).rejects.toMatchObject(busy);
    expect(input.recoveryKey).toEqual(new Uint8Array(32));
    await expect(app.login(credentials)).rejects.toMatchObject(busy);
    await expect(app.validateOriginalSession()).rejects.toMatchObject(busy);
    await expect(app.discoverLocalContext()).rejects.toMatchObject(busy);
    expect(fixture.initialize).not.toHaveBeenCalled();
    expect(fixture.validateCurrent).not.toHaveBeenCalled();
    expect(fixture.login).not.toHaveBeenCalled();
    read.resolve(activeSession);
    reservation.resolve(reserved);
    inspection.resolve(inspected);
    await expect(discovery).resolves.toMatchObject({ status: 'ready-without-operation' });
    expect(fixture.persistedRead).toHaveBeenCalledOnce();
    expect(fixture.discoverReservation).toHaveBeenCalledOnce();
    expect(fixture.inspect).toHaveBeenCalledOnce();
    expect(fixture.createProvider).not.toHaveBeenCalled();
    await app.close();
  },
);

it.each(['session read', 'reservation', 'SQLCipher inspection'] as const)(
  'drains cold discovery on close during %s without starting another storage phase',
  async (phase) => {
    const read = barrier<typeof activeSession>();
    const reservation = barrier<typeof reserved>();
    const inspection = barrier<typeof inspected>();
    fixture.persistedRead.mockResolvedValue(activeSession);
    fixture.discoverReservation.mockResolvedValue(reserved);
    if (phase === 'session read') fixture.persistedRead.mockImplementationOnce(read.wait);
    if (phase === 'reservation')
      fixture.discoverReservation.mockImplementationOnce(reservation.wait);
    if (phase === 'SQLCipher inspection') fixture.inspect.mockImplementationOnce(inspection.wait);

    const app = application();
    const discovery = app.discoverLocalContext();
    await { 'session read': read, reservation, 'SQLCipher inspection': inspection }[phase].entered;
    const check =
      phase === 'SQLCipher inspection'
        ? expect(discovery).resolves.toMatchObject({ status: 'ready-without-operation' })
        : expect(discovery).rejects.toMatchObject(closed);
    const completed = vi.fn();
    const closing = app.close().then(completed);
    await expect(app.discoverLocalContext()).rejects.toMatchObject(closed);
    expect(completed).not.toHaveBeenCalled();
    read.resolve(activeSession);
    reservation.resolve(reserved);
    inspection.resolve(inspected);
    await check;
    await closing;
    expect(fixture.discoverReservation).toHaveBeenCalledTimes(phase === 'session read' ? 0 : 1);
    expect(fixture.inspect).toHaveBeenCalledTimes(phase === 'SQLCipher inspection' ? 1 : 0);
  },
);

it('refuses discovery during login and drains the session operation on close', async () => {
  const login = barrier<{ status: 'needs-validation'; session: typeof identity }>();
  fixture.login.mockImplementationOnce(login.wait);
  const app = application();
  const loggingIn = app.login(credentials);
  await login.entered;
  await expect(app.discoverLocalContext()).rejects.toMatchObject(busy);
  await app.abandonLocalAttempt();
  const complete = vi.fn();
  const closing = app.close().then(complete);
  await expect(app.login(credentials)).rejects.toMatchObject(closed);
  expect(complete).not.toHaveBeenCalled();
  login.resolve({ status: 'needs-validation', session: identity });
  await expect(loggingIn).resolves.toEqual({ status: 'needs-validation', session: identity });
  await closing;
  expect(fixture.persistedRead).not.toHaveBeenCalled();
});

it('revalidates the original session on an idle warm attempt and refuses a different session', async () => {
  const app = await openLocal();
  await expect(app.validateOriginalSession()).resolves.toEqual(activeSession);
  fixture.validateCurrent.mockResolvedValueOnce({
    ...activeSession,
    session: { ...session, sessionId: '00000000-0000-4000-8000-000000000001' },
  });
  await expect(app.validateOriginalSession()).rejects.toMatchObject({
    code: 'ORIGINAL_SESSION_REQUIRED',
  });
  await expect(app.login(credentials)).rejects.toMatchObject(busy);
  await app.recoverReceipt();
  expect(fixture.bootstrap.recoverReceipt).toHaveBeenCalledWith(
    expect.objectContaining({ context: { ...localContext, sessionId: ids.sessionId } }),
  );
  expect(fixture.validateCurrent).toHaveBeenCalledTimes(3);
  await app.close();
});

it.each(['abandon', 'close'] as const)(
  '%s drains an explicit validation before closing the warm store',
  async (method) => {
    const app = await openLocal();
    const validation = barrier<typeof activeSession>();
    fixture.validateCurrent.mockImplementationOnce(validation.wait);
    const validating = app.validateOriginalSession();
    await validation.entered;
    await expect(app.discoverLocalContext()).rejects.toMatchObject(busy);
    await expect(app.recoverReceipt()).rejects.toMatchObject(busy);
    const stopping = method === 'abandon' ? app.abandonLocalAttempt() : app.close();
    expect(fixture.local!.close).not.toHaveBeenCalled();
    validation.resolve(activeSession);
    await expect(validating).resolves.toEqual(activeSession);
    await stopping;
    expect(fixture.local!.close).toHaveBeenCalledOnce();
    await app.close();
  },
);

it('reports failure to both abandon and initialization when closing a late store fails', async () => {
  fixture.validateCurrent.mockResolvedValue(activeSession);
  const opening = barrier<ReturnType<typeof localAttempt>>();
  fixture.initialize.mockImplementationOnce(opening.wait);
  const app = application();
  const input = createInput();
  const observe = vi.fn(async () => {
    throw new Error('Synthetic observer rejection');
  });
  const initializing = expect(app.initializeLocal(input, observe)).rejects.toBeInstanceOf(
    InitialDeviceStoreCloseError,
  );
  await opening.entered;
  expect(observe).not.toHaveBeenCalled();
  expect(input.recoveryKey).toEqual(new Uint8Array(32));
  const late = localAttempt();
  late.close.mockRejectedValue(new Error('synthetic close rejection'));
  const abandoned = app.abandonLocalAttempt();
  expect(app.abandonLocalAttempt()).toBe(abandoned);
  const check = expect(abandoned).rejects.toMatchObject(failedClose);
  opening.resolve(late);
  await Promise.all([check, initializing]);
  expect(observe).toHaveBeenCalledExactlyOnceWith({ step: 'local-crypto' });
  await expect(app.initializeLocal(createInput())).rejects.toMatchObject(failedClose);
  await expect(app.close()).rejects.toMatchObject(failedClose);
  expect(late.close).toHaveBeenCalledOnce();
  expect(fixture.initialize).toHaveBeenCalledOnce();
});

it.each(['abandon', 'close'] as const)(
  '%s retains a failed warm close and does not retry it',
  async (method) => {
    const app = await openLocal();
    fixture.local!.close.mockRejectedValue(new Error('synthetic close rejection'));
    const stop = method === 'abandon' ? app.abandonLocalAttempt : app.close;
    const stopping = stop();
    expect(stop()).toBe(stopping);
    await expect(stopping).rejects.toMatchObject(failedClose);
    await expect(app.abandonLocalAttempt()).rejects.toMatchObject(failedClose);
    await expect(app.initializeLocal(createInput())).rejects.toMatchObject(
      method === 'close' ? closed : failedClose,
    );
    await expect(app.close()).rejects.toMatchObject(failedClose);
    expect(fixture.local!.close).toHaveBeenCalledOnce();
  },
);

it('preserves an uncertain activation result even if the following close fails', async () => {
  const app = await openLocal();
  const request = barrier<{ status: 'emission-uncertain' }>();
  fixture.bootstrap.activate.mockImplementationOnce(request.wait);
  fixture.local!.close.mockRejectedValue(new Error('synthetic close rejection'));
  const activation = app.activate(createInput());
  await request.entered;
  const closing = expect(app.close()).rejects.toMatchObject(failedClose);
  expect(fixture.local!.close).not.toHaveBeenCalled();
  request.resolve({ status: 'emission-uncertain' });
  await expect(activation).resolves.toEqual({ status: 'emission-uncertain' });
  await closing;
  expect(fixture.local!.close).toHaveBeenCalledOnce();
});

it.each(['inspection', 'initialization'] as const)(
  'retains a closure failure reported before the %s returns a store',
  async (phase) => {
    fixture.persistedRead.mockResolvedValue(activeSession);
    fixture.validateCurrent.mockResolvedValue(activeSession);
    const app = application();
    if (phase === 'inspection') {
      fixture.discoverReservation.mockResolvedValue(reserved);
      fixture.inspect.mockRejectedValueOnce(new LocalStoreCloseError());
      await expect(app.discoverLocalContext()).rejects.toMatchObject(failedClose);
    } else {
      fixture.initialize.mockRejectedValueOnce(new LocalStoreCloseError());
      await expect(app.initializeLocal(createInput())).rejects.toMatchObject(failedClose);
    }
    await expect(app.discoverLocalContext()).rejects.toMatchObject(failedClose);
    await expect(app.initializeLocal(createInput())).rejects.toMatchObject(failedClose);
    await expect(app.close()).rejects.toMatchObject(failedClose);
  },
);

it.each([
  'at invocation',
  'during validation',
  'during reservation',
  'during loading',
  'at initializer handoff',
] as const)('uses only the initialization input captured %s', async (phase) => {
  const input = { ...createInput(), mode: 'create' as string };
  const key = input.recoveryKey;
  const replacement = new Uint8Array(32).fill(53);
  const originalPassword = input.password;
  function mutate() {
    Object.assign(input.context, {
      account: 'other-account',
      device: 'other-device',
      vaultId: 'other-vault',
    });
    Object.assign(input, {
      context: { ...input.context },
      mode: 'resume-recovery',
      password: 'other-password',
      recoveryKey: replacement,
    });
  }

  const validation = barrier<typeof activeSession>();
  const reservation = barrier<{ status: 'none' }>();
  fixture.validateCurrent.mockResolvedValue(activeSession);
  if (phase === 'during validation')
    fixture.validateCurrent.mockImplementationOnce(validation.wait);
  if (phase === 'during reservation')
    fixture.discoverReservation.mockImplementationOnce(reservation.wait);
  if (phase === 'during loading')
    fixture.createProvider.mockImplementationOnce(() => {
      mutate();
      return { derive: vi.fn() };
    });
  fixture.initialize.mockImplementationOnce(async (context, request) => {
    if (phase === 'at initializer handoff') mutate();
    expect(context).toEqual(localContext);
    expect(request).toMatchObject({ mode: 'create', password: originalPassword, recoveryKey: key });
    expect(request.recoveryKey).toBe(key);
    expect(key).toEqual(new Uint8Array(32).fill(42));
    return fixture.local;
  });
  const app = application();
  const initializing = app.initializeLocal(input as ReturnType<typeof createInput>);
  if (phase === 'at invocation') mutate();
  if (phase === 'during validation') {
    await validation.entered;
    mutate();
    validation.resolve(activeSession);
  }
  if (phase === 'during reservation') {
    await reservation.entered;
    mutate();
    reservation.resolve({ status: 'none' });
  }
  await expect(initializing).resolves.toEqual({ status: 'local-attempt-open' });
  expect(fixture.discoverReservation).toHaveBeenCalledWith(ids.account, ids.device);
  expect(key).toEqual(new Uint8Array(32));
  expect(replacement).toEqual(new Uint8Array(32).fill(53));
  await app.close();
});

it('captures activation and replay inputs before their asynchronous work starts', async () => {
  const app = await openLocal();
  const key = new Uint8Array(32).fill(42);
  const replacement = new Uint8Array(32).fill(53);
  const input = { password: 'original-password', recoveryKey: key };
  const replay = { password: 'original-replay' };
  const activation = app.activate(input);
  Object.assign(input, { password: 'changed', recoveryKey: replacement });
  await activation;
  const replaying = app.replayActivation(replay);
  replay.password = 'changed';
  await replaying;
  expect(fixture.bootstrap.activate.mock.calls[0]?.[0].password).toBe('original-password');
  expect(fixture.bootstrap.activate.mock.calls[0]?.[0].recoveryKey).toBe(key);
  expect(fixture.bootstrap.replayActivation.mock.calls[0]?.[0].password).toBe('original-replay');
  expect(key).toEqual(new Uint8Array(32));
  expect(replacement).toEqual(new Uint8Array(32).fill(53));
  await app.close();
});

it('wipes transferred activation buffers on refusal, cancellation before dispatch and workflow failure', async () => {
  const app = application();
  const refused = createInput();
  await expect(app.activate(refused)).rejects.toMatchObject({ code: 'LOCAL_ATTEMPT_REQUIRED' });
  expect(refused.recoveryKey).toEqual(new Uint8Array(32));
  await openLocal(app);
  const aborted = createInput();
  const activation = expect(app.activate(aborted)).rejects.toMatchObject({
    code: 'INITIAL_DEVICE_ATTEMPT_ABANDONED',
  });
  await app.abandonLocalAttempt();
  await activation;
  expect(aborted.recoveryKey).toEqual(new Uint8Array(32));
  expect(fixture.bootstrap.activate).not.toHaveBeenCalled();

  await openLocal(app);
  const failed = createInput();
  const failure = new Error('synthetic workflow rejection');
  fixture.bootstrap.activate.mockRejectedValueOnce(failure);
  await expect(app.activate(failed)).rejects.toBe(failure);
  expect(failed.recoveryKey).toEqual(new Uint8Array(32));
  await app.close();
});

it('serializes registration and drains the active request on close', async () => {
  const request = barrier<{ status: 202; body: { status: 'accepted' } }>();
  fixture.http.requestWithStatus.mockImplementationOnce(request.wait);
  const app = application();
  const verification = app.requestEmailVerification({ email: 'user@example.com' });
  await request.entered;
  await expect(
    app.completeEmailVerification({
      ...registrationDetails,
      token: 'e1.proof',
      password: 'synthetic-password',
    }),
  ).rejects.toMatchObject({
    code: 'INITIAL_DEVICE_OPERATION_BUSY',
  });
  const complete = vi.fn();
  const closing = app.close().then(complete);
  await expect(app.requestEmailVerification(credentials)).rejects.toMatchObject(closed);
  expect(complete).not.toHaveBeenCalled();
  request.resolve({ status: 202, body: { status: 'accepted' } });
  await expect(verification).resolves.toEqual({ status: 'accepted' });
  await closing;
  expect(fixture.http.requestWithStatus).toHaveBeenCalledOnce();
});

it('does not dispatch queued registration, session or initialization after close', async () => {
  const app = application();
  const input = createInput();
  const registration = app.requestEmailVerification({ email: credentials.email });
  const initialization = app.initializeLocal(input);
  await app.close();
  await expect(registration).rejects.toMatchObject(closed);
  await expect(initialization).rejects.toMatchObject({ code: 'INITIAL_DEVICE_OPERATION_BUSY' });
  expect(input.recoveryKey).toEqual(new Uint8Array(32));
  expect(fixture.http.requestWithStatus).not.toHaveBeenCalled();
  expect(fixture.validateCurrent).not.toHaveBeenCalled();

  const independentApp = application();
  const login = independentApp.login(credentials);
  await independentApp.close();
  await expect(login).rejects.toMatchObject(closed);
  expect(fixture.login).not.toHaveBeenCalled();
});

it('drains a warm discovery before closing its store', async () => {
  const app = await openLocal();
  const journal = barrier<null>();
  fixture.local!.bootstrap.bootstrapOperationMetadata.read.mockImplementationOnce(journal.wait);
  const discovery = app.discoverLocalContext();
  await journal.entered;
  await expect(app.validateOriginalSession()).rejects.toMatchObject(busy);
  const closing = app.close();
  expect(fixture.local!.close).not.toHaveBeenCalled();
  journal.resolve(null);
  await expect(discovery).resolves.toMatchObject({ status: 'ready-without-operation' });
  await closing;
  expect(fixture.local!.close).toHaveBeenCalledOnce();
  expect(fixture.inspect).not.toHaveBeenCalled();
});
