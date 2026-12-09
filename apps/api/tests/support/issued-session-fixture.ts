import { randomBytes, randomUUID } from 'node:crypto';
import type { PrismaClient } from '../../generated/prisma/client.js';
import { issueAfterPassword } from '../../src/auth/sessions/postgres-session-issuance.js';
import { withSessionAccountLock } from '../../src/auth/sessions/postgres-session-lock.js';
import { installationCandidates } from './login-fixture.js';

/** Fixture issues real rotating tokens after the test has established account authority. */
export async function issuedSessionFixture(
  client: PrismaClient,
  accountId: string,
  now = new Date(),
  options: { absoluteMs?: number; idleSeconds?: number } = {},
) {
  const input = installationCandidates();
  input.candidates.preparedAt = now.getTime();
  const receipt = await withSessionAccountLock(client, accountId, (tx, epoch) =>
    issueAfterPassword(tx, accountId, epoch, now, input),
  );
  const session = await client.session.update({
    where: { id: receipt.session.sessionId },
    data: {
      ...(options.absoluteMs === undefined
        ? {}
        : { expiresAt: new Date(now.getTime() + options.absoluteMs) }),
      ...(options.idleSeconds === undefined ? {} : { idleTimeoutSeconds: options.idleSeconds }),
    },
  });
  return {
    token: input.candidates.access,
    input,
    receipt,
    session: { ...session, deviceState: receipt.session.deviceState },
  };
}

/** Seeds installation fields when the test only needs stored devices, without bearer issuance. */
export function deviceProofFixture(pendingUntil: Date) {
  return { installationId: randomUUID(), installationHash: randomBytes(32), pendingUntil };
}
