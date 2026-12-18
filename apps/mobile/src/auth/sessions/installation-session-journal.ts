import type { SessionCandidates, SessionIssueReceipt } from '@bunny-talks/contracts';
import {
  accessCandidateSchema,
  credentialDescriptorSchema,
  installationTokenSchema,
  loginEmailSchema,
  operationUuidSchema,
  refreshTokenSchema,
  registrationDetailsFields,
  sessionCandidatesSchema,
  sessionIssueReceiptSchema,
  sessionLogoutSchema,
} from '@bunny-talks/validation';

export interface InstallationGeneration {
  readonly access: string;
  readonly refresh: string;
  readonly receipt: SessionIssueReceipt;
}

type PendingIssuance =
  | {
      readonly kind: 'login';
      readonly email: string;
      readonly candidates: SessionCandidates;
      readonly credentialSalt: string;
    }
  | { readonly kind: 'renew'; readonly candidates: SessionCandidates };

export type InstallationJournal =
  | { readonly state: 'signed-out' }
  | {
      readonly state: 'installation';
      readonly installation: string;
      readonly current?: InstallationGeneration;
      readonly pending?: PendingIssuance;
      readonly registration?: {
        readonly email: string;
        readonly prepared?: {
          readonly operationId: string;
          readonly credentialSalt: string;
          readonly details?: {
            readonly version: 1;
            readonly birthDate: string;
            readonly termsVersion: string;
          };
        };
      };
    }
  | {
      readonly state: 'logout';
      readonly installation: string;
      readonly refresh: string;
      readonly generation: number;
      readonly operationId: string;
    };

// All fields are ASCII by grammar, including the normalized HTTPS origin.
const maxInstallationJournalBytes = 1800;

export function pendingRegistration(
  journal: Extract<InstallationJournal, { state: 'installation' }>,
) {
  if (!journal.registration) return;
  const { email, prepared } = journal.registration;
  const pending = { status: 'registration-pending', email } as const;
  if (!prepared) return { ...pending, stage: 'email-proof' } as const;
  return {
    ...pending,
    stage: prepared.details ? 'prepared' : 'historical',
    preparationId: prepared.operationId,
  } as const;
}

export function operationId(token: string): string {
  return token.split('.')[1]!;
}

export function encodeInstallationJournal(origin: string, journal: InstallationJournal) {
  return JSON.stringify({ format: 'installation-journal-v1', origin, journal });
}

export function decodeInstallationJournal(
  raw: string,
  origin: string,
): InstallationJournal | undefined {
  if (raw.length > maxInstallationJournalBytes || /[^\x20-\x7e]/.test(raw)) return;
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return;
  }
  if (value === null || typeof value !== 'object') return;
  const envelope = value as { format?: unknown; origin?: unknown; journal?: unknown };
  if (
    envelope.format !== 'installation-journal-v1' ||
    envelope.origin !== origin ||
    !envelope.journal ||
    typeof envelope.journal !== 'object'
  )
    return;
  const journal = envelope.journal as InstallationJournal;
  let checked: InstallationJournal;
  switch (journal.state) {
    case 'signed-out':
      checked = { state: 'signed-out' };
      break;
    case 'logout': {
      const { installation, refresh, generation, operationId } = journal;
      if (
        !sessionLogoutSchema.safeParse({ installation, refresh, generation, operationId }).success
      )
        return;
      checked = { state: 'logout', installation, refresh, generation, operationId };
      break;
    }
    case 'installation': {
      if (!installationTokenSchema.safeParse(journal.installation).success) return;
      const { current, pending, registration } = journal;
      let generation: InstallationGeneration | undefined;
      let operation: PendingIssuance | undefined;
      if (current !== undefined) {
        if (
          !current ||
          !accessCandidateSchema.safeParse(current.access).success ||
          !refreshTokenSchema.safeParse(current.refresh).success
        )
          return;
        const receipt = sessionIssueReceiptSchema.safeParse(current.receipt);
        if (
          !receipt.success ||
          operationId(current.access) !== receipt.data.operationId ||
          operationId(current.refresh) !== receipt.data.operationId ||
          current.access.slice(-43) === current.refresh.slice(-43)
        )
          return;
        generation = {
          access: current.access,
          refresh: current.refresh,
          receipt: receipt.data,
        };
      }
      if (pending !== undefined) {
        if (!pending) return;
        const candidates = sessionCandidatesSchema.safeParse(pending.candidates);
        if (
          !candidates.success ||
          operationId(candidates.data.access) === generation?.receipt.operationId
        )
          return;
        if (pending.kind === 'login' && loginEmailSchema.safeParse(pending.email).success) {
          const { credentialSalt } = pending;
          if (!credentialDescriptorSchema.shape.salt.safeParse(credentialSalt).success) return;
          operation = {
            kind: 'login',
            email: pending.email,
            candidates: candidates.data,
            credentialSalt,
          };
        } else if (pending.kind === 'renew' && generation) {
          operation = { kind: 'renew', candidates: candidates.data };
        } else return;
      }
      let enrollment: typeof registration;
      if (registration !== undefined) {
        if (
          !registration ||
          current ||
          pending ||
          !loginEmailSchema.safeParse(registration.email).success
        )
          return;
        const { email, prepared } = registration;
        if (
          prepared !== undefined &&
          (!prepared ||
            !operationUuidSchema.safeParse(prepared.operationId).success ||
            !credentialDescriptorSchema.shape.salt.safeParse(prepared.credentialSalt).success)
        )
          return;
        const details = prepared?.details;
        if (
          details !== undefined &&
          (!details ||
            details.version !== 1 ||
            !registrationDetailsFields.birthDate.safeParse(details.birthDate).success ||
            !registrationDetailsFields.termsVersion.safeParse(details.termsVersion).success)
        )
          return;
        enrollment = {
          email,
          ...(prepared
            ? {
                prepared: {
                  operationId: prepared.operationId,
                  credentialSalt: prepared.credentialSalt,
                  ...(details
                    ? {
                        details: {
                          version: 1 as const,
                          birthDate: details.birthDate,
                          termsVersion: details.termsVersion,
                        },
                      }
                    : {}),
                },
              }
            : {}),
        };
      }
      checked = {
        state: 'installation',
        installation: journal.installation,
        ...(generation ? { current: generation } : {}),
        ...(operation ? { pending: operation } : {}),
        ...(enrollment ? { registration: enrollment } : {}),
      };
      break;
    }
    default:
      return;
  }
  return encodeInstallationJournal(origin, checked) === raw ? checked : undefined;
}
