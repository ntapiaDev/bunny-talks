import { sha256 } from '@noble/hashes/sha2.js';
import { decodeFixedBase64Url, encodeBase64Url } from '@bunny-talks/crypto-backup/base64url';
import { credentialDescriptorSchema } from '@bunny-talks/validation';

export function descriptorForSalt(salt: string) {
  return credentialDescriptorSchema.parse({ version: 1, profile: 'argon2id-64m-t3-p4-v19', salt });
}

/** The caller owns the installation token; hashing only the 32 random bytes matches registration. */
export function installationCommitment(installation: string): string {
  const bytes = decodeFixedBase64Url(installation.split('.')[2], 32);
  if (!bytes) throw new Error('Invalid installation proof');
  try {
    return encodeBase64Url(sha256(bytes));
  } finally {
    bytes.fill(0);
  }
}
