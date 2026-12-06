import { randomBytes, randomUUID } from 'node:crypto';
import type { PrismaClient } from '../../generated/prisma/client.js';
import { parseSessionToken } from '../../src/auth/sessions/session-token.js';

export function legacySessionToken() {
  const id = randomUUID();
  const token = `s1.${id}.${randomBytes(32).toString('base64url')}`;
  return { token, ...parseSessionToken(token) };
}

/** Seeds a previously issued Bearer to exercise historical verification and its restrictive links. */
export async function legacySessionFixture(
  client: PrismaClient,
  accountId: string,
  deviceId?: string,
  now = new Date(),
  absoluteMs = 30 * 86_400_000,
  idleTimeoutMs: number | null = 7 * 86_400_000,
) {
  const { token, id, hash } = legacySessionToken();
  try {
    const device = deviceId
      ? await client.device.findUniqueOrThrow({
          where: { accountId_id: { accountId, id: deviceId } },
        })
      : await client.device.create({ data: { id: randomUUID(), accountId } });
    const row = await client.session.create({
      data: {
        id,
        accountId,
        deviceId: device.id,
        tokenHash: Uint8Array.from(hash),
        createdAt: now,
        lastSeenAt: now,
        expiresAt: new Date(now.getTime() + absoluteMs),
        idleTimeoutMs,
      },
    });
    return {
      token,
      session: {
        ...row,
        deviceState: device.authorizedAt ? ('authorized' as const) : ('pending' as const),
      },
    };
  } finally {
    hash.fill(0);
  }
}
