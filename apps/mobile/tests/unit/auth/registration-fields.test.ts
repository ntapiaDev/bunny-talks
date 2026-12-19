import { expect, it } from 'vitest';
import { loginSchema } from '@bunny-talks/validation';
import { acceptsNewPassword, evaluateNewPassword } from '../../../src/auth/password-policy';

it.each([
  ['Ab1!'.padEnd(11, 'x'), 'tooShort'],
  ['Ab1!'.padEnd(12, 'x'), 'accepted'],
  ['Ab1!'.padEnd(14, 'x'), 'accepted'],
  ['x'.repeat(12), 'missingComposition'],
  ['x'.repeat(13), 'missingComposition'],
  ['x'.repeat(14), 'missingComposition'],
  ['x'.repeat(15), 'accepted'],
  ['🦋'.repeat(11), 'tooShort'],
  ['🦋'.repeat(14), 'missingComposition'],
  ['🦋'.repeat(15), 'accepted'],
  ['ÉpreuveMix١!', 'accepted'],
  ['e\u0301'.repeat(7), 'missingComposition'],
  ['e\u0301'.repeat(7) + 'e', 'accepted'],
] as const)('uses the same Unicode policy for feedback and admission (%#)', (password, status) => {
  const valid = status === 'accepted';
  expect(evaluateNewPassword(password)).toMatchObject({ status, valid });
  expect(acceptsNewPassword(password)).toBe(valid);
});

it.each([
  ['password111!', 'uppercase'],
  ['PASSWORD111!', 'lowercase'],
  ['PasswordABC!', 'digit'],
  ['PasswordÉÉ١ \u0301', 'special'],
] as const)('reports only the missing category in a short password (%#)', (password, criterion) => {
  const evaluation = evaluateNewPassword(password);
  expect(evaluation.status).toBe('missingComposition');
  expect(evaluation.criteria.filter(({ met }) => !met).map(({ name }) => name)).toEqual([
    criterion,
  ]);
});

it.each([
  ['', [false, false, false, false, false]],
  ['Ab1!', [false, true, true, true, true]],
  ['x'.repeat(14), [true, false, true, false, false]],
  ['🦋'.repeat(15), [true, true, true, true, true]],
  ['Ab1!' + 'x'.repeat(1021), [false, false, false, false, false]],
] as const)('projects the five criteria in display order (%#)', (password, met) => {
  expect(evaluateNewPassword(password).criteria).toEqual(
    ['length', 'uppercase', 'lowercase', 'digit', 'special'].map((name, index) => ({
      name,
      met: met[index],
    })),
  );
});

it('keeps the existing UTF-8 bounds and sign-in compatibility', () => {
  expect(loginSchema.shape.password.safeParse('Ab1!').success).toBe(true);
  expect(acceptsNewPassword('Ab1!')).toBe(false);
  for (const password of ['x'.repeat(1024), '🎵'.repeat(256), 'é🎵'.repeat(170) + 'Ab1!']) {
    expect(acceptsNewPassword(password)).toBe(true);
  }
  for (const password of [
    'x'.repeat(1025),
    '🎵'.repeat(256) + 'x',
    'ÉpreuveMix١!xyz\uD800',
    'ÉpreuveMix١!xyz\uDFFF',
  ]) {
    expect(evaluateNewPassword(password)).toMatchObject({ status: 'invalidFormat', valid: false });
    expect(acceptsNewPassword(password)).toBe(false);
  }
});
