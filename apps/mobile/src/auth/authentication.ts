import type { SessionDto } from '@bunny-talks/contracts';
import type { LoginInput } from '@bunny-talks/validation';
import {
  ApplicationHttpError,
  hasHttpPublicCode,
  isHttpStatus,
} from '../shared/http/application-http';
import type { RegistrationPasswordApproval } from './password-check';
import type {
  RegistrationCompleteInput,
  RegistrationProofInput,
  RegistrationRequestInput,
  RegistrationRetryInput,
} from './registration-workflow';
import { SessionPersistenceError } from './sessions/session-persistence';
import type { createSessionWorkflow, VerifiedLogin } from './sessions/session-workflow';
import { SessionWorkflowError } from './sessions/session-workflow';

type Workflow = Pick<
  ReturnType<typeof createSessionWorkflow>,
  | 'login'
  | 'validateCurrent'
  | 'waitForSessionOperation'
  | 'readLocalState'
  | 'retryPendingSession'
  | 'retryLogout'
  | 'requestRegistration'
  | 'abandonRegistration'
  | 'readRegistrationReceipt'
  | 'completeRegistration'
  | 'retryRegistration'
>;

type Enrollment = Extract<
  Awaited<ReturnType<Workflow['readLocalState']>>,
  {
    status: 'registration-pending';
  }
>;
type RegistrationState = ReturnType<typeof registrationState>;

export type AuthenticatedContext = Readonly<
  Pick<SessionDto, 'accountId' | 'deviceId' | 'sessionId'>
>;

type SessionState =
  | {
      status: 'active';
      deviceState: 'pending' | 'authorized';
      context: AuthenticatedContext;
      firstDeviceBootstrapEligible: boolean;
    }
  | RegistrationState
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

type Operation = 'check' | 'login' | 'retryRenewal' | 'finishLogout' | 'registration';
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
    case 'active': {
      const { accountId, deviceId, sessionId } = result.session;
      return {
        status: 'active',
        context: { accountId, deviceId, sessionId },
        deviceState: result.session.deviceState,
        firstDeviceBootstrapEligible: result.session.firstDeviceBootstrapEligible,
      };
    }
    case 'registration-pending':
      return registrationState(result);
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

function registrationState(enrollment: Enrollment) {
  const { email, stage } = enrollment;
  const pending = { status: 'registrationPending', email } as const;
  if (stage === 'email-proof') return { ...pending, stage };
  return { ...pending, stage, preparationId: enrollment.preparationId };
}

export type RegistrationOutcome =
  | { status: 'accepted'; email: string }
  | { status: 'missing'; preparationId: string }
  | {
      status:
        | 'abandoned'
        | 'account-created'
        | 'expired'
        | 'invalidVerification'
        | 'termsVersionOutdated'
        | 'passwordCompromised'
        | 'passwordCheckUnavailable'
        | 'unavailable'
        | 'interrupted';
    };

// These refusals leave the same durable state, including after a proven rollback.
function registrationRefusal(error: unknown): RegistrationOutcome | undefined {
  if (!(error instanceof SessionWorkflowError)) return;
  if (error.code === 'PASSWORD_CHECK_REQUIRED') return { status: 'interrupted' };
  if (error.code === 'PASSWORD_COMPROMISED') return { status: 'passwordCompromised' };
  if (error.code === 'PASSWORD_CHECK_UNAVAILABLE') return { status: 'passwordCheckUnavailable' };
  if (error.code === 'TERMS_VERSION_OUTDATED') return { status: 'termsVersionOutdated' };
  if (error.code === 'INVALID_INPUT') return { status: 'invalidVerification' };
  return;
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
      case 'PASSWORD_CHECK_REQUIRED':
      case 'PASSWORD_CHECK_UNAVAILABLE':
      case 'PASSWORD_COMPROMISED':
      case 'REGISTRATION_HISTORICAL':
      case 'TERMS_VERSION_OUTDATED':
      case 'INVALID_INPUT':
      case 'OPERATION_BUSY':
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
  registrationAvailable = true,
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

  function run(
    operation: Operation,
    action: (owner: Workflow) => Promise<Snapshot>,
  ): Promise<void> {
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
        next = workflow ? await action(workflow) : { session: { status: 'disabled' } };
      } catch (error) {
        next = workflow
          ? failure(error, previous)
          : { session: previous.session, notice: 'configurationError' };
      }
      // A foreground transition can invalidate the projection while this operation settles.
      if (
        snapshot.session !== previous.session &&
        snapshot.session.status === 'unverified' &&
        next.session.status !== 'signedOut' &&
        next.session.status !== 'registrationPending' &&
        next.session.status !== 'disabled'
      ) {
        next = { ...next, session: snapshot.session };
      }
      running = undefined;
      publish(next);
    });
    publish({ session: previous.session, operation });
    return running;
  }

  function check(current?: () => boolean) {
    return run('check', async (owner) => {
      const activeOperation = owner.waitForSessionOperation();
      if (activeOperation) await activeOperation;
      if (current && !current()) return { session: snapshot.session };
      return { session: present(await owner.validateCurrent()) };
    });
  }

  async function signIn(input: LoginInput, intent: 'login' | 'confirm', signal?: AbortSignal) {
    const session = snapshot.session;
    if (
      running ||
      signal?.aborted ||
      (intent === 'login'
        ? !acceptsCredentials(session)
        : session.status !== 'active' || !session.firstDeviceBootstrapEligible)
    )
      return;
    let proof: VerifiedLogin | undefined;
    let verified: { session: Readonly<SessionDto>; proof: VerifiedLogin } | undefined;
    const discardProof = () => {
      proof?.discard();
      proof = undefined;
    };
    signal?.addEventListener('abort', discardProof, { once: true });
    try {
      await run('login', async (owner) => {
        const issued = await owner.login(input, (checked) => {
          if (signal?.aborted) checked.discard();
          else proof = checked;
        });
        const result = await owner.validateCurrent();
        if (proof && result.status === 'active') {
          const current = result.session;
          const previous = issued.session;
          if (
            current.deviceState === 'pending' &&
            current.firstDeviceBootstrapEligible &&
            current.accountId === previous.accountId &&
            current.deviceId === previous.deviceId &&
            current.sessionId === previous.sessionId &&
            current.expiresAt === previous.expiresAt &&
            proof.descriptor.salt === current.credentialDescriptor.salt
          )
            verified = { session: current, proof };
        }
        return { session: present(result) };
      });
      return signal?.aborted ? undefined : verified;
    } finally {
      signal?.removeEventListener('abort', discardProof);
      if (!verified || signal?.aborted) discardProof();
    }
  }

  async function registrationCommand(
    action: (owner: Workflow) => Promise<RegistrationOutcome>,
  ): Promise<RegistrationOutcome | undefined> {
    if (!registrationAvailable || running) return;
    let outcome: RegistrationOutcome | undefined;
    await run('registration', async (owner) => {
      const { session } = snapshot;
      try {
        outcome = await action(owner);
      } catch (error) {
        outcome = registrationRefusal(error);
        if (outcome && !(error instanceof SessionWorkflowError && error.cause)) return { session };

        // A send or a local write may have taken effect. Read only the durable state.
        outcome ??= {
          status: hasHttpPublicCode(error, 'INVALID_VERIFICATION')
            ? 'invalidVerification'
            : 'unavailable',
        };
        const local = await owner.readLocalState();
        return {
          ...(error instanceof SessionPersistenceError && { notice: 'storageUnavailable' }),
          session:
            local.status === 'registration-pending'
              ? registrationState(local)
              : { status: local.status === 'none' ? 'signedOut' : 'unverified' },
        };
      }
      if (outcome.status === 'accepted')
        return {
          session: { status: 'registrationPending', stage: 'email-proof', email: outcome.email },
        };
      if (
        outcome.status === 'abandoned' ||
        outcome.status === 'account-created' ||
        outcome.status === 'expired'
      )
        return { session: { status: 'signedOut' } };
      return { session };
    });
    return outcome;
  }

  return {
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    getSnapshot: () => snapshot,
    requireSessionValidation() {
      if (snapshot.session.status === 'active')
        publish({ ...snapshot, session: { status: 'validationRequired' } });
    },
    observeSession(isForeground: () => boolean = () => true) {
      if (++observers === 1 && snapshot.session.status === 'unverified')
        check(() => observers > 0 && isForeground()).catch(reportAuthenticationFailure);
      return () => {
        observers--;
      };
    },
    reconcileOnForeground(isForeground: () => boolean = () => true) {
      const { status } = snapshot.session;
      const current = () => observers > 0 && isForeground();
      const stable =
        status === 'signedOut' || status === 'registrationPending' || status === 'disabled';
      if (observers > 0) {
        if (!stable) check(current).catch(reportAuthenticationFailure);
        return;
      }
      const pending = running;
      if (pending ? snapshot.operation === 'registration' : stable || status === 'unverified')
        return;

      publish({ ...snapshot, session: { status: 'unverified' } });
      pending
        ?.then(() => {
          if (current() && snapshot.session.status === 'unverified') return check(current);
          return undefined;
        })
        .catch(reportAuthenticationFailure);
    },
    check,
    login: (input: LoginInput, signal?: AbortSignal) => signIn(input, 'login', signal),
    confirmCurrentLogin: (input: LoginInput, signal: AbortSignal) =>
      signIn(input, 'confirm', signal),
    async retryRenewal() {
      if (snapshot.session.status === 'renewalPending')
        await run('retryRenewal', async (owner) => ({
          session: present(await owner.retryPendingSession()),
        }));
    },
    async finishLogout() {
      if (snapshot.session.status === 'logoutPending')
        await run('finishLogout', async (owner) => ({
          session: present(await owner.retryLogout()),
        }));
    },
    async requestRegistration(input: RegistrationRequestInput) {
      const { session } = snapshot;
      if (
        session.status === 'signedOut' ||
        (session.status === 'registrationPending' && session.stage === 'email-proof')
      )
        return registrationCommand((owner) => owner.requestRegistration(input));
      return undefined;
    },
    async abandonRegistration() {
      const { session } = snapshot;
      if (session.status === 'registrationPending' && session.stage === 'email-proof')
        return registrationCommand(async (owner) => {
          await owner.abandonRegistration();
          return { status: 'abandoned' };
        });
      return undefined;
    },
    async checkRegistrationReceipt(input: RegistrationProofInput) {
      const { session } = snapshot;
      if (session.status === 'registrationPending' && session.stage !== 'email-proof')
        return registrationCommand((owner) => owner.readRegistrationReceipt(input));
      return undefined;
    },
    async completeRegistration(
      input: RegistrationCompleteInput,
      approval: RegistrationPasswordApproval,
    ) {
      const { session } = snapshot;
      if (session.status === 'registrationPending' && session.stage === 'email-proof')
        return registrationCommand((owner) => owner.completeRegistration(input, approval));
      return undefined;
    },
    async retryRegistration(
      input: RegistrationRetryInput,
      approval: RegistrationPasswordApproval,
      preparationId: string,
    ) {
      const { session } = snapshot;
      if (
        session.status === 'registrationPending' &&
        session.stage === 'prepared' &&
        session.preparationId === preparationId
      )
        return registrationCommand((owner) =>
          owner.retryRegistration(input, approval, preparationId),
        );
      return undefined;
    },
    clearCredentialNotice() {
      if (snapshot.notice === 'credentialsRefused' || snapshot.notice === 'loginMismatch')
        publish({ session: snapshot.session });
    },
  };
}
