import type {
  CredentialDescriptor,
  RegistrationComplete,
  RegistrationPrepare,
  RegistrationReceiptInput,
  RegistrationRequest,
} from '@bunny-talks/validation';
import {
  canonicalizeLoginEmail,
  registrationAgeStatus,
  registrationCompleteInputSchema,
  registrationCompleteResponseSchema,
  registrationProofInputSchema,
  registrationReceiptResponseSchema,
  registrationRequestInputSchema,
  registrationRequestResponseSchema,
  registrationRetryInputSchema,
} from '@bunny-talks/validation';
import { hasHttpPublicCode, isHttpRequestNotSent } from '../shared/http/application-http';
import { descriptorForSalt, installationCommitment } from './credential';
import type { RegistrationPasswordApproval } from './password-check';
import { acceptsNewPassword } from './password-policy';
import type { InstallationJournal } from './sessions/installation-session-journal';
import type { createSessionPersistence } from './sessions/session-persistence';
import { SessionWorkflowError } from './sessions/session-workflow-error';

type Installation = Extract<InstallationJournal, { state: 'installation' }>;
type Enrollment = Installation & { registration: NonNullable<Installation['registration']> };
export type RegistrationRequestInput = ReturnType<typeof registrationRequestInputSchema.parse>;
export type RegistrationProofInput = ReturnType<typeof registrationProofInputSchema.parse>;
export type RegistrationCompleteInput = ReturnType<typeof registrationCompleteInputSchema.parse>;
export type RegistrationRetryInput = ReturnType<typeof registrationRetryInputSchema.parse>;
function installationOnly({ installation }: Installation): Installation {
  return { state: 'installation', installation };
}

export function createRegistrationWorkflow({
  exclusively,
  persistence,
  post,
  readDescriptor,
  createInstallation,
  uuid,
  now,
  deriveCredential,
}: {
  exclusively<T>(work: () => Promise<T>): Promise<T>;
  persistence: ReturnType<typeof createSessionPersistence>;
  post(path: string, body: unknown, status: 200 | 202, uniqueJsonKeys: true): Promise<unknown>;
  readDescriptor(path: string, body: unknown): Promise<CredentialDescriptor>;
  createInstallation(): string;
  uuid(): string;
  now(): number;
  deriveCredential(password: string, descriptor: CredentialDescriptor): Promise<string>;
}) {
  async function loadEnrollment(): Promise<Enrollment> {
    const journal = await persistence.readInstallation();
    if (journal?.state !== 'installation' || !journal.registration)
      throw new SessionWorkflowError('REGISTRATION_PENDING');
    return { ...journal, registration: journal.registration };
  }

  async function readReceipt(journal: Enrollment, token: string) {
    const prepared = journal.registration.prepared;
    if (!prepared) throw new SessionWorkflowError('REGISTRATION_PENDING');
    const response = registrationReceiptResponseSchema.safeParse(
      await post(
        '/v1/auth/registration/receipt',
        {
          email: journal.registration.email,
          installation: journal.installation,
          token,
          operationId: prepared.operationId,
          descriptor: descriptorForSalt(prepared.credentialSalt),
        } satisfies RegistrationReceiptInput,
        200,
        true,
      ),
    );
    if (!response.success) throw new SessionWorkflowError('INVALID_RESPONSE');
    if (response.data.status === 'missing')
      return { status: 'missing', preparationId: prepared.operationId } as const;
    await persistence.replaceInstallation(journal, installationOnly(journal));
    return { status: response.data.status };
  }

  async function complete(
    { token, password }: RegistrationRetryInput,
    approval: RegistrationPasswordApproval,
    journal: Enrollment,
    details: NonNullable<NonNullable<Enrollment['registration']['prepared']>['details']>,
  ) {
    const existing = journal.registration.prepared;
    if (
      registrationAgeStatus(details.birthDate, new Date(now()).toISOString().slice(0, 10)) !==
        'valid' ||
      !acceptsNewPassword(password)
    )
      throw new SessionWorkflowError('INVALID_INPUT');
    const approved = () => approval.approved(password);
    if (!approved()) {
      const result = await approval.authorize(password);
      if (result === 'compromised') throw new SessionWorkflowError('PASSWORD_COMPROMISED');
      if (result === 'unavailable') throw new SessionWorkflowError('PASSWORD_CHECK_UNAVAILABLE');
    }
    if (!approved()) throw new SessionWorkflowError('PASSWORD_CHECK_REQUIRED');
    const {
      installation,
      registration: { email },
    } = journal;
    const verification = { email, installation, token } satisfies RegistrationPrepare;
    const descriptor = existing
      ? descriptorForSalt(existing.credentialSalt)
      : await readDescriptor('/v1/auth/registration/prepare', verification);
    if (!existing && !approved()) throw new SessionWorkflowError('PASSWORD_CHECK_REQUIRED');
    const credentialSecret = await deriveCredential(password, descriptor);
    if (!approved()) throw new SessionWorkflowError('PASSWORD_CHECK_REQUIRED');
    const operationId = existing?.operationId ?? uuid();
    const saved: Enrollment = existing
      ? journal
      : {
          ...journal,
          registration: {
            email,
            prepared: { operationId, credentialSalt: descriptor.salt, details },
          },
        };
    if (!existing) await persistence.replaceInstallation(journal, saved);
    if (!approved()) {
      if (!existing) await persistence.replaceInstallation(saved, journal);
      throw new SessionWorkflowError('PASSWORD_CHECK_REQUIRED');
    }
    let body: unknown;
    try {
      body = await post(
        '/v1/auth/registration/complete',
        {
          ...verification,
          operationId,
          descriptor,
          credentialSecret,
          birthDate: details.birthDate,
          termsVersion: details.termsVersion,
        } satisfies RegistrationComplete,
        200,
        true,
      );
    } catch (error) {
      // A refused replay cannot settle the earlier submission.
      const termsRefused = hasHttpPublicCode(error, 'TERMS_VERSION_OUTDATED');
      if (
        !existing &&
        (isHttpRequestNotSent(error) ||
          termsRefused ||
          hasHttpPublicCode(
            error,
            'BAD_REQUEST',
            'INVALID_VERIFICATION',
            'PAYLOAD_TOO_LARGE',
            'UNSUPPORTED_MEDIA_TYPE',
            'TOO_MANY_REQUESTS',
          ))
      ) {
        try {
          await persistence.replaceInstallation(saved, journal);
        } catch (cause) {
          if (termsRefused) throw new SessionWorkflowError('TERMS_VERSION_OUTDATED', { cause });
          throw cause;
        }
      }
      if (termsRefused) throw new SessionWorkflowError('TERMS_VERSION_OUTDATED');
      throw error;
    }
    const response = registrationCompleteResponseSchema.safeParse(body);
    if (!response.success) throw new SessionWorkflowError('INVALID_RESPONSE');
    await persistence.replaceInstallation(saved, installationOnly(journal));
    return response.data;
  }

  return {
    requestRegistration(value: unknown) {
      return exclusively(async () => {
        const parsed = registrationRequestInputSchema.safeParse(value);
        if (!parsed.success) throw new SessionWorkflowError('INVALID_INPUT');
        const { email: address, emailLanguage } = parsed.data;
        const { canonical: email } = canonicalizeLoginEmail(address);
        const previous = await persistence.readInstallation();
        if (
          previous?.state === 'logout' ||
          (previous?.state === 'installation' &&
            (previous.current || previous.pending || previous.registration?.prepared))
        )
          throw new SessionWorkflowError('REGISTRATION_PENDING');
        const installation =
          previous?.state === 'installation' ? previous.installation : createInstallation();
        if (previous?.state !== 'installation' || previous.registration?.email !== email)
          await persistence.replaceInstallation(previous, {
            state: 'installation',
            installation,
            registration: { email },
          });
        const response = registrationRequestResponseSchema.safeParse(
          await post(
            '/v1/auth/registration/request',
            {
              email: address,
              installationCommitment: installationCommitment(installation),
              ...(emailLanguage ? { emailLanguage } : {}),
            } satisfies RegistrationRequest,
            202,
            true,
          ),
        );
        if (!response.success) throw new SessionWorkflowError('INVALID_RESPONSE');
        return { ...response.data, email };
      });
    },
    abandonRegistration() {
      return exclusively(async () => {
        const journal = await persistence.readInstallation();
        if (
          journal?.state !== 'installation' ||
          !journal.registration ||
          journal.registration.prepared
        )
          throw new SessionWorkflowError('REGISTRATION_PENDING');
        await persistence.replaceInstallation(journal, installationOnly(journal));
      });
    },
    readRegistrationReceipt(value: unknown) {
      return exclusively(async () => {
        const parsed = registrationProofInputSchema.safeParse(value);
        if (!parsed.success) throw new SessionWorkflowError('INVALID_INPUT');
        return readReceipt(await loadEnrollment(), parsed.data.token);
      });
    },
    completeRegistration(value: unknown, approval: RegistrationPasswordApproval) {
      return exclusively(async () => {
        const parsed = registrationCompleteInputSchema.safeParse(value);
        if (!parsed.success) throw new SessionWorkflowError('INVALID_INPUT');
        const journal = await loadEnrollment();
        if (journal.registration.prepared) throw new SessionWorkflowError('REGISTRATION_PENDING');
        const { birthDate, termsVersion } = parsed.data;
        return complete(parsed.data, approval, journal, { version: 1, birthDate, termsVersion });
      });
    },
    retryRegistration(
      value: unknown,
      approval: RegistrationPasswordApproval,
      preparationId?: string,
    ) {
      return exclusively(async () => {
        const parsed = registrationRetryInputSchema.safeParse(value);
        if (!parsed.success) throw new SessionWorkflowError('INVALID_INPUT');
        const journal = await loadEnrollment();
        const prepared = journal.registration.prepared;
        if (!prepared || (preparationId !== undefined && prepared.operationId !== preparationId))
          throw new SessionWorkflowError('REGISTRATION_PENDING');
        if (!prepared.details) throw new SessionWorkflowError('REGISTRATION_HISTORICAL');
        const receipt = await readReceipt(journal, parsed.data.token);
        if (receipt.status !== 'missing') return receipt;
        return complete(parsed.data, approval, journal, prepared.details);
      });
    },
  };
}
