import { MAX_REGISTRATION_ID, MIN_REGISTRATION_ID } from '@open-e2ee/signal-protocol-sdk';
import type { IdentityKeyPair } from '@open-e2ee/signal-protocol-sdk/keys';
import type { ExpoSignalProtocolStore } from '@open-e2ee/signal-protocol-sdk/local/store/expo';
import type { NodeSignalProtocolStore } from '@open-e2ee/signal-protocol-sdk/local/store/node';
import type { ReactNativeSignalProtocolStore } from '@open-e2ee/signal-protocol-sdk/local/store/react-native';
import { fromByteArray } from 'base64-js';
import { CryptoError } from '@bunny-talks/crypto-core';
import type { IdentityKeyPairsV1 } from './identity-key-pairs.js';
import { validateExportedIdentity } from './identity-validation.js';

export type SqliteIdentityStore =
  ExpoSignalProtocolStore | NodeSignalProtocolStore | ReactNativeSignalProtocolStore;

/** Prepare a coherent identity for an import; this function never writes to a store. */
export function prepareImportedIdentity(
  identity: unknown,
  registrationId: number,
): IdentityKeyPair {
  if (
    !Number.isSafeInteger(registrationId) ||
    registrationId < MIN_REGISTRATION_ID ||
    registrationId > MAX_REGISTRATION_ID
  ) {
    throw new CryptoError('INVALID_INPUT', 'Invalid registration ID');
  }

  // Snapshot first: validate exactly the values returned, even for accessor inputs.
  let snapshot: unknown;
  try {
    if (typeof identity !== 'object' || identity === null) throw new Error();
    const value = identity as Record<string, unknown>;
    const copyPair = (pair: unknown) => {
      if (typeof pair !== 'object' || pair === null) throw new Error();
      const fields = pair as Record<string, unknown>;
      return { publicKey: fields.publicKey, privateKey: fields.privateKey };
    };
    snapshot = { dhKey: copyPair(value.dhKey), signingKey: copyPair(value.signingKey) };
  } catch {
    throw new CryptoError('INVALID_INPUT', 'Invalid exported identity');
  }
  validateExportedIdentity(snapshot);
  // Validation checks the SDK's branded Base64 representation and both pairs.
  return { ...(snapshot as Omit<IdentityKeyPair, 'registrationId'>), registrationId };
}

/** Converts V1 recovery keys to the SDK representation and verifies those exact encoded values. */
export function prepareImportedIdentityFromKeyPairs(
  keys: IdentityKeyPairsV1,
  registrationId: number,
): IdentityKeyPair {
  return prepareImportedIdentity(
    {
      dhKey: {
        publicKey: fromByteArray(keys.dhPublicKey),
        privateKey: fromByteArray(keys.dhPrivateKey),
      },
      signingKey: {
        publicKey: fromByteArray(keys.signingPublicKey),
        privateKey: fromByteArray(keys.signingPrivateKey),
      },
    },
    registrationId,
  );
}
