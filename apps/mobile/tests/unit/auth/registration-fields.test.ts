import { expect, it } from 'vitest';
import { loginSchema } from '@bunny-talks/validation';
import { evaluateNewPassword } from '../../../src/auth/password-policy';

it('uses creation criteria only for new passwords', () => {
  expect(loginSchema.shape.password.safeParse('Ab1!').success).toBe(true);
  expect(evaluateNewPassword('Ab1!')).toEqual({ met: 4, total: 5, valid: false });
  expect(evaluateNewPassword('ÉpreuveMix١!xyz')).toEqual({ met: 5, total: 5, valid: true });
  expect(evaluateNewPassword('ÉpreuveMix١!xyz\uD800').valid).toBe(false);
});
