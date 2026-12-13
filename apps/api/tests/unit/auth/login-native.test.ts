import { expect, it } from 'vitest';
import {
  validatePasswordVerifier,
  verifyCredentialSecret,
} from '../../../src/auth/password-verifier.js';
import { dummyLoginVerifier, VerifiedLogin } from '../../../src/auth/verified-login.js';

it('runs the current binary PHC profile without authenticating even its known matching decoy', async () => {
  const publicDecoy = 'bqup1g25AGg-H-CYvXKqVozL1E2s19ZEgDs9GCkXBV0';
  const descriptor = {
    version: 1,
    profile: 'argon2id-64m-t3-p4-v19',
    salt: 'A'.repeat(22),
  } as const;
  expect(validatePasswordVerifier(dummyLoginVerifier)).toBe(true);
  await expect(verifyCredentialSecret(publicDecoy, dummyLoginVerifier)).resolves.toBe(true);
  await expect(VerifiedLogin.verify(publicDecoy, descriptor, null)).resolves.toBeUndefined();
});
