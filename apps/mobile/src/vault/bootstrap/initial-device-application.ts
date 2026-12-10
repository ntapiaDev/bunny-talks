import * as Crypto from 'expo-crypto';
import { createPasswordCheck } from '../../auth/password-check.js';
import { createExpoSessionPersistence } from '../../auth/sessions/expo-session-storage.js';
import type { SessionValidationStep } from '../../auth/sessions/session-workflow.js';
import {
  createSessionWorkflow,
  SessionValidationProgress,
} from '../../auth/sessions/session-workflow.js';
import {
  createMobileApplicationHttpClient,
  mobilePasswordRange,
} from '../../shared/http/http-composition.js';
import type {
  InitialBootstrapContext,
  OperationJournalDiscovery,
} from './bootstrap-operation-record.js';
import { classifyOperationJournal } from './bootstrap-operation-record.js';
import type { BootstrapStoreContext } from './bootstrap-store-context.js';
import type {
  RecoveryBackupConfirmation,
  RecoveryBackupConfirmationCapability,
} from './initial-device-bootstrap.js';
import type { createInitialDeviceBootstrapWorkflow } from './initial-device-bootstrap-workflow.js';
import type {
  LocalBootstrapAttempt,
  LocalBootstrapHandle,
  LocalBootstrapRequest,
  OpenLocalBootstrap,
} from './local-bootstrap-capabilities.js';
import { InitialDeviceStoreCloseError, LocalStoreCloseError } from './local-store-close-error.js';

type ApplicationHttp = ReturnType<typeof createMobileApplicationHttpClient>;
type BootstrapWorkflow = ReturnType<typeof createInitialDeviceBootstrapWorkflow>;

export type CancellableRecoveryConfirmation = {
  confirmRecoveryBackup(input: {
    readonly account: string;
    readonly vaultId: string;
    readonly publicationDigest: string;
    readonly signal: AbortSignal;
  }): Promise<RecoveryBackupConfirmation | null>;
};

export type LocalBootstrapDiscovery =
  | OperationJournalDiscovery
  | { readonly status: 'none' }
  | { readonly status: 'reserved-pending'; readonly context: BootstrapStoreContext }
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
  local: LocalBootstrapHandle | undefined;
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
  const passwordCheck = createPasswordCheck((prefix, signal) =>
    mobilePasswordRange(prefix, signal),
  );
  const persistence = createExpoSessionPersistence(config.origin);
  const sessions = createSessionWorkflow((request) => http.request(request), persistence, {
    random: (bytes) => {
      Crypto.getRandomValues(bytes);
    },
    uuid: () => Crypto.randomUUID(),
    passwordApproved: passwordCheck.approved,
    async deriveCredential(password, descriptor) {
      const { deriveMobileCredential } = await import('../../auth/expo-credential.js');
      return deriveMobileCredential(password, descriptor);
    },
  });
  let owner: AttemptOwner | undefined;
  let localInitializer: Promise<OpenLocalBootstrap> | undefined;
  let bootstrapWorkflow: Promise<BootstrapWorkflow> | undefined;
  let activeOperation: Promise<unknown> | undefined;
  let closePromise: Promise<void> | undefined;
  let closeFailure: Error | undefined;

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
    await import('../../shared/crypto/random-provider.js');
    return import('./expo-local-store.js');
  };

  const loadBootstrapRuntime = async () => {
    await import('../../shared/crypto/random-provider.js');
    return import('./expo-bootstrap-runtime.js');
  };

  const loadBootstrapWorkflow = async () => {
    bootstrapWorkflow ??= Promise.all([
      loadBootstrapRuntime(),
      import('./initial-device-bootstrap-workflow.js'),
    ]).then(([runtime, { createInitialDeviceBootstrapWorkflow }]) =>
      createInitialDeviceBootstrapWorkflow({
        http: { requestWithStatus: (input) => http.requestWithStatus(input) },
        randomUuid: () => Crypto.randomUUID(),
        session: sessions.bootstrapSession,
        recoveryBackupConfirmation,
        recognizesLocalCapability: runtime.isOwnedBootstrapCapability,
      }),
    );
    try {
      return await bootstrapWorkflow;
    } catch (error) {
      bootstrapWorkflow = undefined;
      throw error;
    }
  };

  const loadLocalInitializer = () => {
    localInitializer ??= Promise.all([loadBootstrapRuntime(), loadBootstrapWorkflow()])
      .then(([runtime]) => runtime.createLocalBootstrapInitializer())
      .catch((error: unknown) => {
        localInitializer = undefined;
        throw error;
      });
    return localInitializer;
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

  const discoverForSession = async (session: {
    readonly accountId: string;
    readonly deviceId: string;
    readonly sessionId: string;
  }): Promise<LocalBootstrapDiscovery> => {
    const reservation = await readReservationForSession(session, requireOpen);
    if (reservation.status !== 'reserved') return reservation;
    requireOpen();
    const runtime = await loadBootstrapRuntime().catch(() => undefined);
    requireOpen();
    if (!runtime) return { status: 'unavailable' };
    try {
      const inspection = await runtime.inspectExistingBootstrap(reservation.context);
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
      bootstrap: BootstrapWorkflow,
      owned: {
        readonly context: InitialBootstrapContext;
        readonly local: LocalBootstrapAttempt;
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

  return {
    checkNewPassword(password: string) {
      requireOpen();
      return passwordCheck.check(password);
    },
    confirmNewPassword(password: string) {
      requireOpen();
      return passwordCheck.confirm(password);
    },
    cancelPasswordCheck: passwordCheck.cancel,
    async requestEmailVerification(input: unknown) {
      if (owner) throw codedError('INITIAL_DEVICE_OPERATION_BUSY');
      return runOperation(() => sessions.requestRegistration(input));
    },

    async completeEmailVerification(input: unknown, retry?: { readonly confirmed: true }) {
      if (owner) throw codedError('INITIAL_DEVICE_OPERATION_BUSY');
      const result = await runOperation(() => sessions.completeRegistration(input, retry));
      passwordCheck.cancel();
      return result;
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

    retryPendingSession() {
      return runOperation(() => sessions.retryPendingSession());
    },

    logout(confirmation: { readonly confirmed: true; readonly defer: boolean }) {
      requireIdle();
      if (owner) throw codedError('INITIAL_DEVICE_OPERATION_BUSY');
      return runOperation(() =>
        sessions.logout({
          confirmed: confirmation.confirmed,
          defer: confirmation.defer,
        }),
      );
    },

    retryLogout() {
      return runOperation(() => sessions.retryLogout());
    },

    forgetPendingLogout(confirmation: { readonly confirmed: true }) {
      return runOperation(() => sessions.forgetPendingLogout(confirmation));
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
        if (!('session' in persisted)) {
          return { status: 'partial' };
        }
        requireOpen();
        return discoverForSession(persisted.session);
      });
    },

    /** Takes ownership of recoveryKey at invocation. The caller must stop using its bytes and aliases. */
    async initializeLocal(
      input: {
        readonly context: BootstrapStoreContext;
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
            const initialize = await loadLocalInitializer();
            requireCurrent();
            if (observe) step = 'local-crypto';
            const request: LocalBootstrapRequest =
              mode === 'create'
                ? await sessions.bootstrapSession.withValidatedSession(async ({ session }) => {
                    if (session.sessionId !== sessionId)
                      throw codedError('ORIGINAL_SESSION_REQUIRED');
                    return {
                      mode: 'create',
                      password,
                      recoveryKey: key!,
                      credentialDescriptor: JSON.stringify(session.credentialDescriptor),
                    };
                  })
                : {
                    mode: 'resume',
                    access:
                      mode === 'resume-password'
                        ? { type: 'password', password }
                        : { type: 'recovery', recoveryKey: key! },
                  };
            requireCurrent();
            const opening = initialize(context, request);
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
        const [runtime, bootstrap] = await Promise.all([
          loadBootstrapRuntime(),
          loadBootstrapWorkflow(),
        ]);
        requireOpen();
        const local = runtime.openExistingBootstrapMetadata(reservation.context);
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
      passwordCheck.cancel();
      closePromise ??= Promise.resolve().then(async () => {
        const results = await Promise.allSettled([abandonLocalAttempt(), activeOperation]);
        // Operation outcomes remain available through their own promises. Only cleanup can fail close.
        const cleanup = results[0];
        if (cleanup.status === 'rejected') throw cleanup.reason;
        if (closeFailure) throw closeFailure;
      });
      return closePromise;
    },
  };
}
