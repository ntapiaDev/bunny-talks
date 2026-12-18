import type { LoginInput } from '@bunny-talks/validation';
import { ApplicationHttpError, isHttpStatus } from '../shared/http/application-http';
import { SessionPersistenceError } from './sessions/session-persistence';
import type { createSessionWorkflow } from './sessions/session-workflow';
import { SessionWorkflowError } from './sessions/session-workflow';

type Workflow = Pick<
  ReturnType<typeof createSessionWorkflow>,
  'login' | 'validateCurrent' | 'retryPendingSession' | 'retryLogout'
>;

type SessionState =
  | { status: 'active'; deviceState: 'pending' | 'authorized' }
  | { status: 'registrationPending'; stage: 'email-proof' | 'completion' }
  | {
      status:
        | 'unverified'
        | 'disabled'
        | 'signedOut'
        | 'reauthenticate'
        | 'loginPending'
        | 'renewalPending'
        | 'validationRequired'
        | 'logoutPending';
    };

type Operation = 'check' | 'login' | 'retryRenewal' | 'finishLogout';
type Notice =
  | 'credentialsRefused'
  | 'loginMismatch'
  | 'configurationError'
  | 'storageUnavailable'
  | 'recoveryConflict'
  | 'rateLimited'
  | 'unavailable';

type Snapshot = Readonly<{
  session: Readonly<SessionState>;
  operation?: Operation;
  notice?: Notice;
}>;

type Result = Awaited<ReturnType<Workflow['validateCurrent']>>;

function present(result: Result): SessionState {
  switch (result.status) {
    case 'active':
      return { status: 'active', deviceState: result.session.deviceState };
    case 'registration-pending':
      return { status: 'registrationPending', stage: result.stage };
    case 'issuance-pending':
      return { status: result.operation === 'login' ? 'loginPending' : 'renewalPending' };
    case 'needs-validation':
      return { status: 'validationRequired' };
    case 'logout-pending':
      return { status: 'logoutPending' };
    case 'invalid':
      return { status: 'reauthenticate' };
    case 'none':
    case 'signed-out':
      return { status: 'signedOut' };
  }
}

export function acceptsCredentials({ status }: SessionState): boolean {
  return status === 'signedOut' || status === 'reauthenticate' || status === 'loginPending';
}

function failure(error: unknown, previous: Snapshot): Snapshot {
  const unverified = { status: 'unverified' } as const;
  if (error instanceof SessionWorkflowError) {
    switch (error.code) {
      case 'LOGIN_REFUSED':
        return { session: previous.session, notice: 'credentialsRefused' };
      case 'LOGIN_REPLAY_MISMATCH':
        return { session: { status: 'loginPending' }, notice: 'loginMismatch' };
      case 'LOGIN_REPLAY_REFUSED':
        return { session: { status: 'loginPending' }, notice: 'recoveryConflict' };
      case 'SESSION_REPLAY_REQUIRED':
        return { session: { status: 'renewalPending' }, notice: 'recoveryConflict' };
      case 'LOGOUT_CONFIRMATION_REQUIRED':
        return { session: { status: 'logoutPending' } };
      case 'SESSION_SUPERSEDED':
      case 'SESSION_INVALID':
        return { session: { status: 'reauthenticate' } };
      case 'SESSION_VALIDATION_REQUIRED':
        return { session: { status: 'validationRequired' } };
      case 'REGISTRATION_PENDING':
      case 'SESSION_MISMATCH':
      case 'INVALID_RESPONSE':
        return { session: unverified, notice: 'recoveryConflict' };
      case 'SESSION_OWNER_EXISTS':
        return { session: unverified, notice: 'storageUnavailable' };
      case 'INVALID_INPUT':
      case 'OPERATION_BUSY':
      case 'PASSWORD_CHECK_REQUIRED':
      case 'REGISTRATION_EXPIRED':
      case 'REGISTRATION_RECEIPT_MISSING':
        return { session: unverified, notice: 'unavailable' };
    }
  }
  if (error instanceof SessionPersistenceError)
    return { session: unverified, notice: 'storageUnavailable' };
  if (error instanceof ApplicationHttpError && error.kind === 'configuration')
    return { session: unverified, notice: 'configurationError' };
  if (isHttpStatus(error, 401, 409)) return { session: unverified, notice: 'recoveryConflict' };
  return { session: unverified, notice: isHttpStatus(error, 429) ? 'rateLimited' : 'unavailable' };
}

export function reportAuthenticationFailure(): void {
  console.warn('Could not publish the authentication state.');
}

export function createAuthentication(
  openWorkflow: () => Workflow | undefined | Promise<Workflow | undefined>,
) {
  let workflow: Workflow | null | undefined;
  let snapshot: Snapshot = { session: { status: 'unverified' } };
  let running: Promise<void> | undefined;
  let observers = 0;
  const listeners = new Set<() => void>();

  function publish(next: Snapshot) {
    snapshot = next;
    for (const listener of listeners) listener();
  }

  function run(operation: Operation, action: (owner: Workflow) => Promise<Result>): Promise<void> {
    if (running) {
      if (operation === 'check' && snapshot.operation === 'check') return running;
      return Promise.resolve();
    }
    if (workflow === null) return Promise.resolve();
    const previous = snapshot;
    running = Promise.resolve().then(async () => {
      let next: Snapshot;
      try {
        workflow ??= (await openWorkflow()) ?? null;
        next = { session: workflow ? present(await action(workflow)) : { status: 'disabled' } };
      } catch (error) {
        next = workflow
          ? failure(error, previous)
          : { session: previous.session, notice: 'configurationError' };
      }
      running = undefined;
      publish(next);
    });
    publish({ session: previous.session, operation });
    return running;
  }

  function check() {
    return run('check', (owner) => owner.validateCurrent());
  }

  return {
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    getSnapshot: () => snapshot,
    observeSession() {
      if (++observers === 1) check().catch(reportAuthenticationFailure);
      return () => {
        observers--;
      };
    },
    reconcileOnForeground() {
      const { status } = snapshot.session;
      if (observers > 0 && status !== 'signedOut' && status !== 'registrationPending')
        check().catch(reportAuthenticationFailure);
    },
    check,
    async login(input: LoginInput) {
      if (running || !acceptsCredentials(snapshot.session)) return;
      await run('login', async (owner) => {
        await owner.login(input);
        return owner.validateCurrent();
      });
    },
    async retryRenewal() {
      if (snapshot.session.status === 'renewalPending')
        await run('retryRenewal', (owner) => owner.retryPendingSession());
    },
    async finishLogout() {
      if (snapshot.session.status === 'logoutPending')
        await run('finishLogout', (owner) => owner.retryLogout());
    },
    clearCredentialNotice() {
      if (snapshot.notice === 'credentialsRefused' || snapshot.notice === 'loginMismatch')
        publish({ session: snapshot.session });
    },
  };
}
