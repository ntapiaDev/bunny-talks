import { Buffer } from 'node:buffer';
import { createHash } from 'node:crypto';
import type { PasswordChange } from '@bunny-talks/validation';

export class ReauthenticationError extends Error {
  public constructor(public readonly code: 'INVALID_GRANT' | 'INVALID_INTENT' | 'OUTCOME_UNKNOWN') {
    super(code);
    this.name = 'ReauthenticationError';
  }
}
export function hashIntent(fields: readonly unknown[]) {
  return createHash('sha256').update(JSON.stringify(fields)).digest();
}

export function passwordChangeFields(change: PasswordChange) {
  const { request, expectedGeneration, expectedPublicationDigest, candidateDigest, descriptor } =
    change;
  const candidate = createHash('sha256')
    .update(Buffer.from(request.publicationBase64Url, 'base64url'))
    .digest('base64url');
  if (candidate !== candidateDigest) throw new ReauthenticationError('INVALID_INTENT');
  return [
    request.operationId,
    request.vaultId,
    request.expected.storageRevision,
    request.expected.credentialRevision,
    expectedGeneration,
    expectedPublicationDigest,
    candidateDigest,
    'client-derived-v1',
    [descriptor.version, descriptor.profile, descriptor.salt],
  ] as const;
}
