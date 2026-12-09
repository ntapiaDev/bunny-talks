import { deriveAuthenticationSecret } from '@bunny-talks/crypto-backup';
import { encodeBase64Url } from '@bunny-talks/crypto-backup/base64url';
import type { CredentialDescriptor } from '@bunny-talks/validation';
import { createVaultNativeProvider } from '../shared/crypto/vault-native-provider.js';

export async function deriveMobileCredential(password: string, descriptor: CredentialDescriptor) {
  const secret = await deriveAuthenticationSecret(
    password,
    JSON.stringify(descriptor),
    createVaultNativeProvider(),
  );
  try {
    return encodeBase64Url(secret);
  } finally {
    secret.fill(0);
  }
}
