import * as Crypto from 'expo-crypto';
import type { SessionDto } from '@bunny-talks/contracts';
import type { createExpoSessionWorkflow } from '../../auth/sessions/expo-session-workflow';
import type { SessionValidationStep, VerifiedLogin } from '../../auth/sessions/session-workflow';
import { SessionValidationProgress } from '../../auth/sessions/session-workflow';
import type {
  InitialBootstrapContext,
  OperationJournalDiscovery,
} from './bootstrap-operation-record';
import { classifyOperationJournal } from './bootstrap-operation-record';
import type { BootstrapStoreContext } from './bootstrap-store-context';
import type {
  RecoveryBackupConfirmation,
  RecoveryBackupConfirmationCapability,
} from './initial-device-bootstrap';
import type { createInitialDeviceBootstrapWorkflow } from './initial-device-bootstrap-workflow';
import type {
  LocalBootstrapAttempt,
  LocalBootstrapHandle,
  LocalBootstrapRequest,
  OpenLocalBootstrap,
} from './local-bootstrap-capabilities';
import { InitialDeviceStoreCloseError, LocalStoreCloseError } from './local-store-close-error';

type ExpoSessionWorkflow = ReturnType<typeof createExpoSessionWorkflow>;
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
  | { readonly step: 'session-validation'; readonly sessionStep: SessionValidationStep }
  | { readonly step: 'dependencies' | 'local-crypto' };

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

export type LocalInitializationInput = {
  readonly context: BootstrapStoreContext;
  readonly signal?: AbortSignal;
} & (
  | {
      readonly mode: 'create';
      readonly verifiedLogin: VerifiedLogin;
      readonly recoveryKey: Uint8Array;
      readonly password?: never;
    }
  | {
      readonly mode: 'resume-password';
      readonly password: string;
      readonly recoveryKey?: never;
    }
  | {
      readonly mode: 'resume-recovery';
      readonly recoveryKey: Uint8Array;
      readonly password?: never;
    }
);

type AttemptOwner = {
  readonly controller: AbortController;
  local: LocalBootstrapHandle | undefined;
  sessionId: string | undefined;
  cleanup: Promise<void> | undefined;
  discardVerifiedPassword?: () => void;
};

function codedError(code: string) {
  return Object.assign(new Error(code), { code });
}

/** App-scoped composition. Bearers, SDK clients and journal mutation capabilities stay private. */
export function createInitialDeviceApplication(config: {
  readonly http: Pick<ExpoSessionWorkflow['http'], 'requestWithStatus'>;
  readonly sessions: Pick<
    ExpoSessionWorkflow['sessions'],
    'withValidatedSession' | 'withVerifiedLogin' | 'validateCurrent' | 'waitForSessionOperation'
  >;
  readonly persistence: Pick<ExpoSessionWorkflow['persistence'], 'read'>;
  readonly recoveryBackupConfirmation?: CancellableRecoveryConfirmation;
}) {
  const { http, sessions, persistence } = config;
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

  const loadBootstrapRuntime = () => import('./expo-bootstrap-runtime');

  const loadBootstrapWorkflow = async () => {
    bootstrapWorkflow ??= Promise.all([
      loadBootstrapRuntime(),
      import('./initial-device-bootstrap-workflow'),
    ]).then(([runtime, { createInitialDeviceBootstrapWorkflow }]) =>
      createInitialDeviceBootstrapWorkflow({
        http: { requestWithStatus: (input) => http.requestWithStatus(input) },
        randomUuid: () => Crypto.randomUUID(),
        session: { withValidatedSession: sessions.withValidatedSession },
        recoveryBackupConfirmation: {
          confirmRecoveryBackup: (input) =>
            owner?.local
              ? recoveryConfirmation(owner.controller.signal).confirmRecoveryBackup(input)
              : Promise.resolve(null),
        },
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
    localInitializer ??= loadBootstrapRuntime()
      .then((runtime) => runtime.createLocalBootstrapInitializer())
      .catch((error: unknown) => {
        localInitializer = undefined;
        throw error;
      });
    return localInitializer;
  };

  const readReservationForSession = async (
    session: { readonly accountId: string; readonly deviceId: string },
    assertCurrent?: () => void,
  ) => {
    const adapter = await import('./expo-local-store').catch(() => undefined);
    requireOpen();
    assertCurrent?.();
    return (
      adapter?.discoverLocalStoreReservation(session.accountId, session.deviceId) ?? {
        status: 'unavailable' as const,
      }
    );
  };

  const discoverForSession = async (
    session: {
      readonly accountId: string;
      readonly deviceId: string;
      readonly sessionId: string;
    },
    requireIdentity = false,
    assertCurrent?: () => void,
  ): Promise<LocalBootstrapDiscovery> => {
    const reservation = await readReservationForSession(session, assertCurrent);
    if (reservation.status !== 'reserved') return reservation;
    requireOpen();
    const runtime = await loadBootstrapRuntime().catch(() => undefined);
    requireOpen();
    assertCurrent?.();
    if (!runtime) return { status: 'unavailable' };
    try {
      const inspection = await runtime.inspectExistingBootstrap(
        reservation.context,
        requireIdentity,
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
      bootstrap: BootstrapWorkflow,
      owned: {
        readonly context: InitialBootstrapContext;
        readonly local: LocalBootstrapAttempt;
        readonly signal: AbortSignal;
      },
    ) => Promise<T>,
    callerSignal?: AbortSignal,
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
    return runOperation(async () => {
      requireNotAborted(attempt);
      const bootstrap = await loadBootstrapWorkflow();
      const ownerSignal = attempt.controller.signal;
      if (!callerSignal) return work(bootstrap, { ...owned, signal: ownerSignal });

      const controller = new AbortController();
      const cancel = () => controller.abort();
      if (callerSignal.aborted || ownerSignal.aborted) cancel();
      else {
        callerSignal.addEventListener('abort', cancel, { once: true });
        ownerSignal.addEventListener('abort', cancel, { once: true });
      }
      try {
        return await work(bootstrap, { ...owned, signal: controller.signal });
      } finally {
        callerSignal.removeEventListener('abort', cancel);
        ownerSignal.removeEventListener('abort', cancel);
      }
    });
  };

  function recoveryConfirmation(signal: AbortSignal): RecoveryBackupConfirmationCapability {
    return {
      async confirmRecoveryBackup(input) {
        if (signal.aborted) return null;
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
              return config.recoveryBackupConfirmation?.confirmRecoveryBackup({ ...input, signal });
            })
            .then(
              (value) => finish(value ?? null),
              () => finish(null),
            );
        });
      },
    };
  }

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
    attempt.discardVerifiedPassword?.();
    return attempt.cleanup;
  };

  async function coldOperation(context: BootstrapStoreContext) {
    const sessionId = await sessions.withValidatedSession(async ({ session }) => {
      if (session.accountId !== context.account || session.deviceId !== context.device)
        throw codedError('ORIGINAL_SESSION_REQUIRED');
      return session.sessionId;
    });
    const [runtime, workflow] = await Promise.all([
      loadBootstrapRuntime(),
      loadBootstrapWorkflow(),
    ]);
    requireOpen();
    return {
      workflow,
      context: { ...context, sessionId },
      local: runtime.openExistingBootstrapMetadata(context),
    };
  }

  /** Takes ownership of recoveryKey at invocation, including when the activation is refused. */
  async function activate(
    input: {
      readonly password: string;
      readonly recoveryKey: Uint8Array;
      readonly confirmedContext?: BootstrapStoreContext;
      readonly signal?: AbortSignal;
    },
    verifiedAttempt?: AttemptOwner,
  ) {
    const recoveryKey = input?.recoveryKey;
    let transferredKey: Uint8Array | undefined = recoveryKey;
    try {
      if (owner?.discardVerifiedPassword && owner !== verifiedAttempt)
        throw codedError('ORIGINAL_SESSION_REQUIRED');
      const { password, signal } = input;
      const confirmedContext = input.confirmedContext && { ...input.confirmedContext };
      return await withAttempt((bootstrap, owned) => {
        const operation = bootstrap.activate({
          ...owned,
          password,
          recoveryKey,
          ...(confirmedContext && {
            confirmation: {
              async confirmRecoveryBackup(binding) {
                if (
                  owned.signal.aborted ||
                  confirmedContext.device !== owned.context.device ||
                  confirmedContext.account !== binding.account ||
                  confirmedContext.vaultId !== binding.vaultId
                )
                  return null;
                return { ...binding, kind: 'user-confirmed-independent-recovery-backup' };
              },
            },
          }),
          ...(!confirmedContext && signal && { confirmation: recoveryConfirmation(owned.signal) }),
        });
        // The workflow takes its working copy synchronously before its first await.
        if (recoveryKey instanceof Uint8Array) recoveryKey.fill(0);
        transferredKey = undefined;
        return operation;
      }, signal);
    } finally {
      if (transferredKey instanceof Uint8Array) transferredKey.fill(0);
    }
  }

  return {
    async runWithoutLocalAttempt<T>(work: () => Promise<T>) {
      if (owner) throw codedError('INITIAL_DEVICE_OPERATION_BUSY');
      return runOperation(work);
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
            SessionValidationProgress.record(progress, 'session-dto');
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

    inspectCurrentDevice(requireIdentity = false, assertCurrent?: () => void) {
      return runOperation(async () => {
        assertCurrent?.();
        const previous = sessions.waitForSessionOperation();
        if (previous) await previous;
        requireOpen();
        assertCurrent?.();
        return sessions.withValidatedSession(async ({ session }) => {
          if (requireIdentity && session.deviceState !== 'authorized')
            throw codedError('ORIGINAL_SESSION_REQUIRED');
          return {
            accountId: session.accountId,
            deviceId: session.deviceId,
            sessionId: session.sessionId,
            local: await discoverForSession(session, requireIdentity, assertCurrent),
          };
        }, assertCurrent);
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
      input: LocalInitializationInput,
      observe?: InitialDeviceProgressObserver,
    ) {
      let key = input?.recoveryKey;
      let step: 'dependencies' | 'local-crypto' | undefined;
      try {
        requireIdle();
        const source = input?.context;
        const mode = input?.mode;
        if (
          !source ||
          (mode !== 'create' && mode !== 'resume-password' && mode !== 'resume-recovery') ||
          (mode === 'resume-password'
            ? typeof input.password !== 'string'
            : input.password !== undefined) ||
          (mode !== 'resume-password' && (!(key instanceof Uint8Array) || key.byteLength !== 32))
        )
          throw codedError('INVALID_LOCAL_INITIALIZATION_INPUT');
        const context = { account: source.account, device: source.device, vaultId: source.vaultId };
        const { signal, password } = input;
        const proof = input.mode === 'create' ? input.verifiedLogin : undefined;

        if (owner) throw codedError('INITIAL_DEVICE_OPERATION_BUSY');
        const attempt: AttemptOwner = {
          controller: new AbortController(),
          local: undefined,
          sessionId: undefined,
          cleanup: undefined,
        };
        const requireCurrent = () => {
          requireNotAborted(attempt);
          if (signal?.aborted) throw codedError('INITIAL_DEVICE_ATTEMPT_ABANDONED');
        };
        const operation = runOperation(async () => {
          try {
            requireCurrent();
            const initializeFor = async (
              session: Readonly<SessionDto>,
              checkedPassword?: string,
            ) => {
              requireCurrent();
              if (session.accountId !== context.account || session.deviceId !== context.device) {
                throw codedError('ORIGINAL_SESSION_REQUIRED');
              }
              if (observe) step = 'dependencies';
              const initialize = await loadLocalInitializer();
              requireCurrent();
              if (observe) step = 'local-crypto';
              const request: LocalBootstrapRequest =
                checkedPassword !== undefined
                  ? {
                      mode: 'create',
                      password: checkedPassword,
                      recoveryKey: key!,
                      credentialDescriptor: JSON.stringify(session.credentialDescriptor),
                      assertCurrent: () => {
                        requireCurrent();
                        if (Date.parse(session.expiresAt) <= Date.now())
                          throw codedError('ORIGINAL_SESSION_REQUIRED');
                      },
                    }
                  : {
                      mode: 'resume',
                      access:
                        password !== undefined
                          ? { type: 'password', password }
                          : { type: 'recovery', recoveryKey: key! },
                    };
              const opening = initialize(context, request);
              key?.fill(0);
              key = undefined;
              attempt.local = await opening;
              requireCurrent();
              attempt.sessionId = session.sessionId;
              return checkedPassword;
            };
            let verifiedPassword =
              mode === 'create'
                ? await sessions.withVerifiedLogin(proof!, initializeFor)
                : await sessions.withValidatedSession(({ session }) => initializeFor(session));
            if (mode === 'create')
              attempt.discardVerifiedPassword = () => {
                verifiedPassword = undefined;
              };
            return {
              status: 'local-attempt-open' as const,
              ...(verifiedPassword !== undefined && {
                async activate(recoveryKey: Uint8Array, confirmedContext?: BootstrapStoreContext) {
                  const value = verifiedPassword;
                  verifiedPassword = undefined;
                  if (value === undefined || owner !== attempt || signal?.aborted) {
                    recoveryKey.fill(0);
                    throw codedError('ORIGINAL_SESSION_REQUIRED');
                  }
                  return activate(
                    {
                      password: value,
                      recoveryKey,
                      ...(confirmedContext && { confirmedContext }),
                      ...(signal && { signal }),
                    },
                    attempt,
                  );
                },
              }),
            };
          } catch (error) {
            if (!attempt.cleanup && !(error instanceof LocalStoreCloseError)) {
              await attempt.local?.close();
              owner = undefined;
            }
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
        if (observe && step !== undefined) reportProgress(observe, { step });
      }
    },

    activate: (input: Parameters<typeof activate>[0]) => activate(input),

    async recoverReceipt(context?: BootstrapStoreContext) {
      if (owner?.local) return withAttempt((bootstrap, owned) => bootstrap.recoverReceipt(owned));
      return runOperation(async () => {
        if (!context) {
          const validated = await sessions.validateCurrent();
          if (validated.status !== 'active') throw codedError('ORIGINAL_SESSION_REQUIRED');
          const reservation = await readReservationForSession(validated.session);
          if (reservation.status !== 'reserved') throw codedError('LOCAL_CONTEXT_REQUIRED');
          context = reservation.context;
        }
        const owned = await coldOperation(context);
        return owned.workflow.recoverReceipt(owned);
      });
    },

    async replayActivation(input: {
      readonly password: string;
      readonly context?: BootstrapStoreContext;
      readonly signal?: AbortSignal;
    }) {
      const { password, context, signal } = input;
      if (!context || owner?.local)
        return withAttempt(
          (bootstrap, owned) => bootstrap.replayActivation({ ...owned, password }),
          signal,
        );
      return runOperation(async () => {
        if (signal?.aborted) return { status: 'not-sent' as const };
        const owned = await coldOperation(context);
        if (signal?.aborted) return { status: 'not-sent' as const };
        return owned.workflow.replayActivation({
          ...owned,
          password,
          ...(signal && { signal }),
          async openLocal() {
            if (signal?.aborted) throw codedError('INITIAL_DEVICE_ATTEMPT_ABANDONED');
            const initialize = await loadLocalInitializer();
            if (signal?.aborted) throw codedError('INITIAL_DEVICE_ATTEMPT_ABANDONED');
            return initialize(context, { mode: 'replay' });
          },
        });
      });
    },

    abandonLocalAttempt,

    discardVerifiedPassword() {
      owner?.discardVerifiedPassword?.();
    },

    close() {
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
