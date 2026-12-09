import { argon2Sync, hkdfSync } from 'node:crypto';
import { xchacha20poly1305 } from '@noble/ciphers/chacha.js';
import { expect, it, vi } from 'vitest';
import {
  createAccountVaultWithCredential,
  openAccountVaultForAuthentication,
} from '../src/experimental.js';
import {
  ARGON2ID_V1,
  encodeEnvelopePassword,
  nobleArgon2idProvider,
  openAccountVaultWithPassword,
} from '../src/index.js';
import { derivePasswordKeys } from '../src/password-derivation.js';
import vaultVector from './fixtures/native-vault-v1.json' with { type: 'json' };
import vector from './fixtures/password-derivation-v1.json' with { type: 'json' };

const context = { account: 'native-vault-diagnostic', vaultId: 'AAECAwQFBgcICQoLDA0ODw' };
const recovery = Uint8Array.from({ length: 32 }, (_, index) => index + 1);
const plaintext = new TextEncoder().encode('public native vault payload');
const descriptor = { version: 1, profile: 'argon2id-64m-t3-p4-v19', salt: vector.salt };
const fromHex = (hex: string) => Uint8Array.from(Buffer.from(hex, 'hex'));

function fixtureRandom() {
  let counter = 0;
  return {
    async fill(bytes: Uint8Array) {
      // The persisted fixture had a random draw for the credential salt.
      if (counter === 32) counter += 16;
      for (let index = 0; index < bytes.length; index++) bytes[index] = counter++ % 256;
    },
  };
}

it('matches independent Node Argon2id and both HKDF branches with one invocation', async () => {
  const salt = Uint8Array.from(Buffer.from(vector.salt, 'base64url'));
  const password = encodeEnvelopePassword(vector.password);
  const raw = argon2Sync('argon2id', {
    message: Buffer.from(vector.password, 'utf8'),
    nonce: salt,
    memory: 65536,
    passes: 3,
    parallelism: 4,
    tagLength: 32,
  });
  const derive = vi.fn(async (...args: Parameters<typeof nobleArgon2idProvider.derive>) => {
    const root = await nobleArgon2idProvider.derive(...args);
    expect(root).toEqual(fromHex(vector.root));
    return root;
  });
  const result = await derivePasswordKeys(password, salt, { derive }, true);
  try {
    expect(derive).toHaveBeenCalledExactlyOnceWith(password, salt, ARGON2ID_V1);
    expect(await derive.mock.results[0]!.value).toEqual(new Uint8Array(32));
    expect(raw.toString('hex')).toBe(vector.root);
    expect(result.wrappingKey).not.toEqual(result.credentialSecret);
    for (const [actual, expectedHex, info] of [
      [result.wrappingKey, vector.wrappingKey, 'bunny-talks/key-envelope/password/v1/wrapping-key'],
      [
        result.credentialSecret,
        vector.credentialSecret,
        'bunny-talks/authentication/v1/credential-secret',
      ],
    ] as const) {
      const expected = new Uint8Array(hkdfSync('sha256', raw, salt, info, 32));
      try {
        expect(actual).toEqual(expected);
        expect(actual).toEqual(fromHex(expectedHex));
      } finally {
        expected.fill(0);
      }
    }
  } finally {
    raw.fill(0);
    password.fill(0);
    result.wrappingKey.fill(0);
    result.credentialSecret?.fill(0);
  }
}, 30_000);

it('produces the exact V1 publication and opens the stored header even after a different credential salt', async () => {
  const salts: string[] = [];
  const derive = vi.fn(async (...args: Parameters<typeof nobleArgon2idProvider.derive>) => {
    salts.push(Buffer.from(args[1]).toString('base64url'));
    return nobleArgon2idProvider.derive(...args);
  });
  const create = (salt: string) =>
    createAccountVaultWithCredential(
      context,
      vector.password,
      JSON.stringify({ ...descriptor, salt }),
      recovery,
      plaintext,
      fixtureRandom(),
      { derive },
    );
  const first = await create(descriptor.salt);
  expect(derive).toHaveBeenCalledOnce();
  const nextSalt = 'AAAAAAAAAAAAAAAAAAAAAA';
  const next = await create(nextSalt);
  try {
    expect(first.credentialSecret).toEqual(fromHex(vector.credentialSecret));
    expect(next.credentialSecret).not.toEqual(first.credentialSecret);
    const publication = new TextDecoder().decode(first.publication);
    expect(publication).toBe(vaultVector.publication);
    const envelope = JSON.parse(JSON.parse(publication).passwordEnvelope);
    const aad = new TextEncoder().encode(
      `bunny-talks/key-envelope/password/v1/aad\n${JSON.stringify(envelope.header)}`,
    );
    expect(() =>
      xchacha20poly1305(
        first.credentialSecret,
        Buffer.from(envelope.header.nonce, 'base64url'),
        aad,
      ).decrypt(Buffer.from(envelope.ciphertext, 'base64url')),
    ).toThrow('invalid tag');
    const opened = await openAccountVaultWithPassword(first.publication, vector.password, context, {
      derive,
    });
    expect(opened).toMatchObject({ ok: true, plaintext });
    if (opened.ok) opened.plaintext.fill(0);
    expect(salts).toEqual([descriptor.salt, nextSalt, descriptor.salt]);
  } finally {
    first.credentialSecret.fill(0);
    next.credentialSecret.fill(0);
  }
}, 30_000);

it('shares one derivation for authenticated opening and refuses a different salt before KDF', async () => {
  const publication = new TextEncoder().encode(vaultVector.publication);
  const derive = vi.fn(nobleArgon2idProvider.derive);
  const mismatched = await openAccountVaultForAuthentication(
    publication,
    vector.password,
    JSON.stringify({ ...descriptor, salt: 'A'.repeat(22) }),
    context,
    { derive },
  );
  expect(mismatched).toMatchObject({ ok: false });
  expect(derive).not.toHaveBeenCalled();
  const opened = await openAccountVaultForAuthentication(
    publication,
    vector.password,
    JSON.stringify(descriptor),
    context,
    { derive },
  );
  try {
    expect(opened).toMatchObject({
      ok: true,
      plaintext,
      credentialSecret: fromHex(vector.credentialSecret),
    });
    expect(derive).toHaveBeenCalledOnce();
  } finally {
    if (opened.ok) opened.plaintext.fill(0);
    opened.credentialSecret?.fill(0);
  }
}, 30_000);

it.each([
  JSON.stringify({ ...descriptor, salt: descriptor.salt + '=' }),
  JSON.stringify({ ...descriptor, salt: 'AAAAAAAAAAAAAAAAAAAAAB' }),
  JSON.stringify({ ...descriptor, salt: 'AAAA' }),
  JSON.stringify({ ...descriptor, extra: 1 }),
  JSON.stringify({ ...descriptor, version: 2 }),
  JSON.stringify({ ...descriptor, profile: 'argon2id-32m-t3-p4-v19' }),
  JSON.stringify({ ...descriptor, salt: { salt: descriptor.salt } }),
  JSON.stringify(descriptor).replace('"version":1', '"version":0,"\\u0076ersion":1'),
])('rejects invalid credential descriptors before randomness or KDF', async (input) => {
  const derive = vi.fn();
  const fill = vi.fn();
  await expect(
    createAccountVaultWithCredential(
      context,
      vector.password,
      input,
      recovery,
      plaintext,
      { fill },
      { derive },
    ),
  ).rejects.toMatchObject({ code: expect.stringMatching(/^(INVALID_INPUT|UNSUPPORTED_FORMAT)$/u) });
  expect(derive).not.toHaveBeenCalled();
  expect(fill).not.toHaveBeenCalled();
});

it('preserves significant UTF-8 bytes and rejects invalid password sizes and surrogates', () => {
  expect(encodeEnvelopePassword(' \u0000café🐇 ')).toEqual(fromHex('2000636166c3a9f09f908720'));
  expect(encodeEnvelopePassword('cafe\u0301')).not.toEqual(encodeEnvelopePassword('café'));
  expect(encodeEnvelopePassword('a')).toEqual(fromHex('61'));
  expect(encodeEnvelopePassword('🐇'.repeat(256))).toHaveLength(1024);
  for (const value of ['', '\uD800', '\uDC00', '🐇'.repeat(256) + 'a', 'a'.repeat(1025)])
    expect(() => encodeEnvelopePassword(value)).toThrow(/INVALID_INPUT|LIMIT_EXCEEDED/u);
});
