interface SessionLifetime {
  readonly tokenHash: Uint8Array | null;
  readonly revokedAt: Date | null;
  readonly createdAt: Date;
  readonly expiresAt: Date;
  readonly lastSeenAt: Date;
  readonly idleTimeoutMs: number | null;
  readonly idleTimeoutSeconds?: number | null;
}

export const inactivitySeconds = 30 * 24 * 60 * 60;
export const accessMs = 10 * 60_000;
export const renewEarlyMs = 2 * 60_000;
export const pendingMs = 24 * 60 * 60_000;
export const pendingLimit = 8;
export const receiptMs = 24 * 60 * 60_000;
export const submissionMs = 15 * 60_000;
export const futureSkewMs = 2 * 60_000;

export function sessionWithinInactivity(row: SessionLifetime, now: Date): boolean {
  const t = now.getTime();
  const idleMs = row.idleTimeoutSeconds == null ? row.idleTimeoutMs : row.idleTimeoutSeconds * 1000;
  return (
    row.tokenHash !== null &&
    row.revokedAt === null &&
    t >= row.createdAt.getTime() &&
    t >= row.lastSeenAt.getTime() &&
    (idleMs === null || t - row.lastSeenAt.getTime() < idleMs)
  );
}

export function sessionIsActive(row: SessionLifetime, now: Date): boolean {
  return sessionWithinInactivity(row, now) && now < row.expiresAt;
}

export function deviceIsUsable(
  device: { revokedAt: Date | null; pendingUntil: Date | null; authorizedAt: Date | null },
  now: Date,
): boolean {
  return (
    device.revokedAt === null &&
    (device.authorizedAt !== null || device.pendingUntil === null || now < device.pendingUntil)
  );
}
