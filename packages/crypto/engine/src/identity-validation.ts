import { toByteArray } from 'base64-js';
import { CryptoError } from '@bunny-talks/crypto-core';
import type { IdentityKeyPairsV1 } from './identity-key-pairs.js';
import { validateIdentityKeyPairs } from './identity-key-pairs.js';

/** Decodes the canonical OpenE2EE representation. The caller owns and clears successful outputs. */
export function decodeExportedIdentityKeyPairs(identity: unknown): IdentityKeyPairsV1 {
  const buffers: Uint8Array[] = [];
  const invalid = new CryptoError('INVALID_INPUT', 'Invalid exported identity');
  const decode = (input: unknown): Uint8Array => {
    // The last Base64 character must have zero padding bits for 32 bytes.
    if (
      typeof input !== 'string' ||
      input.length !== 44 ||
      !/^[A-Za-z0-9+/]{42}[AEIMQUYcgkosw048]=$/u.test(input)
    ) {
      throw invalid;
    }
    const bytes = toByteArray(input);
    buffers.push(bytes);
    if (bytes.length !== 32) throw invalid;
    return bytes;
  };
  try {
    if (typeof identity !== 'object' || identity === null) throw invalid;
    const value = identity as Record<string, unknown>;
    const dhKey = value.dhKey;
    if (typeof dhKey !== 'object' || dhKey === null) throw invalid;
    const dh = dhKey as Record<string, unknown>;
    const dhPublicKey = decode(dh.publicKey);
    const dhPrivateKey = decode(dh.privateKey);
    const signingKey = value.signingKey;
    if (typeof signingKey !== 'object' || signingKey === null) throw invalid;
    const signing = signingKey as Record<string, unknown>;
    return {
      dhPublicKey,
      dhPrivateKey,
      signingPublicKey: decode(signing.publicKey),
      signingPrivateKey: decode(signing.privateKey),
    };
  } catch (error) {
    for (const buffer of buffers) buffer.fill(0);
    if (error === invalid) throw invalid;
    throw new CryptoError('UNKNOWN', 'Identity validation failed');
  }
}

/** Checks key-pair consistency in the OpenE2EE representation. */
export function validateExportedIdentity(identity: unknown): void {
  const keys = decodeExportedIdentityKeyPairs(identity);
  try {
    validateIdentityKeyPairs(keys);
  } finally {
    for (const key of Object.values(keys)) key.fill(0);
  }
}
