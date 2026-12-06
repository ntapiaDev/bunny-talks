import { Buffer } from 'node:buffer';
import { describe, expect, it, vi } from 'vitest';
import { sessionIsActive } from '../../../src/auth/sessions/postgres-session-repository.js';
import { parseOpaqueToken, parseSessionToken } from '../../../src/auth/sessions/session-token.js';

describe('opaque session tokens', () => {
  it('parses canonical historical access and domain-separates rotating secrets', () => {
    const id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
    const secret = 'A'.repeat(43);
    const historical = `s1.${id}.${secret}`;
    const access = parseSessionToken(`s2.${id}.${secret}`);
    const refresh = `f1.${id}.${secret}`;
    expect(parseSessionToken(historical)).toMatchObject({ id, version: 's1' });
    expect(access).toMatchObject({ id, version: 's2' });
    expect(access.hash).not.toEqual(parseOpaqueToken(refresh, 'f1').hash);
    expect(() => parseSessionToken(refresh)).toThrow('INVALID_SESSION');
    for (const token of [
      id,
      historical + '=',
      historical.toUpperCase(),
      '',
      null,
      historical.slice(0, -1) + '!',
    ])
      expect(() => parseSessionToken(token)).toThrow('INVALID_SESSION');
    const noncanonical = `s1.${id}.${Buffer.alloc(32).toString('base64url').slice(0, -1)}B`;
    expect(() => parseSessionToken(noncanonical)).toThrow('INVALID_SESSION');
  });
  it('enforces exact absolute and idle boundaries', () => {
    const row = {
      tokenHash: Buffer.alloc(32),
      revokedAt: null,
      createdAt: new Date(0),
      lastSeenAt: new Date(10),
      expiresAt: new Date(100),
      idleTimeoutMs: 20,
    };
    expect(sessionIsActive(row, new Date(29))).toBe(true);
    expect(sessionIsActive(row, new Date(30))).toBe(false);
    expect(sessionIsActive({ ...row, idleTimeoutMs: null }, new Date(100))).toBe(false);
    expect(sessionIsActive({ ...row, idleTimeoutMs: null }, new Date(99))).toBe(true);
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
