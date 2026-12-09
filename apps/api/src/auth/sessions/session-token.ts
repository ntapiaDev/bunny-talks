import { Buffer } from 'node:buffer';
import { createHash, randomBytes, randomUUID } from 'node:crypto';

export class SessionError extends Error {
  public constructor(
    public readonly code:
      'INVALID_INPUT' | 'INVALID_SESSION' | 'CONFLICT' | 'UNAVAILABLE' | 'OUTCOME_UNKNOWN',
  ) {
    super(code);
    this.name = 'SessionError';
  }
}

export const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

export function generateDeviceId(): string {
  try {
    return randomUUID();
  } catch {
    throw new SessionError('UNAVAILABLE');
  }
}

export function parseSessionToken(value: unknown) {
  return parseOpaqueToken(value, 'a1');
}
export type ParsedSessionToken = ReturnType<typeof parseSessionToken>;

export function parseOpaqueToken(
  value: unknown,
  expectedVersion: 'a1' | 'r1' | 'e1' | 'f1' | 'i1',
  installationCommitment?: (commitment: Buffer) => void,
): { id: string; hash: Buffer } {
  if (typeof value !== 'string' || value.length !== 83) throw new SessionError('INVALID_SESSION');
  const [version, id, secret] = value.split('.');
  if (
    version !== expectedVersion ||
    !id ||
    !uuidPattern.test(id) ||
    !secret ||
    !/^[A-Za-z0-9_-]{43}$/.test(secret)
  )
    throw new SessionError('INVALID_SESSION');
  const bytes = Buffer.from(secret, 'base64url');
  try {
    if (bytes.length !== 32 || bytes.toString('base64url') !== secret)
      throw new SessionError('INVALID_SESSION');
    if (expectedVersion === 'i1' && installationCommitment)
      installationCommitment(createHash('sha256').update(bytes).digest());
    const digest = createHash('sha256');
    if (expectedVersion === 'a1' || expectedVersion === 'f1' || expectedVersion === 'i1')
      digest.update(expectedVersion + '\0');
    return { id, hash: digest.update(bytes).digest() };
  } finally {
    bytes.fill(0);
  }
}

export function generateOpaqueToken(
  version: 'r1' | 'e1',
  id?: string,
): {
  id: string;
  token: string;
  hash: Buffer<ArrayBuffer>;
} {
  let bytes: Buffer | undefined;
  try {
    const identifier = id ?? randomUUID();
    bytes = randomBytes(32);
    return {
      id: identifier,
      token: `${version}.${identifier}.${bytes.toString('base64url')}`,
      hash: createHash('sha256').update(bytes).digest(),
    };
  } catch {
    throw new SessionError('UNAVAILABLE');
  } finally {
    bytes?.fill(0);
  }
}
