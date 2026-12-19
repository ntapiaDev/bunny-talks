import type {
  SessionCandidates,
  SessionDto,
  SessionIdentityDto,
  SessionIssueReceipt,
} from '@bunny-talks/contracts';
import { encodeBase64Url } from '@bunny-talks/crypto-backup/base64url';
import type {
  CredentialDescriptor,
  InstallationLogin,
  LoginDescriptorRequest,
  LoginInput,
  SessionLogout,
  SessionRecover,
  SessionRenew,
} from '@bunny-talks/validation';
import {
  canonicalizeLoginEmail,
  credentialDescriptorSchema,
  loginSchema,
  sessionDtoSchema,
  sessionIssueReceiptSchema,
  sessionLogoutResponseSchema,
  sessionRecoveryResponseSchema,
} from '@bunny-talks/validation';
import { hasHttpPublicCode, isHttpRequestNotSent } from '../../shared/http/application-http';
import { descriptorForSalt } from '../credential';
import { createRegistrationWorkflow } from '../registration-workflow';
import type { InstallationGeneration, InstallationJournal } from './installation-session-journal';
import { operationId, pendingRegistration } from './installation-session-journal';
import type { createSessionPersistence } from './session-persistence';
import { SessionWorkflowError } from './session-workflow-error';

type SessionRequest = (input: {
  readonly path: string;
  readonly method: 'GET' | 'POST';
  readonly body?: unknown;
  readonly uniqueJsonKeys?: boolean;
  readonly bearerToken?: string;
  readonly expectedStatuses: readonly number[];
}) => Promise<unknown>;

export { SessionWorkflowError } from './session-workflow-error';

export type SessionValidationStep =
  'persistence-read' | 'authenticated-request' | 'session-dto' | 'persistence-confirmation';

/** Records progress without running caller code inside the session workflow. */
export class SessionValidationProgress {
  #step: SessionValidationStep | undefined;

  get step(): SessionValidationStep | undefined {
    return this.#step;
  }

  static record(progress: SessionValidationProgress | undefined, step: SessionValidationStep) {
    if (typeof progress === 'object' && progress !== null && #step in progress) {
      progress.#step = step;
    }
  }
}

type ValidatedSession = Readonly<{
  sessionToken: string;
  session: Readonly<SessionDto>;
  installation: string;
}>;

let consumeFreshLogin: (proof: FreshLogin) => string | undefined;
class FreshLogin {
  #password: string | undefined;
  constructor(
    password: string,
    readonly descriptor: CredentialDescriptor,
    private readonly releaseBinding: () => void,
  ) {
    this.#password = password;
  }
  discard() {
    this.#password = undefined;
    this.releaseBinding();
  }
  static {
    consumeFreshLogin = (proof) => {
      const password = proof.#password;
      proof.discard();
      return password;
    };
  }
}

export type VerifiedLogin = Readonly<Pick<FreshLogin, 'discard' | 'descriptor'>>;

export interface ValidatedSessionAccess {
  withValidatedSession<T>(
    work: (current: ValidatedSession, requireRevalidation: () => void) => Promise<T>,
    assertCurrent?: () => void,
  ): Promise<T>;
}

type Installation = Extract<InstallationJournal, { state: 'installation' }>;
type PreparedInstallation = Installation & { pending: NonNullable<Installation['pending']> };
type Logout = Extract<InstallationJournal, { state: 'logout' }>;

function isPrepared(journal: Installation): journal is PreparedInstallation {
  return journal.pending !== undefined;
}

function previous(current: InstallationGeneration) {
  return { refresh: current.refresh, generation: current.receipt.generation };
}

function publicGeneration(generation: InstallationGeneration) {
  return { status: 'needs-validation' as const, session: generation.receipt.session };
}

const ownedSessionPersistence = new WeakSet<ReturnType<typeof createSessionPersistence>>();

export function createSessionWorkflow(
  request: SessionRequest,
  persistence: ReturnType<typeof createSessionPersistence>,
  deps: {
    readonly onSessionValidationLost?: () => void;
    readonly random: (bytes: Uint8Array) => void;
    readonly uuid: () => string;
    readonly now?: () => number;
    readonly deriveCredential: (
      password: string,
      descriptor: CredentialDescriptor,
    ) => Promise<string>;
  },
) {
  if (ownedSessionPersistence.has(persistence))
    throw new SessionWorkflowError('SESSION_OWNER_EXISTS');
  ownedSessionPersistence.add(persistence);
  const now = deps.now ?? Date.now;
  const post = (path: string, body: unknown, status: 200 | 201 | 202, uniqueJsonKeys = false) =>
    request({
      path,
      method: 'POST',
      body,
      expectedStatuses: [status],
      ...(uniqueJsonKeys ? { uniqueJsonKeys } : {}),
    });
  const { deriveCredential } = deps;

  async function readDescriptor(path: string, body: unknown) {
    const parsed = credentialDescriptorSchema.safeParse(await post(path, body, 200, true));
    if (!parsed.success) throw new SessionWorkflowError('INVALID_RESPONSE');
    return parsed.data;
  }

  let running: Promise<unknown> | undefined;
  let invalid: SessionIdentityDto | undefined;
  let validated: ValidatedSession | undefined;
  type VerifiedGeneration = { readonly access: string; session?: Readonly<SessionDto> };
  const verifiedAccess = new WeakMap<VerifiedLogin, VerifiedGeneration>();
  let awaitingValidation: VerifiedGeneration | undefined;
  const requireRevalidation = () => {
    validated = undefined;
  };
  const invalidateSessionValidation = () => {
    requireRevalidation();
    deps.onSessionValidationLost?.();
  };

  async function exclusively<T>(work: () => Promise<T>) {
    if (running) throw new SessionWorkflowError('OPERATION_BUSY');
    const operation = Promise.resolve().then(work);
    running = operation;
    try {
      return await operation;
    } finally {
      running = undefined;
    }
  }

  function token(version: 'i1' | 'a1' | 'f1', id: string) {
    const bytes = new Uint8Array(32);
    try {
      deps.random(bytes);
      return `${version}.${id}.${encodeBase64Url(bytes)}`;
    } finally {
      bytes.fill(0);
    }
  }

  function candidates(): SessionCandidates {
    const id = deps.uuid();
    return { access: token('a1', id), refresh: token('f1', id), preparedAt: now() };
  }

  async function adopt(journal: PreparedInstallation, receipt: SessionIssueReceipt) {
    const saved = journal.current?.receipt;
    const candidate = journal.pending.candidates;
    if (
      receipt.operationId !== operationId(candidate.access) ||
      (!saved && journal.pending.kind === 'renew') ||
      (saved &&
        (saved.session.accountId !== receipt.session.accountId ||
          saved.session.deviceId !== receipt.session.deviceId ||
          (saved.session.sessionId === receipt.session.sessionId
            ? journal.pending.kind === 'renew'
              ? receipt.generation !== saved.generation + 1
              : receipt.generation <= saved.generation
            : journal.pending.kind === 'renew' || receipt.generation !== 1)))
    )
      throw new SessionWorkflowError('SESSION_MISMATCH');
    const current = {
      access: candidate.access,
      refresh: candidate.refresh,
      receipt,
    };
    await persistence.replaceInstallation(journal, {
      state: 'installation',
      installation: journal.installation,
      current,
    });
    return current;
  }

  async function recover(
    journal: PreparedInstallation,
    progress?: SessionValidationProgress,
  ): Promise<{ current: InstallationGeneration; resumedJournal?: Installation } | undefined> {
    const response = await post(
      '/v1/session/recover',
      {
        installation: journal.installation,
        candidates: journal.pending.candidates,
        ...(journal.pending.kind === 'renew' && journal.current
          ? { previous: previous(journal.current) }
          : {}),
      } satisfies SessionRecover,
      200,
    );
    const parsed = sessionRecoveryResponseSchema.safeParse(response);
    if (!parsed.success) throw new SessionWorkflowError('INVALID_RESPONSE');
    if (parsed.data.status === 'committed') {
      SessionValidationProgress.record(progress, 'persistence-confirmation');
      return { current: await adopt(journal, parsed.data.receipt) };
    }
    if (parsed.data.status === 'candidates-expired') {
      if (journal.pending.kind !== 'renew' || !journal.current)
        throw new SessionWorkflowError('INVALID_RESPONSE');
      const resumedJournal = {
        state: 'installation',
        installation: journal.installation,
        current: journal.current,
      } as const;
      SessionValidationProgress.record(progress, 'persistence-confirmation');
      await persistence.replaceInstallation(journal, resumedJournal);
      return { current: journal.current, resumedJournal };
    }
    if (parsed.data.status === 'superseded') {
      // Keep installation identity. Discard both the obsolete candidates and the local access pair.
      await persistence.replaceInstallation(journal, {
        state: 'installation',
        installation: journal.installation,
      });
      throw new SessionWorkflowError('SESSION_SUPERSEDED');
    }
    return undefined;
  }

  async function sendIssuance(
    journal: PreparedInstallation,
    firstSend: boolean,
    credentials?: LoginInput,
  ) {
    const { installation, current, pending } = journal;
    const body = { installation, candidates: pending.candidates };
    let response: unknown;
    try {
      if (pending.kind === 'login' && credentials) {
        const descriptor = descriptorForSalt(pending.credentialSalt);
        const credentialSecret = await deriveCredential(credentials.password, descriptor);
        response = await post(
          '/v1/auth/login',
          {
            email: credentials.email,
            descriptor,
            credentialSecret,
            ...body,
          } satisfies InstallationLogin,
          201,
        );
      } else if (pending.kind === 'renew' && current) {
        response = await post(
          '/v1/session/renew',
          { ...previous(current), ...body } satisfies SessionRenew,
          200,
        );
      } else {
        throw new SessionWorkflowError('INVALID_INPUT');
      }
    } catch (error) {
      // A refused first attempt can be discarded. A refused replay may race an old request.
      if (
        firstSend &&
        (isHttpRequestNotSent(error) ||
          hasHttpPublicCode(
            error,
            'BAD_REQUEST',
            'UNAUTHORIZED',
            'PAYLOAD_TOO_LARGE',
            'UNSUPPORTED_MEDIA_TYPE',
            'TOO_MANY_REQUESTS',
          ))
      ) {
        await persistence.replaceInstallation(journal, {
          state: 'installation',
          installation,
          ...(current ? { current } : {}),
        });
      }
      if (pending.kind === 'login' && hasHttpPublicCode(error, 'UNAUTHORIZED'))
        throw new SessionWorkflowError(firstSend ? 'LOGIN_REFUSED' : 'LOGIN_REPLAY_REFUSED');
      throw error;
    }
    const parsed = sessionIssueReceiptSchema.safeParse(response);
    if (!parsed.success) throw new SessionWorkflowError('INVALID_RESPONSE');
    return adopt(journal, parsed.data);
  }

  async function logoutRequest(
    journal: Logout,
    path: '/v1/session/logout' | '/v1/session/logout-receipt',
  ) {
    const { installation, refresh, generation, operationId } = journal;
    const response = await post(
      path,
      { installation, refresh, generation, operationId } satisfies SessionLogout,
      200,
    );
    const parsed = sessionLogoutResponseSchema.safeParse(response);
    if (!parsed.success) throw new SessionWorkflowError('INVALID_RESPONSE');
    if (parsed.data.status !== 'committed') {
      if (path === '/v1/session/logout') throw new SessionWorkflowError('INVALID_RESPONSE');
      return { status: 'logout-pending' as const };
    }
    await persistence.replaceInstallation(journal, { state: 'signed-out' });
    return { status: 'signed-out' as const };
  }

  async function readSession(
    current: InstallationGeneration,
    progress?: SessionValidationProgress,
  ) {
    SessionValidationProgress.record(progress, 'authenticated-request');
    const result = await request({
      path: '/v1/session',
      method: 'GET',
      bearerToken: current.access,
      expectedStatuses: [200],
      uniqueJsonKeys: true,
    });
    SessionValidationProgress.record(progress, 'session-dto');
    const parsed = sessionDtoSchema.safeParse(result);
    if (!parsed.success) throw new SessionWorkflowError('INVALID_RESPONSE');
    const session = parsed.data;
    const expected = current.receipt.session;
    if (
      session.accountId !== expected.accountId ||
      session.deviceId !== expected.deviceId ||
      session.sessionId !== expected.sessionId ||
      session.expiresAt !== expected.expiresAt
    )
      throw new SessionWorkflowError('SESSION_MISMATCH');
    return session;
  }

  async function validate(progress?: SessionValidationProgress) {
    requireRevalidation();
    SessionValidationProgress.record(progress, 'persistence-read');
    const journal = await persistence.readInstallation();
    if (!journal || journal.state === 'signed-out') return { status: 'none' as const };
    if (journal.state === 'logout') return logoutRequest(journal, '/v1/session/logout-receipt');
    const registration = pendingRegistration(journal);
    if (registration) return registration;
    if (invalid) return { status: 'invalid' as const, session: invalid };

    const recovery = isPrepared(journal) ? await recover(journal, progress) : undefined;
    if (isPrepared(journal) && !recovery)
      return { status: 'issuance-pending' as const, operation: journal.pending.kind };
    let current = recovery?.current ?? journal.current;
    if (!current) return { status: 'none' as const };
    let dto = await readUnexpiredSession(current, progress);
    if (!dto) {
      if (recovery && !recovery.resumedJournal) return publicGeneration(current);
      const previousJournal = recovery?.resumedJournal ?? journal;
      const prepared = {
        ...previousJournal,
        pending: { kind: 'renew', candidates: candidates() },
      } satisfies PreparedInstallation;
      SessionValidationProgress.record(progress, 'persistence-confirmation');
      await persistence.replaceInstallation(previousJournal, prepared);
      try {
        current = await sendIssuance(prepared, true);
        dto = await readSession(current, progress);
      } catch (error) {
        if (!hasHttpPublicCode(error, 'UNAUTHORIZED')) throw error;
        invalid = current.receipt.session;
        return { status: 'invalid' as const, session: invalid };
      }
    }
    return rememberValidated(journal, current, dto);
  }

  async function readUnexpiredSession(
    current: InstallationGeneration,
    progress?: SessionValidationProgress,
  ): Promise<SessionDto | undefined> {
    if (Date.parse(current.receipt.session.expiresAt) <= now()) return;
    try {
      return await readSession(current, progress);
    } catch (error) {
      if (!hasHttpPublicCode(error, 'UNAUTHORIZED')) throw error;
      return;
    }
  }

  function rememberValidated(
    journal: Installation,
    current: InstallationGeneration,
    dto: SessionDto,
  ) {
    validated = Object.freeze({
      sessionToken: current.access,
      session: Object.freeze({
        ...dto,
        credentialDescriptor: Object.freeze(dto.credentialDescriptor),
      }),
      installation: journal.installation,
    });
    if (awaitingValidation?.access === current.access)
      awaitingValidation.session = validated.session;
    awaitingValidation = undefined;
    return { status: 'active' as const, session: validated.session };
  }

  const withValidatedSession: ValidatedSessionAccess['withValidatedSession'] = (
    work,
    assertCurrent,
  ) => {
    return exclusively(async () => {
      assertCurrent?.();
      try {
        if (validated && Date.parse(validated.session.expiresAt) <= now()) await validate();
        if (invalid) throw new SessionWorkflowError('SESSION_INVALID');
        if (!validated || Date.parse(validated.session.expiresAt) <= now())
          throw new SessionWorkflowError('SESSION_VALIDATION_REQUIRED');
      } catch (error) {
        invalidateSessionValidation();
        throw error;
      }
      assertCurrent?.();
      return work(validated, invalidateSessionValidation);
    });
  };

  function withVerifiedLogin<T>(
    proof: VerifiedLogin,
    work: (session: Readonly<SessionDto>, password: string) => Promise<T>,
  ) {
    return exclusively(async () => {
      const generation = verifiedAccess.get(proof);
      if (!(proof instanceof FreshLogin) || !generation)
        throw new SessionWorkflowError('SESSION_VALIDATION_REQUIRED');
      const password = consumeFreshLogin(proof);
      const session = validated?.session;
      if (
        !password ||
        !session ||
        session !== generation.session ||
        validated?.sessionToken !== generation.access ||
        Date.parse(session.expiresAt) <= now() ||
        session.deviceState !== 'pending' ||
        !session.firstDeviceBootstrapEligible ||
        session.credentialDescriptor.salt !== proof.descriptor.salt
      )
        throw new SessionWorkflowError('SESSION_VALIDATION_REQUIRED');
      return work(session, password);
    });
  }

  return {
    withValidatedSession,
    withVerifiedLogin,
    waitForSessionOperation: () =>
      running?.then(
        () => undefined,
        () => undefined,
      ),
    ...createRegistrationWorkflow({
      exclusively,
      persistence,
      post,
      readDescriptor,
      createInstallation: () => token('i1', deps.uuid()),
      uuid: deps.uuid,
      now,
      deriveCredential,
    }),

    login(input: unknown, captureVerified?: (proof: VerifiedLogin) => void) {
      const credentials = loginSchema.safeParse(input);
      if (!credentials.success) return Promise.reject(new SessionWorkflowError('INVALID_INPUT'));
      const reportVerified = (issued: InstallationGeneration, descriptor: CredentialDescriptor) => {
        if (captureVerified) {
          const generation: VerifiedGeneration = { access: issued.access };
          const proof = Object.freeze(
            new FreshLogin(credentials.data.password, Object.freeze({ ...descriptor }), () => {
              if (awaitingValidation === generation) awaitingValidation = undefined;
              verifiedAccess.delete(proof);
            }),
          );
          awaitingValidation = generation;
          verifiedAccess.set(proof, generation);
          captureVerified(proof);
        }
        return publicGeneration(issued);
      };
      return exclusively(async () => {
        awaitingValidation = undefined;
        requireRevalidation();
        invalid = undefined;
        const journal = await persistence.readInstallation();
        if (journal?.state === 'logout')
          throw new SessionWorkflowError('LOGOUT_CONFIRMATION_REQUIRED');
        const email = canonicalizeLoginEmail(credentials.data.email).canonical;
        if (journal?.state === 'installation' && journal.registration)
          throw new SessionWorkflowError('REGISTRATION_PENDING');
        if (journal?.state === 'installation' && isPrepared(journal)) {
          if (journal.pending.kind !== 'login')
            throw new SessionWorkflowError('SESSION_REPLAY_REQUIRED');
          if (journal.pending.email !== email)
            throw new SessionWorkflowError('LOGIN_REPLAY_MISMATCH');
          const recovered = await recover(journal);
          if (recovered) return publicGeneration(recovered.current);
          const issued = await sendIssuance(journal, false, credentials.data);
          return reportVerified(issued, descriptorForSalt(journal.pending.credentialSalt));
        }
        const descriptor = await readDescriptor('/v1/auth/login/descriptor', {
          email,
        } satisfies LoginDescriptorRequest);
        const prepared = {
          state: 'installation',
          installation:
            journal?.state === 'installation' ? journal.installation : token('i1', deps.uuid()),
          ...(journal?.state === 'installation' && journal.current
            ? { current: journal.current }
            : {}),
          pending: {
            kind: 'login',
            email,
            candidates: candidates(),
            credentialSalt: descriptor.salt,
          },
        } satisfies PreparedInstallation;
        await persistence.replaceInstallation(journal, prepared);
        const issued = await sendIssuance(prepared, true, credentials.data);
        return reportVerified(issued, descriptor);
      });
    },

    readLocalState() {
      return exclusively(() => persistence.read());
    },

    validateCurrent(progress?: SessionValidationProgress) {
      return exclusively(() => validate(progress));
    },

    retryPendingSession() {
      return exclusively(async () => {
        requireRevalidation();
        const journal = await persistence.readInstallation();
        if (
          journal?.state !== 'installation' ||
          !isPrepared(journal) ||
          journal.pending.kind !== 'renew'
        )
          throw new SessionWorkflowError('SESSION_VALIDATION_REQUIRED');
        const recovery = await recover(journal);
        const current = recovery?.current ?? (await sendIssuance(journal, false));
        const dto = await readUnexpiredSession(current);
        return dto ? rememberValidated(journal, current, dto) : publicGeneration(current);
      });
    },

    logout(confirmation: { readonly confirmed: true; readonly defer: boolean }) {
      return exclusively(async () => {
        if (confirmation?.confirmed !== true || typeof confirmation.defer !== 'boolean')
          throw new SessionWorkflowError('INVALID_INPUT');
        requireRevalidation();
        const journal = await persistence.readInstallation();
        if (journal?.state !== 'installation' || !journal.current || journal.pending)
          throw new SessionWorkflowError('SESSION_VALIDATION_REQUIRED');
        const prepared = {
          state: 'logout',
          installation: journal.installation,
          ...previous(journal.current),
          operationId: deps.uuid(),
        } satisfies Logout;
        await persistence.replaceInstallation(journal, prepared);
        return confirmation.defer
          ? { status: 'logout-pending' as const }
          : logoutRequest(prepared, '/v1/session/logout');
      });
    },

    retryLogout() {
      return exclusively(async () => {
        const journal = await persistence.readInstallation();
        if (journal?.state !== 'logout')
          throw new SessionWorkflowError('SESSION_VALIDATION_REQUIRED');
        const recovered = await logoutRequest(journal, '/v1/session/logout-receipt');
        return recovered.status === 'signed-out'
          ? recovered
          : logoutRequest(journal, '/v1/session/logout');
      });
    },

    forgetPendingLogout(confirmation: { readonly confirmed: true }) {
      return exclusively(async () => {
        if (confirmation?.confirmed !== true) throw new SessionWorkflowError('INVALID_INPUT');
        const journal = await persistence.readInstallation();
        if (journal?.state !== 'logout')
          throw new SessionWorkflowError('SESSION_VALIDATION_REQUIRED');
        await persistence.replaceInstallation(journal, { state: 'signed-out' });
      });
    },
  };
}
