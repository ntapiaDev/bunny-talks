import { Buffer } from 'node:buffer';
import { randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import type { RegistrationPrepare, RegistrationReceiptInput } from '@bunny-talks/validation';
import {
  canonicalizeLoginEmail,
  registrationAgeStatus,
  registrationCompleteSchema,
  registrationPrepareSchema,
  registrationReceiptSchema,
  registrationRequestSchema,
  syntheticRegistrationTermsVersion,
} from '@bunny-talks/validation';
import type { EmailRegistration, PrismaClient } from '../../../generated/prisma/client.js';
import { Prisma } from '../../../generated/prisma/client.js';
import { lockBudgetAllocations } from '../../shared/database/postgres-budget.js';
import { recordDatabaseFailure } from '../../shared/observability/diagnostics.js';
import { recordAdmission } from '../../shared/observability/http-diagnostics.js';
import { credentialFields, sameCredentialDescriptor } from '../credential-v1.js';
import { createCredentialVerifier, PasswordVerifierError } from '../password-verifier.js';
import { pendingMs } from '../sessions/session-lifecycle.js';
import { generateOpaqueToken, parseOpaqueToken } from '../sessions/session-token.js';
import type { PostgresRegistrationLimits } from './postgres-registration-limits.js';
import { RegistrationError } from './registration-error.js';

/** Only this trusted port receives the raw proof; never include it in a client response. */
export interface RegistrationEmailTransport {
  checkAvailability?(): Promise<void>;
  submitVerification(
    message: Readonly<{ to: string; token: string; expiresAt: Date; language?: 'fr' | 'en' }>,
  ): Promise<void>;
}

export class SmtpNotSubmittedError extends RegistrationError {
  public constructor() {
    super('DELIVERY_UNAVAILABLE');
  }
}

function email(value: unknown) {
  try {
    return canonicalizeLoginEmail(value);
  } catch {
    throw new RegistrationError('INVALID_EMAIL');
  }
}

function proof(value: unknown) {
  try {
    return parseOpaqueToken(value, 'e1');
  } catch {
    throw new RegistrationError('INVALID_PROOF');
  }
}

function requireProof(row: EmailRegistration | null, hash: Uint8Array, canonical: string) {
  if (
    !row ||
    row.submissionState === 'not_submitted' ||
    row.canonical !== canonical ||
    row.tokenHash.length !== hash.length ||
    !timingSafeEqual(row.tokenHash, hash)
  )
    throw new RegistrationError('INVALID_PROOF');
  return row;
}

function registrationDescriptor(salt: Uint8Array) {
  return {
    version: 1 as const,
    profile: 'argon2id-64m-t3-p4-v19' as const,
    salt: Buffer.from(salt).toString('base64url'),
  };
}

function liveRegistrationLease(id: string, kind: 'request' | 'complete') {
  return Prisma.sql`
    WITH held AS MATERIALIZED (
      SELECT "id", "expiresAt" FROM "RegistrationLease"
      WHERE "id" = ${id}::uuid AND "kind" = ${kind} FOR UPDATE
    ), live AS (
      SELECT "id" FROM held WHERE "expiresAt" > clock_timestamp()
    )
  `;
}

/** Internal service. No arbitrary account IDs, verification flags, PHCs or mutation callbacks. */
export class PostgresEmailRegistration {
  private proofReads = 0;
  public constructor(
    private readonly client: PrismaClient,
    private readonly transport?: RegistrationEmailTransport,
    private readonly clock: () => Date = () => new Date(),
    private readonly limits?: PostgresRegistrationLimits,
  ) {}

  private now() {
    const now = new Date(this.clock().getTime());
    if (!Number.isFinite(now.getTime())) throw new RegistrationError('INVALID_REQUEST');
    return now;
  }

  public async requestVerification(
    value: unknown,
    requestLeaseId?: string,
  ): Promise<{ status: 'verification-requested' }> {
    const parsed = registrationRequestSchema.safeParse(value);
    if (!parsed.success) throw new RegistrationError('INVALID_REQUEST');
    const input = parsed.data;
    const identity = email(input.email);
    const commitment = Buffer.from(input.installationCommitment, 'base64url');
    if (!this.transport) throw new RegistrationError('DELIVERY_UNAVAILABLE');
    const now = this.now();
    const expiresAt = new Date(now.getTime() + 1800000);
    let token;
    try {
      token = generateOpaqueToken('e1');
    } catch {
      throw new RegistrationError('OUTCOME_UNKNOWN');
    }
    try {
      let reservation: Date | undefined;
      try {
        const data = {
          id: token.id,
          ...identity,
          tokenHash: Uint8Array.from(token.hash),
          createdAt: now,
          expiresAt,
          submissionState: 'submitting',
          installationCommitment: commitment,
        };
        if (this.limits) {
          const limits = this.limits;
          reservation = await limits.transaction(async (tx) => {
            await lockBudgetAllocations(tx, 'RegistrationBudget');
            const eligible =
              !(await tx.emailIdentity.findUnique({ where: { canonical: identity.canonical } })) &&
              !(await tx.emailRegistration.findFirst({
                where: {
                  canonical: identity.canonical,
                  completedAt: null,
                  expiresAt: { gt: now },
                  submissionState: { not: 'not_submitted' },
                },
              }));
            let startedAt: Date | undefined;
            if (eligible && (await limits.admitEmail(tx, identity.canonical))) {
              startedAt = await limits.emailReservation(tx, identity.canonical);
              if (!(await limits.admitIntent(tx))) {
                await limits.returnEmailReservation(tx, identity.canonical, startedAt);
                startedAt = undefined;
              }
            }
            if (requestLeaseId !== undefined) {
              const effect = startedAt
                ? Prisma.sql`
                    INSERT INTO "EmailRegistration"
                      ("id", "canonical", "display", "tokenHash", "createdAt", "expiresAt", "submissionState",
                        "installationCommitment")
                    SELECT ${data.id}::uuid, ${data.canonical}, ${data.display}, ${data.tokenHash},
                      ${data.createdAt}, ${data.expiresAt}, ${data.submissionState}, ${commitment} FROM live
                    RETURNING "id"
                  `
                : Prisma.sql`SELECT "id" FROM live`;
              const rows = await tx.$queryRaw<{ id: string }[]>`
                ${liveRegistrationLease(requestLeaseId, 'request')} ${effect}
              `;
              if (rows.length === 0) throw new RegistrationError('RATE_LIMITED');
            } else if (startedAt) await tx.emailRegistration.create({ data });
            return startedAt;
          });
          if (!reservation) {
            recordAdmission('smtp_suppressed');
            return { status: 'verification-requested' };
          }
        } else await this.client.emailRegistration.create({ data });
      } catch (error) {
        if (error instanceof RegistrationError && error.code === 'RATE_LIMITED') throw error;
        if (!(error instanceof RegistrationError)) recordDatabaseFailure(error);
        throw new RegistrationError('OUTCOME_UNKNOWN');
      }
      recordAdmission('smtp_reserved');
      let state: 'accepted' | 'uncertain' | 'not_submitted';
      try {
        await this.transport.submitVerification({
          to: identity.display,
          token: token.token,
          expiresAt,
          ...(input.emailLanguage ? { language: input.emailLanguage } : {}),
        });
        state = 'accepted';
      } catch (error) {
        state = error instanceof SmtpNotSubmittedError ? 'not_submitted' : 'uncertain';
      }
      try {
        if (state === 'not_submitted' && this.limits && reservation) {
          const limits = this.limits;
          const startedAt = reservation;
          await limits.transaction(async (tx) => {
            await lockBudgetAllocations(tx, 'RegistrationBudget');
            const result = await tx.emailRegistration.updateMany({
              where: { id: token.id, submissionState: 'submitting', completedAt: null },
              data: { submissionState: state },
            });
            if (result.count === 1)
              await limits.returnEmailReservation(tx, identity.canonical, startedAt);
          });
        } else {
          await this.client.emailRegistration.updateMany({
            where: { id: token.id, submissionState: 'submitting' },
            data: { submissionState: state },
          });
        }
      } catch (error) {
        recordDatabaseFailure(error);
        // The persisted submitting state holds the reservation and preserves the proof.
      }
      recordAdmission(
        state === 'accepted'
          ? 'smtp_accepted'
          : state === 'uncertain'
            ? 'smtp_uncertain'
            : 'smtp_not_submitted',
      );
      if (state === 'not_submitted') throw new SmtpNotSubmittedError();
      if (state === 'uncertain') throw new RegistrationError('DELIVERY_UNAVAILABLE');
      // This acknowledges transport acceptance, not delivery to a mailbox.
      return { status: 'verification-requested' };
    } finally {
      token.hash.fill(0);
    }
  }

  public async prepare(value: unknown, source?: string) {
    const parsed = registrationPrepareSchema.safeParse(value);
    if (!parsed.success) throw new RegistrationError('INVALID_REQUEST');
    const input = parsed.data;
    return this.withProof(input, 'prepare', source, async (id, validate, installation) => {
      return this.lockProof(id, async (tx, stored) => {
        const row = validate(stored);
        this.requireUnexpired(row);
        if (row.completedAt) throw new RegistrationError('FINALIZED');
        if (row.descriptorSalt) return registrationDescriptor(row.descriptorSalt);
        const salt = randomBytes(16);
        await tx.emailRegistration.update({
          where: { id },
          data: { descriptorSalt: salt, installationId: installation.id },
        });
        return registrationDescriptor(salt);
      });
    });
  }

  public async finalize(value: unknown, source?: string) {
    const parsed = registrationCompleteSchema.safeParse(value);
    if (!parsed.success) throw new RegistrationError('INVALID_REQUEST');
    const input = parsed.data;
    const requireDetails = (now: Date) => {
      if (registrationAgeStatus(input.birthDate, now.toISOString().slice(0, 10)) !== 'valid')
        throw new RegistrationError('INVALID_REQUEST');
      if (input.termsVersion !== syntheticRegistrationTermsVersion)
        throw new RegistrationError('TERMS_VERSION_OUTDATED');
    };
    return this.withProof(input, 'complete', source, async (id, validate, installation) => {
      const match = (row: EmailRegistration | null) => {
        const current = validate(row);
        this.requireDescriptor(current, input);
        if (current.completedAt) throw new RegistrationError('FINALIZED');
        return current;
      };
      requireDetails(this.requireUnexpired(match(await this.readProof(id))));
      const limits = this.limits;
      let lease: Awaited<ReturnType<PostgresRegistrationLimits['acquire']>> | undefined;
      try {
        const verifier = await createCredentialVerifier(
          input.credentialSecret,
          limits
            ? async () => {
                lease = await limits.acquire('complete');
                return lease.expiresAt;
              }
            : undefined,
        );
        return await this.lockProof(id, async (tx, row) => {
          const current = match(row);
          const now = this.requireUnexpired(current);
          requireDetails(now);
          if (lease) {
            const rows = await tx.$queryRaw<{ id: string }[]>`
              ${liveRegistrationLease(lease.id, 'complete')} SELECT "id" FROM live
            `;
            if (!rows.length) throw new RegistrationError('RATE_LIMITED');
          }
          if (
            await tx.device.findUnique({
              where: { installationId: installation.id },
              select: { id: true },
            })
          )
            throw new RegistrationError('INVALID_PROOF');
          if (await tx.emailIdentity.findUnique({ where: { canonical: current.canonical } }))
            throw new RegistrationError('EMAIL_UNAVAILABLE');
          const accountId = randomUUID();
          await tx.account.create({
            data: {
              id: accountId,
              birthDate: new Date(`${input.birthDate}T00:00:00.000Z`),
              termsVersion: input.termsVersion,
              termsAcceptedAt: now,
            },
          });
          const inserted = await tx.$queryRaw<{ accountId: string }[]>`
            INSERT INTO "EmailIdentity" ("accountId", "canonical", "display", "verifiedAt")
            VALUES (${accountId}, ${current.canonical}, ${current.display}, ${now})
            ON CONFLICT ("canonical") DO NOTHING RETURNING "accountId"
          `;
          if (!inserted.length) throw new RegistrationError('EMAIL_UNAVAILABLE');
          await tx.passwordCredential.create({
            data: { accountId, verifier, ...credentialFields(input.descriptor) },
          });
          const device = await tx.device.create({
            data: {
              accountId,
              id: randomUUID(),
              installationId: installation.id,
              installationHash: Uint8Array.from(installation.hash),
              pendingUntil: new Date(now.getTime() + pendingMs),
            },
          });
          await tx.emailRegistration.update({
            where: { id },
            data: {
              accountId,
              completedAt: now,
              operationId: input.operationId,
              bootstrapDeviceId: device.id,
            },
          });
          return { status: 'account-created' as const, accountId };
        });
      } finally {
        await lease?.release();
      }
    });
  }

  public async readReceipt(value: unknown, source?: string) {
    const parsed = registrationReceiptSchema.safeParse(value);
    if (!parsed.success) throw new RegistrationError('INVALID_REQUEST');
    const input = parsed.data;
    return this.withProof(input, 'receipt', source, (id, validate) =>
      this.lockProof(id, async (_tx, stored) => {
        const row = validate(stored);
        this.requireDescriptor(row, input);
        const now = this.now().getTime();
        if (!row.completedAt) {
          if (now < row.createdAt.getTime()) throw new RegistrationError('INVALID_PROOF');
          return now >= row.expiresAt.getTime()
            ? { status: 'expired' as const }
            : { status: 'missing' as const };
        }
        const elapsed = now - row.completedAt.getTime();
        if (row.operationId !== input.operationId || elapsed < 0 || elapsed >= 24 * 60 * 60_000)
          throw new RegistrationError('INVALID_PROOF');
        return { status: 'account-created' as const };
      }),
    );
  }

  private requireDescriptor(row: EmailRegistration, input: RegistrationReceiptInput) {
    if (
      !row.descriptorSalt ||
      !sameCredentialDescriptor(registrationDescriptor(row.descriptorSalt), input.descriptor)
    )
      throw new RegistrationError('INVALID_PROOF');
  }

  private async withProof<T>(
    input: RegistrationPrepare,
    kind: 'prepare' | 'complete' | 'receipt',
    source: string | undefined,
    work: (
      id: string,
      validate: (row: EmailRegistration | null) => EmailRegistration,
      installation: ReturnType<typeof parseOpaqueToken>,
    ) => Promise<T>,
  ): Promise<T> {
    const canonical = email(input.email).canonical;
    let token: ReturnType<typeof proof> | undefined;
    let installation: ReturnType<typeof parseOpaqueToken> | undefined;
    let commitment: Buffer | undefined;
    try {
      try {
        token = proof(input.token);
        installation = parseOpaqueToken(input.installation, 'i1', (value) => {
          commitment = value;
        });
      } catch {
        if (source !== undefined)
          await this.limits?.source(kind === 'receipt' ? 'complete' : kind, source);
        throw new RegistrationError('INVALID_PROOF');
      }
      if (source !== undefined) await this.limits?.source(kind, source, token.id);
      const { id, hash } = token;
      const verifiedInstallation = installation;
      const suppliedCommitment = commitment!;
      return await work(
        id,
        (row) => {
          const verified = requireProof(row, hash, canonical);
          if (
            verified.installationCommitment.byteLength !== suppliedCommitment.byteLength ||
            !timingSafeEqual(verified.installationCommitment, suppliedCommitment) ||
            (verified.installationId !== null &&
              verified.installationId !== verifiedInstallation.id)
          )
            throw new RegistrationError('INVALID_PROOF');
          return verified;
        },
        installation,
      );
    } catch (error) {
      if (error instanceof RegistrationError || error instanceof PasswordVerifierError) throw error;
      recordDatabaseFailure(error);
      throw new RegistrationError('OUTCOME_UNKNOWN');
    } finally {
      token?.hash.fill(0);
      installation?.hash.fill(0);
      commitment?.fill(0);
    }
  }

  private lockProof<T>(
    id: string,
    work: (tx: Prisma.TransactionClient, row: EmailRegistration | null) => Promise<T>,
  ) {
    return this.client.$transaction(
      async (tx) => {
        await tx.$queryRaw`SELECT set_config('lock_timeout', '1000ms', true), set_config('statement_timeout', '3000ms', true)`;
        await tx.$queryRaw`SELECT "id" FROM "EmailRegistration" WHERE "id" = ${id}::uuid FOR UPDATE`;
        return work(tx, await tx.emailRegistration.findUnique({ where: { id } }));
      },
      { isolationLevel: 'ReadCommitted', maxWait: 2000, timeout: 5000 },
    );
  }

  private async readProof(id: string) {
    // Keep the database slot until the lookup settles, including after an HTTP disconnect.
    if (this.proofReads >= 4) {
      recordAdmission('physical_refused');
      throw new RegistrationError('UNAVAILABLE');
    }
    this.proofReads++;
    try {
      return await this.client.emailRegistration.findUnique({ where: { id } });
    } finally {
      this.proofReads--;
    }
  }

  private requireUnexpired(row: EmailRegistration) {
    const now = this.now();
    if (now < row.createdAt || now >= row.expiresAt) throw new RegistrationError('INVALID_PROOF');
    return now;
  }
}
