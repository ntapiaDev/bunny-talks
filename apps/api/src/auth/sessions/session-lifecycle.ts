interface SessionLifetime {
  readonly revokedAt: Date | null;
  readonly createdAt: Date;
  readonly expiresAt: Date;
  readonly lastSeenAt: Date;
  readonly idleTimeoutSeconds: number;
}

export const inactivitySeconds = 30 * 24 * 60 * 60;
export const accessMs = 30 * 60_000;
export const renewEarlyMs = 2 * 60_000;
export const pendingMs = 24 * 60 * 60_000;
export const pendingLimit = 8;
export const logoutReceiptMs = 24 * 60 * 60_000;
export const submissionMs = 15 * 60_000;
export const futureSkewMs = 2 * 60_000;

export function sessionWithinInactivity(row: SessionLifetime, now: Date): boolean {
  const t = now.getTime();
  return (
    row.revokedAt === null &&
    t >= row.createdAt.getTime() &&
    t >= row.lastSeenAt.getTime() &&
    t - row.lastSeenAt.getTime() < row.idleTimeoutSeconds * 1000
  );
}

export function sessionIsActive(row: SessionLifetime, now: Date): boolean {
  return sessionWithinInactivity(row, now) && now < row.expiresAt;
}

export function deviceIsUsable(
  device: { revokedAt: Date | null; pendingUntil: Date; authorizedAt: Date | null },
  now: Date,
): boolean {
  return device.revokedAt === null && (device.authorizedAt !== null || now < device.pendingUntil);
}
