import { expect, it } from 'vitest';
import { loginSchema } from '@bunny-talks/validation';
import { evaluateNewPassword } from '../../../src/auth/password-policy';
import { checkBirthDate, formatBirthDate } from '../../../src/registration/birth-date';

it('uses creation criteria only for new passwords', () => {
  expect(loginSchema.shape.password.safeParse('Ab1!').success).toBe(true);
  expect(evaluateNewPassword('Ab1!')).toEqual({ met: 4, total: 5, valid: false });
  expect(evaluateNewPassword('ÉpreuveMix١!xyz')).toEqual({ met: 5, total: 5, valid: true });
  expect(evaluateNewPassword('ÉpreuveMix١!xyz\uD800').valid).toBe(false);
});

it('validates a civil date as entered or pasted and compares the eighteenth birthday', () => {
  const today = new Date(2026, 11, 17);
  expect(checkBirthDate('17122008', today)).toBe('valid');
  expect(checkBirthDate('17 / 12 / 2008', today)).toBe('valid');
  expect(checkBirthDate('18/12/2008', today)).toBe('underage');
  expect(checkBirthDate('29/02/2008', today)).toBe('valid');
  expect(checkBirthDate('31/04/2000', today)).toBe('invalid');
  expect(checkBirthDate('18/12/2026', today)).toBe('invalid');
});

it('formats a complete date after editing and preserves an incomplete or ambiguous entry', () => {
  expect(formatBirthDate('17122000')).toBe('17/12/2000');
  expect(formatBirthDate(' 17 / 12 / 2000 ')).toBe('17/12/2000');
  expect(formatBirthDate('2000-12-17')).toBe('17/12/2000');
  expect(formatBirthDate('17.12.2000')).toBe('17/12/2000');
  expect(formatBirthDate('17/12')).toBe('17/12');
  expect(formatBirthDate('17/12-2000')).toBe('17/12-2000');
  expect(checkBirthDate('2000-12-17', new Date(2026, 11, 17))).toBe('valid');
});
