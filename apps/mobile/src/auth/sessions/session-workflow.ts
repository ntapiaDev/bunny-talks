import type {
  SessionCandidates,
  SessionDto,
  SessionIdentityDto,
  SessionIssueReceipt,
} from '@bunny-talks/contracts';
import { encodeBase64Url } from '@bunny-talks/crypto-backup/base64url';
import type { CredentialDescriptor, LoginInput } from '@bunny-talks/validation';
import {
  canonicalizeLoginEmail,
  credentialDescriptorSchema,
  loginDescriptorRequestSchema,
  loginSchema,
  registrationCompleteResponseSchema,
  registrationPrepareSchema,
  registrationReceiptResponseSchema,
  registrationRequestResponseSchema,
  sessionDtoSchema,
  sessionIssueReceiptSchema,
  sessionLogoutResponseSchema,
  sessionRecoveryResponseSchema,
} from '@bunny-talks/validation';
import { isHttpRequestNotSent, isHttpStatus } from '../../shared/http/application-http';
import { descriptorForSalt, installationCommitment } from '../credential';
import { acceptsNewPassword } from '../password-policy';
import type { InstallationGeneration, InstallationJournal } from './installation-session-journal';
import { operationId, pendingRegistration } from './installation-session-journal';
import type { createSessionPersistence } from './session-persistence';

export type SessionRequest = (input: {
  readonly path: string;
  readonly method: 'GET' | 'POST';
  readonly body?: unknown;
  readonly uniqueJsonKeys?: boolean;
  readonly bearerToken?: string;
  readonly expectedStatuses: readonly number[];
}) => Promise<unknown>;

export class SessionWorkflowError extends Error {
  public constructor(
    readonly code:
      | 'INVALID_INPUT'
      | 'INVALID_RESPONSE'
      | 'LOGIN_REFUSED'
      | 'LOGIN_REPLAY_MISMATCH'
      | 'LOGIN_REPLAY_REFUSED'
      | 'PASSWORD_CHECK_REQUIRED'
      | 'REGISTRATION_PENDING'
      | 'REGISTRATION_EXPIRED'
      | 'REGISTRATION_RECEIPT_MISSING'
      | 'SESSION_MISMATCH'
      | 'SESSION_OWNER_EXISTS'
      | 'OPERATION_BUSY'
      | 'SESSION_INVALID'
      | 'SESSION_VALIDATION_REQUIRED'
      | 'SESSION_REPLAY_REQUIRED'
      | 'SESSION_SUPERSEDED'
      | 'LOGOUT_CONFIRMATION_REQUIRED',
  ) {
    super(`Session workflow: ${code}`);
    this.name = 'SessionWorkflowError';
  }
}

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

export interface BootstrapSessionAccess {
  withValidatedSession<T>(
    work: (current: ValidatedSession, requireRevalidation: () => void) => Promise<T>,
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
    readonly random: (bytes: Uint8Array) => void;
    readonly uuid: () => string;
    readonly now?: () => number;
    readonly deriveCredential: (
      password: string,
      descriptor: CredentialDescriptor,
    ) => Promise<string>;
    readonly passwordApproved?: (password: string) => boolean;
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

  let busy = false;
  let invalid: SessionIdentityDto | undefined;
  let validated: ValidatedSession | undefined;
  const requireRevalidation = () => {
    validated = undefined;
  };

  async function exclusively<T>(work: () => Promise<T>) {
    if (busy) throw new SessionWorkflowError('OPERATION_BUSY');
    busy = true;
    try {
      return await work();
    } finally {
      busy = false;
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
      },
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
          { email: credentials.email, descriptor, credentialSecret, ...body },
          201,
        );
      } else if (pending.kind === 'renew' && current) {
        response = await post('/v1/session/renew', { ...previous(current), ...body }, 200);
      } else {
        throw new SessionWorkflowError('INVALID_INPUT');
      }
    } catch (error) {
      // A refused first attempt can be discarded. A refused replay may race an old request.
      if (
        firstSend &&
        (isHttpRequestNotSent(error) || isHttpStatus(error, 400, 401, 413, 415, 429))
      ) {
        await persistence.replaceInstallation(journal, {
          state: 'installation',
          installation,
          ...(current ? { current } : {}),
        });
      }
      if (pending.kind === 'login' && isHttpStatus(error, 401))
        throw new SessionWorkflowError(firstSend ? 'LOGIN_REFUSED' : 'LOGIN_REPLAY_REFUSED');
      throw error;
    }
    const parsed = sessionIssueReceiptSchema.safeParse(response);
    if (!parsed.success) throw new SessionWorkflowError('INVALID_RESPONSE');
    return adopt(journal, parsed.data);
  }

  function logoutInput(journal: Logout) {
    const { installation, refresh, generation, operationId } = journal;
    return { installation, refresh, generation, operationId };
  }

  async function logoutRequest(
    journal: Logout,
    path: '/v1/session/logout' | '/v1/session/logout-receipt',
  ) {
    const response = await post(path, logoutInput(journal), 200);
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
        if (!isHttpStatus(error, 401)) throw error;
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
      if (!isHttpStatus(error, 401)) throw error;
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
    return { status: 'active' as const, session: validated.session };
  }

  const bootstrapSession: BootstrapSessionAccess = {
    withValidatedSession(work) {
      return exclusively(async () => {
        if (validated && Date.parse(validated.session.expiresAt) <= now()) await validate();
        if (invalid) throw new SessionWorkflowError('SESSION_INVALID');
        if (!validated || Date.parse(validated.session.expiresAt) <= now())
          throw new SessionWorkflowError('SESSION_VALIDATION_REQUIRED');
        return work(validated, requireRevalidation);
      });
    },
  };

  return {
    bootstrapSession,
    requestRegistration(input: unknown) {
      const parsed = loginDescriptorRequestSchema.safeParse(input);
      if (!parsed.success) return Promise.reject(new SessionWorkflowError('INVALID_INPUT'));
      const { canonical: email } = canonicalizeLoginEmail(parsed.data.email);
      return exclusively(async () => {
        const previous = await persistence.readInstallation();
        if (
          previous?.state === 'logout' ||
          (previous?.state === 'installation' &&
            (previous.current ||
              previous.pending ||
              previous.registration?.prepared ||
              (previous.registration && previous.registration.email !== email)))
        )
          throw new SessionWorkflowError('REGISTRATION_PENDING');
        const journal = {
          state: 'installation',
          installation:
            previous?.state === 'installation' ? previous.installation : token('i1', deps.uuid()),
          registration: { email },
        } as const;
        await persistence.replaceInstallation(previous, journal);
        const response = registrationRequestResponseSchema.safeParse(
          await post(
            '/v1/auth/registration/request',
            {
              email: parsed.data.email,
              installationCommitment: installationCommitment(journal.installation),
            },
            202,
            true,
          ),
        );
        if (!response.success) throw new SessionWorkflowError('INVALID_RESPONSE');
        return response.data;
      });
    },

    completeRegistration(input: unknown, retry?: { readonly confirmed: true }) {
      if (retry !== undefined && retry?.confirmed !== true)
        return Promise.reject(new SessionWorkflowError('INVALID_INPUT'));
      if (
        !input ||
        typeof input !== 'object' ||
        Array.isArray(input) ||
        Object.keys(input).length !== 3 ||
        !('email' in input) ||
        !('token' in input) ||
        !('password' in input)
      )
        return Promise.reject(new SessionWorkflowError('INVALID_INPUT'));
      const { email, token: emailProof, password } = input;
      const retryConfirmed = retry?.confirmed === true;
      if (typeof password !== 'string')
        return Promise.reject(new SessionWorkflowError('INVALID_INPUT'));
      return exclusively(async () => {
        const journal = await persistence.readInstallation();
        if (journal?.state !== 'installation' || !journal.registration)
          throw new SessionWorkflowError('REGISTRATION_PENDING');
        const proof = registrationPrepareSchema.safeParse({
          email,
          token: emailProof,
          installation: journal.installation,
        });
        if (
          !proof.success ||
          canonicalizeLoginEmail(proof.data.email).canonical !== journal.registration.email
        )
          throw new SessionWorkflowError('INVALID_INPUT');
        const existing = journal.registration.prepared;
        const installationOnly = {
          state: 'installation',
          installation: journal.installation,
        } as const;
        const savedDescriptor = existing && descriptorForSalt(existing.credentialSalt);
        if (existing) {
          const receipt = registrationReceiptResponseSchema.safeParse(
            await post(
              '/v1/auth/registration/receipt',
              { ...proof.data, operationId: existing.operationId, descriptor: savedDescriptor },
              200,
              true,
            ),
          );
          if (!receipt.success) throw new SessionWorkflowError('INVALID_RESPONSE');
          if (receipt.data.status !== 'missing') {
            await persistence.replaceInstallation(journal, installationOnly);
            if (receipt.data.status === 'expired')
              throw new SessionWorkflowError('REGISTRATION_EXPIRED');
            return receipt.data;
          }
          if (!retryConfirmed) throw new SessionWorkflowError('REGISTRATION_RECEIPT_MISSING');
        } else if (retryConfirmed) {
          throw new SessionWorkflowError('REGISTRATION_PENDING');
        }

        if (!acceptsNewPassword(password)) throw new SessionWorkflowError('INVALID_INPUT');
        if (!deps.passwordApproved?.(password))
          throw new SessionWorkflowError('PASSWORD_CHECK_REQUIRED');
        const descriptor =
          savedDescriptor ?? (await readDescriptor('/v1/auth/registration/prepare', proof.data));
        const credentialSecret = await deriveCredential(password, descriptor);
        if (!deps.passwordApproved?.(password))
          throw new SessionWorkflowError('PASSWORD_CHECK_REQUIRED');
        const operationId = existing?.operationId ?? deps.uuid();
        let saved = journal;
        if (!existing) {
          saved = {
            ...journal,
            registration: {
              email: journal.registration.email,
              prepared: { operationId, credentialSalt: descriptor.salt },
            },
          };
          await persistence.replaceInstallation(journal, saved);
        }
        let body: unknown;
        if (!deps.passwordApproved?.(password)) {
          if (!existing) await persistence.replaceInstallation(saved, journal);
          throw new SessionWorkflowError('PASSWORD_CHECK_REQUIRED');
        }
        try {
          body = await post(
            '/v1/auth/registration/complete',
            { ...proof.data, operationId, descriptor, credentialSecret },
            200,
            true,
          );
        } catch (error) {
          // A refused retry does not settle a previous send of the same operation.
          if (!existing && (isHttpRequestNotSent(error) || isHttpStatus(error, 400, 413, 415, 429)))
            await persistence.replaceInstallation(saved, journal);
          throw error;
        }
        const response = registrationCompleteResponseSchema.safeParse(body);
        if (!response.success) throw new SessionWorkflowError('INVALID_RESPONSE');
        await persistence.replaceInstallation(saved, installationOnly);
        return response.data;
      });
    },

    login(input: unknown) {
      const credentials = loginSchema.safeParse(input);
      if (!credentials.success) return Promise.reject(new SessionWorkflowError('INVALID_INPUT'));
      return exclusively(async () => {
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
          return publicGeneration(
            (await recover(journal))?.current ??
              (await sendIssuance(journal, false, credentials.data)),
          );
        }
        const descriptor = await readDescriptor('/v1/auth/login/descriptor', { email });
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
        return publicGeneration(await sendIssuance(prepared, true, credentials.data));
      });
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
