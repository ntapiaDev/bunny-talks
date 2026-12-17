import { expect, it } from 'vitest';
import { loginSchema } from '@bunny-talks/validation';
import { evaluateNewPassword } from '../../../src/auth/password-policy';
import { checkBirthDate } from '../../../src/registration/birth-date';

it('uses creation criteria only for new passwords', () => {
  expect(loginSchema.shape.password.safeParse('Ab1!').success).toBe(true);
  expect(evaluateNewPassword('Ab1!')).toEqual({ met: 4, total: 5, valid: false });
  expect(evaluateNewPassword('ÉpreuveMix١!xyz')).toEqual({ met: 5, total: 5, valid: true });
  expect(evaluateNewPassword('ÉpreuveMix١!xyz\uD800').valid).toBe(false);
});

it('validates a complete civil date and compares the eighteenth birthday', () => {
  const today = new Date(2026, 11, 17);
  expect(checkBirthDate('17/12/2008', today)).toBe('valid');
  expect(checkBirthDate('18/12/2008', today)).toBe('underage');
  expect(checkBirthDate('29/02/2000', today)).toBe('valid');
  expect(checkBirthDate('29/02/2008', today)).toBe('valid');
  expect(checkBirthDate('29/02/1900', today)).toBe('invalid');
  expect(checkBirthDate('29/02/2001', today)).toBe('invalid');
  expect(checkBirthDate('31/04/2000', today)).toBe('invalid');
  expect(checkBirthDate('17/12', today)).toBe('invalid');
  expect(checkBirthDate('18/12/2026', today)).toBe('invalid');
});
