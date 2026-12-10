import type { CancellableRecoveryConfirmation } from '../../../src/vault/bootstrap/initial-device-application';

type ConfirmationRequest = Parameters<CancellableRecoveryConfirmation['confirmRecoveryBackup']>[0];
type ConfirmationResult = Awaited<
  ReturnType<CancellableRecoveryConfirmation['confirmRecoveryBackup']>
>;
type ConfirmationPresenter = (input: ConfirmationRequest) => Promise<ConfirmationResult>;
const httpsAction = 'HTTPS diagnostic';

export function recoveryConfirmation(input: ConfirmationRequest): ConfirmationResult {
  if (input.signal.aborted) return null;
  return {
    kind: 'user-confirmed-independent-recovery-backup',
    account: input.account,
    vaultId: input.vaultId,
    publicationDigest: input.publicationDigest,
  };
}

/** Runtime state owned by the qualification host, shared across screen mounts. */
export function createInitialDeviceQualificationRuntime(close: () => Promise<void>) {
  let action: string | undefined;
  let abandoning = false;
  let closeUncertain = false;
  let presenter: ConfirmationPresenter | undefined;
  let activePresenterLease = 0;
  let presenterLease = 0;
  let stopPromise: Promise<void> | undefined;
  let stopping = false;
  let httpsDiagnostic: { controller: AbortController; settled: Promise<void> } | undefined;
  const activityListeners = new Set<() => void>();
  const notifyActivity = () => activityListeners.forEach((listener) => listener());

  const runtime = {
    get operationInProgress() {
      return action !== undefined || abandoning || stopping;
    },
    subscribeToActivity(listener: () => void): () => void {
      activityListeners.add(listener);
      return () => {
        activityListeners.delete(listener);
      };
    },
    get stopped() {
      return stopPromise !== undefined;
    },
    get closeUncertain() {
      return closeUncertain;
    },
    markCloseUncertain() {
      closeUncertain = true;
    },
    get abandoning() {
      return abandoning;
    },
    beginAction(name: string) {
      if (action !== undefined || abandoning || closeUncertain || stopPromise !== undefined)
        return false;
      action = name;
      notifyActivity();
      return true;
    },
    finishAction(name: string) {
      if (action !== name) return;
      action = undefined;
      notifyActivity();
    },
    runHttpsDiagnostic(run: (signal: AbortSignal) => Promise<void>): Promise<void> | undefined {
      if (!runtime.beginAction(httpsAction)) return undefined;
      const controller = new AbortController();
      const settled = Promise.resolve()
        .then(() =>
          controller.signal.aborted || runtime.stopped || runtime.abandoning
            ? undefined
            : run(controller.signal),
        )
        .finally(() => {
          httpsDiagnostic = undefined;
          runtime.finishAction(httpsAction);
        });
      httpsDiagnostic = { controller, settled };
      return settled;
    },
    cancelHttpsDiagnostic(): Promise<void> | undefined {
      const diagnostic = httpsDiagnostic;
      diagnostic?.controller.abort();
      return diagnostic?.settled.catch(() => undefined);
    },
    beginAbandon() {
      if (abandoning || closeUncertain || stopPromise) return false;
      abandoning = true;
      notifyActivity();
      return true;
    },
    finishAbandon() {
      abandoning = false;
      notifyActivity();
    },
    registerConfirmationPresenter(next: ConfirmationPresenter): () => void {
      const lease = ++presenterLease;
      activePresenterLease = lease;
      presenter = next;
      return () => {
        if (activePresenterLease === lease) {
          activePresenterLease = 0;
          presenter = undefined;
        }
      };
    },
    presentRecoveryConfirmation(input: ConfirmationRequest): Promise<ConfirmationResult> {
      if (input.signal.aborted || !presenter) return Promise.resolve(null);
      return presenter(input);
    },
    stop(): Promise<void> {
      if (!stopPromise) {
        stopping = true;
        const diagnostic = httpsDiagnostic;
        stopPromise = Promise.resolve(diagnostic?.settled)
          .catch(() => undefined)
          .then(close)
          .finally(() => {
            stopping = false;
            notifyActivity();
          });
        diagnostic?.controller.abort();
        notifyActivity();
      }
      return stopPromise;
    },
  };
  return runtime;
}
