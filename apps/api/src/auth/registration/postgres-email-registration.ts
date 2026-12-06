import { randomUUID, timingSafeEqual } from 'node:crypto';
import { canonicalizeLoginEmail } from '@bunny-talks/validation';
import type { EmailRegistration, PrismaClient } from '../../../generated/prisma/client.js';
import { Prisma } from '../../../generated/prisma/client.js';
import { lockBudgetAllocations } from '../../shared/database/postgres-budget.js';
import { recordDatabaseFailure } from '../../shared/observability/diagnostics.js';
import { recordAdmission } from '../../shared/observability/http-diagnostics.js';
import { createPasswordVerifier, PasswordVerifierError } from '../password-verifier.js';
import { generateOpaqueToken, parseOpaqueToken } from '../sessions/session-token.js';
import type { PostgresRegistrationLimits } from './postgres-registration-limits.js';
import type { PasswordBlocklist } from './registration-policy.js';
import { checkRegistrationPassword, RegistrationError } from './registration-policy.js';

/** Only this trusted port receives the raw proof; never include it in a client response. */
export interface RegistrationEmailTransport {
  checkAvailability?(): Promise<void>;
  submitVerification(
    message: Readonly<{ to: string; token: string; expiresAt: Date }>,
  ): Promise<void>;
}

export class SmtpNotSubmittedError extends RegistrationError {
  public constructor() {
    super('DELIVERY_UNAVAILABLE');
  }
}

interface RegistrationReceipt {
  readonly status: 'account-created';
  readonly accountId: string;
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

function receipt(row: EmailRegistration): RegistrationReceipt | null {
  return row.completedAt !== null && row.accountId !== null
    ? { status: 'account-created', accountId: row.accountId }
    : null;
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
    private readonly blocklist?: PasswordBlocklist,
    private readonly clock: () => Date = () => new Date(),
    private readonly limits?: PostgresRegistrationLimits,
  ) {}

  private now() {
    const now = new Date(this.clock().getTime());
    if (!Number.isFinite(now.getTime())) throw new RegistrationError('INVALID_REQUEST');
    return now;
  }

  public async requestVerification(
    address: unknown,
    requestLeaseId?: string,
  ): Promise<{ status: 'verification-requested' }> {
    const identity = email(address);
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
                      ("id", "canonical", "display", "tokenHash", "createdAt", "expiresAt", "submissionState")
                    SELECT ${data.id}::uuid, ${data.canonical}, ${data.display}, ${data.tokenHash},
                      ${data.createdAt}, ${data.expiresAt}, ${data.submissionState} FROM live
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

  /** A consumed proof only retrieves its historical receipt; it never authenticates a session. */
  public async finalize(input: unknown, source?: string): Promise<RegistrationReceipt> {
    if (typeof input !== 'object' || input === null || Array.isArray(input))
      throw new RegistrationError('INVALID_REQUEST');
    const request = input as Record<string, unknown>;
    if (
      Object.keys(request).length !== 3 ||
      !Object.hasOwn(request, 'email') ||
      !Object.hasOwn(request, 'token') ||
      !Object.hasOwn(request, 'password') ||
      typeof request.password !== 'string'
    )
      throw new RegistrationError('INVALID_REQUEST');
    const identity = email(request.email);
    let parsed;
    try {
      parsed = proof(request.token);
    } catch (error) {
      if (source !== undefined) await this.limits?.source('complete', source);
      throw error;
    }
    const reservation: { lease?: Awaited<ReturnType<PostgresRegistrationLimits['acquire']>> } = {};
    try {
      const row = await this.readProof(parsed.id);
      let before: EmailRegistration;
      try {
        before = requireProof(row, parsed.hash, identity.canonical);
      } catch (error) {
        if (source !== undefined) await this.limits?.source('complete', source, parsed.id);
        throw error;
      }
      const previous = receipt(before);
      if (source !== undefined)
        await this.limits?.source(previous ? 'receipt' : 'complete', source, parsed.id);
      if (previous) return previous;
      this.requireUnexpired(before);
      const policy = await this.limits?.acquire('policy');
      try {
        await checkRegistrationPassword(request.password, this.blocklist);
      } finally {
        await policy?.release();
      }
      // Never hold a database transaction or row lock during Argon2id or adapter I/O.
      const limits = this.limits;
      const verifier = await createPasswordVerifier(
        request.password,
        limits
          ? async () => {
              reservation.lease = await limits.acquire('complete');
              return reservation.lease.expiresAt;
            }
          : undefined,
      );
      return await this.client.$transaction<RegistrationReceipt>(
        async (tx: Prisma.TransactionClient) => {
          await tx.$queryRaw`SELECT set_config('lock_timeout', '1000ms', true), set_config('statement_timeout', '3000ms', true)`;
          await tx.$queryRaw`SELECT "id" FROM "EmailRegistration" WHERE "id" = ${parsed.id}::uuid FOR UPDATE`;
          const current = requireProof(
            await tx.emailRegistration.findUnique({ where: { id: parsed.id } }),
            parsed.hash,
            identity.canonical,
          );
          const existing = receipt(current);
          if (existing) return existing;
          if (reservation.lease) {
            const rows = await tx.$queryRaw<{ id: string }[]>`
              ${liveRegistrationLease(reservation.lease.id, 'complete')} SELECT "id" FROM live
            `;
            if (rows.length === 0) throw new RegistrationError('RATE_LIMITED');
          }
          const now = this.requireUnexpired(current);
          // The unique index is authoritative even when other proofs finalize concurrently.
          if (await tx.emailIdentity.findUnique({ where: { canonical: identity.canonical } }))
            throw new RegistrationError('EMAIL_UNAVAILABLE');
          const accountId = randomUUID();
          await tx.account.create({ data: { id: accountId } });
          // The conflict target identifies only the canonical email index. Other failures propagate.
          const inserted = await tx.$queryRaw<
            { accountId: string }[]
          >`INSERT INTO "EmailIdentity" ("accountId", "canonical", "display", "verifiedAt") VALUES (${accountId}, ${current.canonical}, ${current.display}, ${now}) ON CONFLICT ("canonical") DO NOTHING RETURNING "accountId"`;
          if (inserted.length === 0) throw new RegistrationError('EMAIL_UNAVAILABLE');
          await tx.passwordCredential.create({ data: { accountId, verifier } });
          await tx.emailRegistration.update({
            where: { id: current.id },
            data: { accountId, completedAt: now },
          });
          return { status: 'account-created', accountId };
        },
        { isolationLevel: 'ReadCommitted', maxWait: 2000, timeout: 5000 },
      );
    } catch (error) {
      if (error instanceof RegistrationError || error instanceof PasswordVerifierError) throw error;
      recordDatabaseFailure(error);
      // Never infer rollback from a driver or commit error. Retry the same proof.
      throw new RegistrationError('OUTCOME_UNKNOWN');
    } finally {
      parsed.hash.fill(0);
      await reservation.lease?.release();
    }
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
