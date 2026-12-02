import { ed25519, x25519 } from '@noble/curves/ed25519.js';
import { CryptoError } from '@bunny-talks/crypto-core';

/** Raw keys in the algorithms used by the V1 recovery payload. No device registration state. */
export interface IdentityKeyPairsV1 {
  readonly dhPublicKey: Uint8Array;
  readonly dhPrivateKey: Uint8Array;
  readonly signingPublicKey: Uint8Array;
  readonly signingPrivateKey: Uint8Array;
}

function isRawKey(key: Uint8Array): boolean {
  return key instanceof Uint8Array && key.length === 32;
}

/** Checks X25519 and Ed25519 pair consistency. The caller retains custody of input bytes. */
export function validateIdentityKeyPairs(keys: IdentityKeyPairsV1): void {
  const { dhPublicKey, dhPrivateKey, signingPublicKey, signingPrivateKey } = keys;
  if (
    !isRawKey(dhPublicKey) ||
    !isRawKey(dhPrivateKey) ||
    !isRawKey(signingPublicKey) ||
    !isRawKey(signingPrivateKey)
  ) {
    throw new CryptoError('INVALID_INPUT', 'Invalid exported identity');
  }
  let derivedDh: Uint8Array | undefined;
  let derivedSigning: Uint8Array | undefined;
  let difference = 0;
  try {
    derivedDh = x25519.getPublicKey(dhPrivateKey);
    derivedSigning = ed25519.getPublicKey(signingPrivateKey);
    // Fixed work at source level; JavaScript cannot guarantee constant time.
    for (let i = 0; i < 32; i++) {
      difference |= dhPublicKey[i]! ^ derivedDh[i]!;
      difference |= signingPublicKey[i]! ^ derivedSigning[i]!;
    }
  } catch {
    throw new CryptoError('UNKNOWN', 'Identity validation failed');
  } finally {
    derivedDh?.fill(0);
    derivedSigning?.fill(0);
  }
  if (difference !== 0) throw new CryptoError('INVALID_INPUT', 'Invalid exported identity');
}
