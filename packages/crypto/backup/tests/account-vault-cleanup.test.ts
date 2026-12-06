import { randomFillSync } from 'node:crypto';
import type * as ChachaModule from '@noble/ciphers/chacha.js';
import { beforeEach, expect, it, vi } from 'vitest';
import { createAccountVaultWithCredential } from '../src/experimental.js';
import type * as KeyEnvelopes from '../src/key-envelopes.js';

const captured = vi.hoisted(() => ({
  master: undefined as Uint8Array | undefined,
  wrappingKey: undefined as Uint8Array | undefined,
  credentialSecret: undefined as Uint8Array | undefined,
  recoveryCalled: false,
  nonzero: false,
  corrupt: '' as '' | 'tag' | 'master',
}));
vi.mock('@noble/ciphers/chacha.js', async (importOriginal) => {
  const actual = await importOriginal<typeof ChachaModule>();
  function instrumented(...args: Parameters<typeof actual.xchacha20poly1305>) {
    const cipher = actual.xchacha20poly1305(...args);
    const [, , aad] = args;
    if (
      !aad ||
      !new TextDecoder().decode(aad).startsWith('bunny-talks/key-envelope/password/v1/aad\n')
    ) {
      return cipher;
    }
    return {
      encrypt(input: Uint8Array) {
        const output = cipher.encrypt(input);
        if (captured.corrupt === 'tag') output[47] = output[47]! ^ 1;
        return output;
      },
      decrypt(input: Uint8Array) {
        captured.wrappingKey = args[0];
        const master = cipher.decrypt(input);
        if (captured.corrupt === 'master') master[0] = master[0]! ^ 1;
        captured.master = master;
        captured.nonzero = master.some(Boolean);
        return master;
      },
    };
  }
  return { ...actual, xchacha20poly1305: instrumented };
});
vi.mock('../src/key-envelopes.js', async (importOriginal) => {
  const actual = await importOriginal<typeof KeyEnvelopes>();
  return {
    ...actual,
    createVerifiedPasswordKeyEnvelope: async (
      ...args: Parameters<typeof actual.createVerifiedPasswordKeyEnvelope>
    ) => {
      const result = await actual.createVerifiedPasswordKeyEnvelope(...args);
      captured.credentialSecret = result.credentialSecret;
      expect(result.credentialSecret?.some(Boolean)).toBe(true);
      return result;
    },
    openRecoveryKeyEnvelope: async () => {
      captured.recoveryCalled = true;
      throw new Error('unexpected provider failure with sensitive detail');
    },
  };
});

const create = () =>
  createAccountVaultWithCredential(
    { account: 'account', vaultId: 'AAAAAAAAAAAAAAAAAAAAAA' },
    'password',
    '{"version":1,"profile":"argon2id-64m-t3-p4-v19","salt":"AAAAAAAAAAAAAAAAAAAAAA"}',
    new Uint8Array(32).fill(3),
    new Uint8Array([4]),
    {
      async fill(buffer) {
        randomFillSync(buffer);
      },
    },
    {
      async derive() {
        return new Uint8Array(32).fill(5);
      },
    },
  );

beforeEach(() => {
  captured.master = undefined;
  captured.wrappingKey = undefined;
  captured.credentialSecret = undefined;
  captured.recoveryCalled = false;
  captured.nonzero = false;
  captured.corrupt = '';
});

it('wipes the reopened master key, wrapping key and credential secret if recovery verification fails', async () => {
  await expect(create()).rejects.toMatchObject({
    code: 'CRYPTO_UNAVAILABLE',
    message: 'CRYPTO_UNAVAILABLE',
  });
  expect(captured.recoveryCalled).toBe(true);
  expect(captured.nonzero).toBe(true);
  for (const buffer of [captured.master, captured.wrappingKey, captured.credentialSecret])
    expect(buffer).toEqual(new Uint8Array(32));
});

it.each(['tag', 'master'] as const)(
  'rejects a corrupt password %s during immediate verification',
  async (corrupt) => {
    captured.corrupt = corrupt;
    await expect(create()).rejects.toMatchObject({ code: 'AUTHENTICATION_FAILED' });
    expect(captured.recoveryCalled).toBe(false);
    expect(captured.wrappingKey).toEqual(new Uint8Array(32));
    if (corrupt === 'master') expect(captured.master).toEqual(new Uint8Array(32));
  },
);
