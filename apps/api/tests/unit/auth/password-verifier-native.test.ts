import { describe, expect, it } from 'vitest';
import {
  createCredentialVerifier,
  validatePasswordVerifier,
  verifyCredentialSecret,
} from '../../../src/auth/password-verifier.js';

describe('native Argon2id integration', () => {
  it('verifies a libargon2 vector over 32 binary bytes using canonical Base64url transport', async () => {
    const binary = Buffer.from(Array.from({ length: 32 }, (_, index) => index));
    const secret = binary.toString('base64url');
    const verifier =
      '$argon2id$v=19$m=19456,t=2,p=1$AAECAwQFBgcICQoLDA0ODw$NkIDYLhjh0uwyrpy9VDi3HjO3b9h8smGBOUa/KoPOJc';
    await expect(verifyCredentialSecret(secret, verifier)).resolves.toBe(true);
  });

  it('creates independent salts and verifies exact secrets', async () => {
    const secret = Buffer.alloc(32, 1).toString('base64url');
    const first = await createCredentialVerifier(secret);
    const second = await createCredentialVerifier(secret);
    expect(validatePasswordVerifier(first)).toBe(true);
    expect(first.split('$')[4]).not.toBe(second.split('$')[4]);
    await expect(verifyCredentialSecret(secret, first)).resolves.toBe(true);
    await expect(
      verifyCredentialSecret(Buffer.alloc(32, 2).toString('base64url'), first),
    ).resolves.toBe(false);
  });
});
