import { Buffer } from 'node:buffer';
import { createHash } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { sessionIsActive } from '../../../src/auth/sessions/session-lifecycle.js';
import { parseOpaqueToken, parseSessionToken } from '../../../src/auth/sessions/session-token.js';

describe('opaque session tokens', () => {
  it('rejects historical access and domain-separates rotating secrets', () => {
    const id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
    const secret = 'A'.repeat(43);
    const token = `a1.${id}.${secret}`;
    const access = parseSessionToken(token);
    const refresh = `f1.${id}.${secret}`;
    for (const prefix of ['s1', 's2']) {
      expect(() => parseSessionToken(`${prefix}.${id}.${secret}`)).toThrow('INVALID_SESSION');
    }
    expect(access).toMatchObject({ id });
    expect(access.hash).toEqual(
      createHash('sha256').update('a1\0').update(Buffer.from(secret, 'base64url')).digest(),
    );
    expect(access.hash).not.toEqual(parseOpaqueToken(refresh, 'f1').hash);
    expect(() => parseSessionToken(refresh)).toThrow('INVALID_SESSION');
    for (const malformed of [
      id,
      token + '=',
      token.toUpperCase(),
      '',
      null,
      token.slice(0, -1) + '!',
    ])
      expect(() => parseSessionToken(malformed)).toThrow('INVALID_SESSION');
    const noncanonical = `a1.${id}.${Buffer.alloc(32).toString('base64url').slice(0, -1)}B`;
    expect(() => parseSessionToken(noncanonical)).toThrow('INVALID_SESSION');
  });
  it('enforces exact absolute and idle boundaries', () => {
    const row = {
      tokenHash: Buffer.alloc(32),
      revokedAt: null,
      createdAt: new Date(0),
      lastSeenAt: new Date(10),
      expiresAt: new Date(5000),
      idleTimeoutSeconds: 1,
    };
    expect(sessionIsActive(row, new Date(1009))).toBe(true);
    expect(sessionIsActive(row, new Date(1010))).toBe(false);
    expect(sessionIsActive({ ...row, idleTimeoutSeconds: 10 }, new Date(5000))).toBe(false);
    expect(sessionIsActive({ ...row, idleTimeoutSeconds: 10 }, new Date(4999))).toBe(true);
    expect(sessionIsActive(row, new Date(9))).toBe(false);
  });
  it('sanitizes native random failures', async () => {
    vi.resetModules();
    vi.doMock('node:crypto', () => ({
      randomUUID: () => {
        throw new Error('sensitive-native-detail');
      },
    }));
    try {
      const module = await import('../../../src/auth/sessions/session-token.js');
      expect(() => module.generateOpaqueToken('r1')).toThrow('UNAVAILABLE');
    } finally {
      vi.doUnmock('node:crypto');
      vi.resetModules();
    }
  });
});
