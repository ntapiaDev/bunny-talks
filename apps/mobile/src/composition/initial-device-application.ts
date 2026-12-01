import * as Crypto from 'expo-crypto';
import { registrationCompleteSchema, registrationRequestSchema } from '@bunny-talks/validation';
import type {
  initializeLocalCrypto,
  LocalInitializationContext,
} from '../infrastructure/crypto/local-crypto-initialization.js';
import {
  InitialDeviceStoreCloseError,
  LocalStoreCloseError,
} from '../infrastructure/crypto/local-store-close-error.js';
import { createExpoSessionPersistence } from '../infrastructure/session/expo-session-storage.js';
import type { InitialBootstrapContext } from './bootstrap-operation-record.js';
import { parseBootstrapOperationRecord } from './bootstrap-operation-record.js';
import { createMobileApplicationHttpClient } from './http-composition.js';
import type {
  RecoveryBackupConfirmation,
  RecoveryBackupConfirmationCapability,
} from './initial-device-bootstrap.js';
import type { createInitialDeviceBootstrapWorkflow } from './initial-device-bootstrap-workflow.js';
import type { SessionValidationStep } from './session-composition.js';
import {
  createSessionService,
  createSessionWorkflow,
  SessionValidationProgress,
} from './session-composition.js';

type ApplicationHttp = ReturnType<typeof createMobileApplicationHttpClient>;
type LocalAttempt = Awaited<ReturnType<typeof initializeLocalCrypto>>;
type LocalDependencies = Parameters<typeof initializeLocalCrypto>[2] & {
  readonly initialize: typeof initializeLocalCrypto;
  readonly bootstrap: ReturnType<typeof createInitialDeviceBootstrapWorkflow>;
};

export type CancellableRecoveryConfirmation = {
  confirmRecoveryBackup(input: {
    readonly account: string;
    readonly vaultId: string;
    readonly publicationDigest: string;
    readonly signal: AbortSignal;
  }): Promise<RecoveryBackupConfirmation | null>;
};

export type LocalBootstrapDiscovery =
  | { readonly status: 'none' }
  | { readonly status: 'reserved-pending'; readonly context: LocalInitializationContext }
  | { readonly status: 'ready-without-operation'; readonly context: LocalInitializationContext }
  | {
      readonly status: 'operation-prepared-or-uncertain';
      readonly context: LocalInitializationContext;
    }
  | { readonly status: 'terminal-historical'; readonly context: LocalInitializationContext }
  | { readonly status: 'partial' }
  | { readonly status: 'divergent' }
  | { readonly status: 'unavailable' };

export type InitialDeviceProgress =
  | {
      readonly step: 'session-validation' | 'session-revalidation';
      readonly sessionStep: SessionValidationStep | undefined;
    }
  | { readonly step: 'reservation' | 'dependencies' | 'local-crypto' };

export type InitialDeviceProgressObserver = (
  progress: InitialDeviceProgress,
) => void | Promise<void>;

function reportProgress(observe: InitialDeviceProgressObserver, progress: InitialDeviceProgress) {
  try {
    // The operation has settled. Observer failure cannot change its outcome.
    void Promise.resolve(observe(progress)).catch(() => undefined);
  } catch {
    // Synchronous observer failures are also isolated.
  }
}

type AttemptOwner = {
  readonly controller: AbortController;
  local: LocalAttempt | undefined;
  sessionId: string | undefined;
  cleanup: Promise<void> | undefined;
};

function codedError(code: string) {
  return Object.assign(new Error(code), { code });
}

/** App-scoped composition. Bearers, SDK clients and journal mutation capabilities stay private. */
export function createInitialDeviceApplication(config: {
  readonly origin: string;
  readonly timeoutMs: number;
  readonly maxResponseBytes: number;
  /** Must be backed by an explicit, cancellable user confirmation in the host flow. */
  readonly recoveryBackupConfirmation: CancellableRecoveryConfirmation;
}) {
  const http: ApplicationHttp = createMobileApplicationHttpClient(config);
  const persistence = createExpoSessionPersistence();
  const sessions = createSessionWorkflow(
    createSessionService((request) => http.request(request)),
    persistence,
  );
  let owner: AttemptOwner | undefined;
  let localDependencies: Promise<LocalDependencies> | undefined;
  let bootstrapWorkflow:
    Promise<ReturnType<typeof createInitialDeviceBootstrapWorkflow>> | undefined;
  let activeOperation: Promise<unknown> | undefined;
  let closePromise: Promise<void> | undefined;
  let closeFailure: Error | undefined;
  const registrations = new Set<Promise<unknown>>();

  const requireOpen = () => {
    if (closePromise) throw codedError('INITIAL_DEVICE_APPLICATION_CLOSED');
  };

  const requireIdle = () => {
    requireOpen();
    if (closeFailure) throw closeFailure;
    if (activeOperation || owner?.cleanup) throw codedError('INITIAL_DEVICE_OPERATION_BUSY');
  };

  const requireNotAborted = (attempt: AttemptOwner) => {
    if (attempt.controller.signal.aborted) {
      throw codedError('INITIAL_DEVICE_ATTEMPT_ABANDONED');
    }
  };

  const recordCloseFailure = () => (closeFailure ??= new InitialDeviceStoreCloseError());

  // Session transitions, discovery and local operations share one slot.
  const runOperation = <T>(work: () => Promise<T>): Promise<T> => {
    requireIdle();
    const operation = Promise.resolve()
      .then(() => {
        requireOpen();
        return work();
      })
      .catch((error: unknown) => {
        if (error instanceof LocalStoreCloseError) throw recordCloseFailure();
        throw error;
      })
      .finally(() => {
        activeOperation = undefined;
      });
    activeOperation = operation;
    return operation;
  };

  // Expo needs its CSPRNG installed before importing any path that loads the SDK.
  const loadReservationAdapter = async () => {
    await import('../infrastructure/crypto/random-provider.js');
    return import('../infrastructure/crypto/expo-local-store.js');
  };

  const loadBootstrapWorkflow = async () => {
    bootstrapWorkflow ??= import('../infrastructure/crypto/random-provider.js')
      .then(() => import('./initial-device-bootstrap-workflow.js'))
      .then(({ createInitialDeviceBootstrapWorkflow }) =>
        createInitialDeviceBootstrapWorkflow({
          http: { requestWithStatus: (input) => http.requestWithStatus(input) },
          randomUuid: () => Crypto.randomUUID(),
          session: sessions.bootstrapSession,
          recoveryBackupConfirmation,
        }),
      );
    try {
      return await bootstrapWorkflow;
    } catch (error) {
      bootstrapWorkflow = undefined;
      throw error;
    }
  };

  const loadLocalDependencies = () => {
    localDependencies ??= import('../infrastructure/crypto/random-provider.js')
      .then(async (randomProvider) => {
        const [initialization, store, coordinatorModule, providerModule, bootstrap] =
          await Promise.all([
            import('../infrastructure/crypto/local-crypto-initialization.js'),
            import('../infrastructure/crypto/expo-local-store.js'),
            import('../infrastructure/crypto/argon2-coordinator.js'),
            import('../infrastructure/crypto/vault-native-provider.js'),
            loadBootstrapWorkflow(),
          ]);
        return {
          openFreshStore: store.openFreshStore,
          openExistingStore: store.openExistingStore,
          random: randomProvider.expoCryptographicRandomSource,
          argon2: providerModule.createVaultNativeProvider(
            coordinatorModule.createArgon2Coordinator(),
          ),
          initialize: initialization.initializeLocalCrypto,
          bootstrap,
        } satisfies LocalDependencies;
      })
      .catch((error: unknown) => {
        localDependencies = undefined;
        throw error;
      });
    return localDependencies;
  };

  const readReservationForSession = async (
    session: { readonly accountId: string; readonly deviceId: string },
    requireCurrent: () => void,
  ) => {
    const adapter = await loadReservationAdapter().catch(() => undefined);
    requireCurrent();
    if (!adapter) return { status: 'unavailable' as const };
    try {
      return await adapter.discoverLocalStoreReservation(session.accountId, session.deviceId);
    } catch (error) {
      if (error instanceof LocalStoreCloseError) throw error;
      return (error as { code?: unknown })?.code === 'CONTEXT'
        ? { status: 'divergent' as const }
        : { status: 'unavailable' as const };
    }
  };

  const classifyOperationJournal = (
    context: LocalInitializationContext,
    sessionId: string,
    raw: string | null,
  ): LocalBootstrapDiscovery => {
    if (raw === null) return { status: 'ready-without-operation', context };
    let operationSessionId: string | undefined;
    try {
      const value = JSON.parse(raw) as { sessionId?: unknown };
      if (typeof value?.sessionId === 'string') operationSessionId = value.sessionId;
    } catch {
      return { status: 'partial' };
    }
    if (!operationSessionId) return { status: 'partial' };
    const record = parseBootstrapOperationRecord(raw, {
      ...context,
      sessionId: operationSessionId,
    });
    if (!record || operationSessionId !== sessionId) return { status: 'divergent' };
    return ['prepared', 'emission-uncertain', 'unknown'].includes(record.status)
      ? { status: 'operation-prepared-or-uncertain', context }
      : { status: 'terminal-historical', context };
  };

  const discoverForSession = async (session: {
    readonly accountId: string;
    readonly deviceId: string;
    readonly sessionId: string;
  }): Promise<LocalBootstrapDiscovery> => {
    const reservation = await readReservationForSession(session, requireOpen);
    if (reservation.status !== 'reserved') return reservation;
    requireOpen();
    const inspectionModules = await Promise.all([
      import('../infrastructure/crypto/local-crypto-initialization.js'),
      import('../infrastructure/crypto/expo-local-store.js'),
    ]).catch(() => undefined);
    requireOpen();
    if (!inspectionModules) return { status: 'unavailable' };
    const [initialization, store] = inspectionModules;
    try {
      const inspection = await initialization.inspectExistingLocalInitialization(
        reservation.context,
        {
          openExistingStore: store.openExistingStore,
        },
      );
      if (inspection.status === 'pending') {
        return { status: 'reserved-pending', context: reservation.context };
      }
      return classifyOperationJournal(
        reservation.context,
        session.sessionId,
        inspection.operationMetadata,
      );
    } catch (error) {
      if (error instanceof LocalStoreCloseError) throw error;
      const code = (error as { code?: unknown })?.code;
      if (code === 'CONTEXT') return { status: 'divergent' };
      return code === 'UNAVAILABLE' ? { status: 'unavailable' } : { status: 'partial' };
    }
  };

  const withAttempt = <T>(
    work: (
      bootstrap: LocalDependencies['bootstrap'],
      owned: {
        readonly context: InitialBootstrapContext;
        readonly local: LocalAttempt['bootstrap'];
      },
    ) => Promise<T>,
  ): Promise<T> => {
    requireIdle();
    const attempt = owner;
    if (!attempt?.local || !attempt.sessionId) {
      throw codedError('LOCAL_ATTEMPT_REQUIRED');
    }
    const owned = {
      context: { ...attempt.local.bootstrap.context, sessionId: attempt.sessionId },
      local: attempt.local.bootstrap,
    };
    return runOperation(() => {
      requireNotAborted(attempt);
      return loadBootstrapWorkflow().then((bootstrap) => work(bootstrap, owned));
    });
  };

  const recoveryBackupConfirmation: RecoveryBackupConfirmationCapability = {
    async confirmRecoveryBackup(input) {
      const attempt = owner;
      if (!attempt?.local || attempt.controller.signal.aborted) return null;
      const signal = attempt.controller.signal;
      return new Promise((resolve) => {
        let settled = false;
        const finish = (confirmation: RecoveryBackupConfirmation | null) => {
          if (settled) return;
          settled = true;
          signal.removeEventListener('abort', cancel);
          resolve(signal.aborted ? null : confirmation);
        };
        const cancel = () => finish(null);
        signal.addEventListener('abort', cancel, { once: true });
        void Promise.resolve()
          .then(() => {
            if (signal.aborted) return null;
            return config.recoveryBackupConfirmation.confirmRecoveryBackup({ ...input, signal });
          })
          .then(finish, () => finish(null));
      });
    },
  };

  const abandonLocalAttempt = (): Promise<void> => {
    const attempt = owner;
    if (!attempt) return closeFailure ? Promise.reject(closeFailure) : Promise.resolve();
    if (attempt.cleanup) return attempt.cleanup;
    const operation = activeOperation;
    attempt.cleanup = Promise.resolve().then(async () => {
      await operation?.catch(() => undefined);
      try {
        await attempt.local?.close();
      } catch {
        // Keep ownership and the rejected cleanup. The underlying close may be non-repeatable.
        throw recordCloseFailure();
      }
      if (closeFailure) throw closeFailure;
      owner = undefined;
    });
    attempt.controller.abort();
    return attempt.cleanup;
  };

  const runRegistration = <T>(work: () => Promise<T>): Promise<T> => {
    requireOpen();
    const operation = Promise.resolve()
      .then(() => {
        requireOpen();
        return work();
      })
      .finally(() => {
        registrations.delete(operation);
      });
    registrations.add(operation);
    return operation;
  };

  return {
    async requestEmailVerification(input: unknown) {
      requireOpen();
      const parsed = registrationRequestSchema.safeParse(input);
      if (!parsed.success) throw codedError('INVALID_REGISTRATION_INPUT');
      return runRegistration(async () => {
        const response = await http.requestWithStatus({
          path: '/v1/auth/registration/request',
          method: 'POST',
          body: parsed.data,
          expectedStatuses: [202],
        });
        if (
          !response.body ||
          typeof response.body !== 'object' ||
          (response.body as { status?: unknown }).status !== 'accepted'
        ) {
          throw codedError('INVALID_REGISTRATION_RESPONSE');
        }
        return { status: 'accepted' as const };
      });
    },

    async completeEmailVerification(input: unknown) {
      requireOpen();
      const parsed = registrationCompleteSchema.safeParse(input);
      if (!parsed.success) throw codedError('INVALID_REGISTRATION_INPUT');
      return runRegistration(async () => {
        const response = await http.requestWithStatus({
          path: '/v1/auth/registration/complete',
          method: 'POST',
          body: parsed.data,
          expectedStatuses: [200],
        });
        const body = response.body as { status?: unknown } | undefined;
        if (!body || body.status !== 'account-created') {
          throw codedError('INVALID_REGISTRATION_RESPONSE');
        }
        return { status: 'account-created' as const };
      });
    },

    async login(input: unknown) {
      requireIdle();
      if (owner) throw codedError('INITIAL_DEVICE_OPERATION_BUSY');
      // Preserve the strict login schema's unknown fields until the session workflow validates.
      const credentials =
        input && typeof input === 'object' && !Array.isArray(input) ? { ...input } : input;
      // Enumerable getters can reenter the façade while the input is copied.
      if (owner) throw codedError('INITIAL_DEVICE_OPERATION_BUSY');
      return runOperation(() => sessions.login(credentials));
    },

    async validateOriginalSession(observe?: InitialDeviceProgressObserver) {
      const attempt = owner;
      const progress = observe ? new SessionValidationProgress() : undefined;
      const operation = runOperation(async () => {
        if (attempt) requireNotAborted(attempt);
        const validated = await sessions.validateCurrent(progress);
        if (attempt?.local && validated.status === 'active') {
          const context = attempt.local.bootstrap.context;
          if (
            validated.session.accountId !== context.account ||
            validated.session.deviceId !== context.device ||
            validated.session.sessionId !== attempt.sessionId
          ) {
            if (progress) SessionValidationProgress.record(progress, 'session-dto');
            throw codedError('ORIGINAL_SESSION_REQUIRED');
          }
        }
        return validated;
      });
      if (!observe || !progress) return operation;
      return operation.finally(() => {
        if (progress.step) {
          reportProgress(observe, { step: 'session-validation', sessionStep: progress.step });
        }
      });
    },

    async discoverLocalContext(): Promise<LocalBootstrapDiscovery> {
      const attempt = owner;
      return runOperation(async () => {
        if (attempt?.local && attempt.sessionId) {
          requireNotAborted(attempt);
          const { context, bootstrapOperationMetadata } = attempt.local.bootstrap;
          try {
            return classifyOperationJournal(
              context,
              attempt.sessionId,
              await bootstrapOperationMetadata.read(),
            );
          } catch (error) {
            return (error as { code?: unknown })?.code === 'STATE'
              ? { status: 'divergent' }
              : { status: 'unavailable' };
          }
        }
        requireOpen();
        let persisted;
        try {
          persisted = await persistence.read();
        } catch {
          return { status: 'unavailable' };
        }
        if (persisted.status === 'none') return { status: 'none' };
        if (persisted.status !== 'active' && persisted.status !== 'needs-validation') {
          return { status: 'partial' };
        }
        requireOpen();
        return discoverForSession(persisted.session);
      });
    },

    /** Takes ownership of recoveryKey at invocation. The caller must stop using its bytes and aliases. */
    async initializeLocal(
      input: {
        readonly context: LocalInitializationContext;
        readonly mode: 'create' | 'resume-password' | 'resume-recovery';
        readonly password: string;
        readonly recoveryKey?: Uint8Array;
      },
      observe?: InitialDeviceProgressObserver,
    ) {
      let key = input?.recoveryKey;
      const progress = observe ? new SessionValidationProgress() : undefined;
      let step:
        'session-revalidation' | 'reservation' | 'dependencies' | 'local-crypto' | undefined;
      try {
        requireIdle();
        const source = input?.context;
        const mode = input?.mode;
        const password = input?.password;
        if (
          !source ||
          (mode !== 'create' && mode !== 'resume-password' && mode !== 'resume-recovery') ||
          typeof password !== 'string' ||
          (mode !== 'resume-password' && (!(key instanceof Uint8Array) || key.byteLength !== 32))
        ) {
          throw codedError('INVALID_LOCAL_INITIALIZATION_INPUT');
        }
        const context = { account: source.account, device: source.device, vaultId: source.vaultId };
        const access: Parameters<typeof initializeLocalCrypto>[1] =
          mode === 'resume-password'
            ? { mode: 'resume', access: { type: 'password', password } }
            : mode === 'resume-recovery'
              ? { mode: 'resume', access: { type: 'recovery', recoveryKey: key! } }
              : { mode: 'create', password, recoveryKey: key! };

        if (owner) throw codedError('INITIAL_DEVICE_OPERATION_BUSY');
        const attempt: AttemptOwner = {
          controller: new AbortController(),
          local: undefined,
          sessionId: undefined,
          cleanup: undefined,
        };
        const requireCurrent = () => requireNotAborted(attempt);
        const operation = runOperation(async () => {
          try {
            requireCurrent();
            if (observe) step = 'session-revalidation';
            const validated = await sessions.validateCurrent(progress);
            requireCurrent();
            if (
              validated.status !== 'active' ||
              validated.session.accountId !== context.account ||
              validated.session.deviceId !== context.device
            ) {
              if (progress && validated.status === 'active') {
                SessionValidationProgress.record(progress, 'session-dto');
              }
              throw codedError('ORIGINAL_SESSION_REQUIRED');
            }
            const sessionId = validated.session.sessionId;
            if (observe) step = 'reservation';
            const reservation = await readReservationForSession(validated.session, requireCurrent);
            requireCurrent();
            if (mode === 'create' && reservation.status !== 'none') {
              throw codedError('LOCAL_CONTEXT_ALREADY_EXISTS');
            }
            if (
              mode !== 'create' &&
              (reservation.status !== 'reserved' || reservation.context.vaultId !== context.vaultId)
            ) {
              throw codedError('LOCAL_CONTEXT_NOT_REOPENABLE');
            }

            if (observe) step = 'dependencies';
            const dependencies = await loadLocalDependencies();
            requireCurrent();
            if (observe) step = 'local-crypto';
            const opening = dependencies.initialize(context, access, dependencies);
            // The initializer takes its working copy synchronously before its first await.
            if (key instanceof Uint8Array) key.fill(0);
            key = undefined;
            attempt.local = await opening;
            requireCurrent();
            attempt.sessionId = sessionId;
            return { status: 'local-attempt-open' as const };
          } catch (error) {
            if (!attempt.cleanup && !(error instanceof LocalStoreCloseError)) owner = undefined;
            throw error;
          }
        });
        owner = attempt;

        try {
          return await operation;
        } catch (error) {
          if (key instanceof Uint8Array) key.fill(0);
          key = undefined;
          // Abandon drains the operation and owns late cleanup. Surface its failure to both callers.
          if (attempt.cleanup) await attempt.cleanup;
          throw error;
        }
      } finally {
        if (key instanceof Uint8Array) key.fill(0);
        if (observe && step !== undefined) {
          if (step === 'session-revalidation') {
            reportProgress(observe, { step, sessionStep: progress?.step });
          } else {
            reportProgress(observe, { step });
          }
        }
      }
    },

    /** Takes ownership of recoveryKey at invocation, including when the activation is refused. */
    async activate(input: { readonly password: string; readonly recoveryKey: Uint8Array }) {
      const recoveryKey = input?.recoveryKey;
      let transferredKey: Uint8Array | undefined = recoveryKey;
      try {
        const password = input?.password;
        return await withAttempt((bootstrap, owned) => {
          const operation = bootstrap.activate({ ...owned, password, recoveryKey });
          // The workflow takes its working copy synchronously before its first await.
          if (recoveryKey instanceof Uint8Array) recoveryKey.fill(0);
          transferredKey = undefined;
          return operation;
        });
      } finally {
        if (transferredKey instanceof Uint8Array) transferredKey.fill(0);
      }
    },

    async recoverReceipt() {
      if (owner?.local) return withAttempt((bootstrap, owned) => bootstrap.recoverReceipt(owned));
      return runOperation(async () => {
        const validated = await sessions.validateCurrent();
        if (validated.status !== 'active') throw codedError('ORIGINAL_SESSION_REQUIRED');
        const reservation = await readReservationForSession(validated.session, requireOpen);
        if (reservation.status !== 'reserved') {
          throw codedError(
            reservation.status === 'divergent'
              ? 'LOCAL_CONTEXT_DIVERGENT'
              : reservation.status === 'unavailable'
                ? 'LOCAL_CONTEXT_UNAVAILABLE'
                : 'LOCAL_CONTEXT_REQUIRED',
          );
        }
        const [initialization, store, bootstrap] = await Promise.all([
          import('../infrastructure/crypto/local-crypto-initialization.js'),
          import('../infrastructure/crypto/expo-local-store.js'),
          loadBootstrapWorkflow(),
        ]);
        requireOpen();
        const local = initialization.createExistingBootstrapMetadataCapability(
          reservation.context,
          { openExistingStore: store.openExistingStore },
        );
        return bootstrap.recoverReceipt({
          context: { ...reservation.context, sessionId: validated.session.sessionId },
          local,
        });
      });
    },

    async replayActivation(input: { readonly password: string }) {
      const password = input?.password;
      return withAttempt((bootstrap, owned) => bootstrap.replayActivation({ ...owned, password }));
    },

    abandonLocalAttempt,

    close() {
      closePromise ??= Promise.resolve().then(async () => {
        const results = await Promise.allSettled([
          abandonLocalAttempt(),
          activeOperation,
          ...registrations,
        ]);
        // Operation outcomes remain available through their own promises. Only cleanup can fail close.
        const cleanup = results[0];
        if (cleanup.status === 'rejected') throw cleanup.reason;
        if (closeFailure) throw closeFailure;
      });
      return closePromise;
    },
  };
}
