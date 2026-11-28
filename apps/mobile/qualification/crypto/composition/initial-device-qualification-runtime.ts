import type { CancellableRecoveryConfirmation } from '../../../src/composition/initial-device-application';

type ConfirmationRequest = Parameters<CancellableRecoveryConfirmation['confirmRecoveryBackup']>[0];
type ConfirmationResult = Awaited<
  ReturnType<CancellableRecoveryConfirmation['confirmRecoveryBackup']>
>;
type ConfirmationPresenter = (input: ConfirmationRequest) => Promise<ConfirmationResult>;

/** Runtime state owned by the Android qualification host, shared across screen mounts. */
export function createInitialDeviceQualificationRuntime(close: () => Promise<void>) {
  let action: string | undefined;
  let abandoning = false;
  let closeUncertain = false;
  let presenter: ConfirmationPresenter | undefined;
  let activePresenterLease = 0;
  let presenterLease = 0;
  let stopPromise: Promise<void> | undefined;
  let stopping = false;

  return {
    get operationInProgress() {
      return action !== undefined || abandoning || stopping;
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
      return true;
    },
    finishAction(name: string) {
      if (action === name) action = undefined;
    },
    beginAbandon() {
      if (abandoning || closeUncertain || stopPromise) return false;
      abandoning = true;
      return true;
    },
    finishAbandon() {
      abandoning = false;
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
        stopPromise = Promise.resolve()
          .then(close)
          .finally(() => {
            stopping = false;
          });
      }
      return stopPromise;
    },
  };
}
