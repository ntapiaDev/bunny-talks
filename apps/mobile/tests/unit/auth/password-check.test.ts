import { sha1 } from '@noble/hashes/legacy.js';
import { bytesToHex } from '@noble/hashes/utils.js';
import { describe, expect, it, vi } from 'vitest';
import { createPasswordCheck } from '../../../src/auth/password-check';

const password = 'Épreuve_mixte42!';
const hex = bytesToHex(sha1(new TextEncoder().encode(password))).toUpperCase();
const lines = Array.from(
  { length: 800 },
  (_, n) => `${n.toString(16).toUpperCase().padStart(35, '0')}:0`,
);
const response = (body: string) => ({
  ok: true as const,
  status: 200,
  contentType: 'text/plain',
  body: new TextEncoder().encode(body),
});

describe('new-password screening', () => {
  it('validates complete input before sending only the prefix and compares padded suffixes locally', async () => {
    const lookup = vi.fn(async () =>
      response([...lines, `${hex.slice(5)}:123`].join('\r\n') + '\r\n'),
    );
    const check = createPasswordCheck(lookup);
    await expect(check.check('short')).resolves.toBe('invalid');
    expect(lookup).not.toHaveBeenCalled();
    await expect(check.check(password)).resolves.toBe('compromised');
    await expect(check.check(password)).resolves.toBe('compromised');
    expect(lookup).toHaveBeenCalledExactlyOnceWith(hex.slice(0, 5), expect.any(AbortSignal));
    expect(check.approved(password)).toBe(false);
    expect(check.confirm(password.normalize('NFD'))).toBe(false);
    expect(check.confirm(password)).toBe(true);
    expect(check.approved(password)).toBe(true);
    check.cancel();
    expect(check.approved(password)).toBe(false);
  });

  it('requires an explicit check in qualification and reuses an applicable product check', async () => {
    const lookup = vi.fn(async () => response(lines.join('\n')));
    const qualification = createPasswordCheck(lookup, { checkOnDemand: false });
    await expect(qualification.authorize(password)).resolves.toBe('cancelled');
    expect(lookup).not.toHaveBeenCalled();
    await expect(qualification.check(password)).resolves.toBe('clear');
    expect(qualification.approved(password)).toBe(true);
    qualification.cancel();
    expect(qualification.approved(password)).toBe(false);

    const product = createPasswordCheck(lookup);
    await expect(product.authorize(password)).resolves.toBe('clear');
    await expect(product.authorize(password)).resolves.toBe('clear');
    expect(lookup).toHaveBeenCalledTimes(2);
  });

  it('accepts a complete range with a matching count of zero', async () => {
    const check = createPasswordCheck(async () =>
      response([...lines, `${hex.slice(5)}:00`].join('\n')),
    );
    await expect(check.check(password)).resolves.toBe('clear');
    expect(check.approved(password)).toBe(true);
  });

  it.each([
    [...lines.slice(1)].join('\n'),
    [...lines, lines[0]].join('\n'),
    [...lines, 'truncated'].join('\n'),
    [...lines, `${hex.slice(5)}:1234567890123456`].join('\n'),
    [...lines, `${hex.slice(5)}:1\r`].join('\n'),
    '0'.repeat(131_073),
  ])(
    'requires explicit approval after a malformed, partial or oversized range (%#)',
    async (text) => {
      const check = createPasswordCheck(async () => response(text));
      await expect(check.check(password)).resolves.toBe('unavailable');
      expect(check.approved(password)).toBe(false);
      expect(check.confirm(password)).toBe(true);
    },
  );

  it('ignores a stale response and does not apply its confirmation to new input', async () => {
    let settle!: (result: ReturnType<typeof response>) => void;
    let signal: AbortSignal | undefined;
    const check = createPasswordCheck((_prefix, abort) => {
      signal = abort;
      return new Promise((resolve) => {
        settle = resolve;
      });
    });
    const pending = check.check(password);
    check.cancel();
    expect(signal?.aborted).toBe(true);
    settle(response(lines.join('\n')));
    await expect(pending).resolves.toBe('cancelled');
    expect(check.confirm(password)).toBe(false);
  });
});
