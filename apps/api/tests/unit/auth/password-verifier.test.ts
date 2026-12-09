import { Buffer } from 'node:buffer';
import type * as NodeCrypto from 'node:crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const native = vi.hoisted(() => ({ derive: vi.fn() }));
vi.mock('node:crypto', async (importOriginal) => ({
  ...(await importOriginal<typeof NodeCrypto>()),
  argon2: native.derive,
}));
import {
  createCredentialVerifier,
  validatePasswordVerifier,
  verifyCredentialSecret,
} from '../../../src/auth/password-verifier.js';

const secret = Buffer.alloc(32, 1).toString('base64url');
const valid =
  '$argon2id$v=19$m=19456,t=2,p=1$AAAAAAAAAAAAAAAAAAAAAA$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA';

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<T>((success, failure) => {
    resolve = success;
    reject = failure;
  });
  return { promise, resolve, reject };
}

beforeEach(() => {
  native.derive.mockReset();
  native.derive.mockImplementation((_algorithm, _options, callback) =>
    callback(null, Buffer.alloc(32)),
  );
});

describe('password verifier boundaries', () => {
  it('rejects malformed, unknown, noncanonical and dangerous profiles before the KDF', async () => {
    for (const input of [
      '',
      valid + 'x',
      valid + '\n',
      valid.replace('v=19', 'v=16'),
      valid.replace('19456', '999999999'),
      valid.replace('t=2', 't=1'),
      valid.replace('argon2id', 'argon2i'),
      valid.replace('AAAAAAAAAAAAAAAAAAAAAA$', 'AAAAAAAAAAAAAAAAAAAAAB$'),
    ]) {
      expect(validatePasswordVerifier(input)).toBe(false);
      await expect(verifyCredentialSecret(secret, input)).rejects.toMatchObject({
        code: 'INVALID_VERIFIER',
      });
    }
    expect(native.derive).not.toHaveBeenCalled();
    expect(validatePasswordVerifier(valid)).toBe(true);
  });

  it('consumes exact binary bytes and wipes the native input', async () => {
    const input = Buffer.from(Array.from({ length: 32 }, (_, index) => index));
    let bytes: Uint8Array | undefined;
    native.derive.mockImplementation((_algorithm, options: { message: Uint8Array }, callback) => {
      bytes = options.message;
      expect(bytes).toEqual(input);
      callback(null, Buffer.alloc(32));
    });
    await expect(verifyCredentialSecret(input.toString('base64url'), valid)).resolves.toBe(true);
    expect(bytes?.every((byte) => byte === 0)).toBe(true);
  });

  it('rejects original passwords and noncanonical binary encodings before KDF', async () => {
    for (const candidate of [
      '',
      'example clear password',
      secret + '=',
      secret.slice(0, -1) + 'B',
    ]) {
      await expect(createCredentialVerifier(candidate)).rejects.toMatchObject({
        message: 'INVALID_PASSWORD',
      });
    }
    expect(native.derive).not.toHaveBeenCalled();
  });

  it('separates provider failure from wrong passwords and suppresses native details', async () => {
    native.derive.mockImplementation((_a, _b, callback) =>
      callback(new Error('test-secret'), null),
    );
    await expect(verifyCredentialSecret(secret, valid)).rejects.toMatchObject({
      code: 'CRYPTO_UNAVAILABLE',
      message: 'CRYPTO_UNAVAILABLE',
    });
    native.derive.mockImplementation((_a, _b, callback) => callback(null, Buffer.alloc(32, 1)));
    await expect(verifyCredentialSecret(secret, valid)).resolves.toBe(false);
  });

  it('sanitizes unavailable and malformed native results and wipes writable outputs', async () => {
    native.derive.mockImplementation(() => {
      const missing: unknown = undefined;
      return (missing as () => void)();
    });
    await expect(verifyCredentialSecret(secret, valid)).rejects.toMatchObject({
      message: 'CRYPTO_UNAVAILABLE',
    });
    const short = Buffer.alloc(12, 7);
    const wrongType = new Uint8Array(32).fill(7);
    for (const result of [undefined, 'secret', short, wrongType]) {
      native.derive.mockImplementation((_a, _b, callback) => callback(null, result));
      await expect(verifyCredentialSecret(secret, valid)).rejects.toMatchObject({
        message: 'CRYPTO_UNAVAILABLE',
      });
    }
    expect(short.every((byte) => byte === 0)).toBe(true);
    expect(wrongType.every((byte) => byte === 0)).toBe(true);
  });

  it('wipes the parsed salt after a failed derivation', async () => {
    let salt: Uint8Array | undefined;
    native.derive.mockImplementation((_a, options: { nonce: Uint8Array }, callback) => {
      salt = options.nonce;
      callback(new Error('failure'));
    });
    await expect(
      verifyCredentialSecret(
        secret,
        valid.replace('AAAAAAAAAAAAAAAAAAAAAA$', 'AQEBAQEBAQEBAQEBAQEBAQ$'),
      ),
    ).rejects.toMatchObject({ code: 'CRYPTO_UNAVAILABLE' });
    expect(salt?.every((byte) => byte === 0)).toBe(true);
  });

  it('rejects excess work and releases capacity after completion', async () => {
    const callbacks: ((error: null, result: Buffer) => void)[] = [];
    native.derive.mockImplementation((_a, _b, callback) => callbacks.push(callback));
    const first = verifyCredentialSecret(secret, valid);
    const second = verifyCredentialSecret(secret, valid);
    await expect(verifyCredentialSecret(secret, valid)).rejects.toMatchObject({ code: 'BUSY' });
    callbacks.forEach((callback) => callback(null, Buffer.alloc(32)));
    await expect(Promise.all([first, second])).resolves.toEqual([true, true]);
    native.derive.mockImplementation((_a, _b, callback) => callback(null, Buffer.alloc(32)));
    await expect(verifyCredentialSecret(secret, valid)).resolves.toBe(true);
  });

  it('holds local capacity before reservation and until the native callback after lease expiry', async () => {
    const pending = deferred<Date>();
    const nativeStarted = deferred<void>();
    const callback = deferred<null>();
    native.derive.mockImplementation((_algorithm, _options, finish) => {
      nativeStarted.resolve();
      void callback.promise.then(() => finish(null, Buffer.alloc(32)));
    });
    const first = verifyCredentialSecret(secret, valid, () => pending.promise);
    const refused = deferred<Date>();
    const second = createCredentialVerifier(secret, () => refused.promise);
    const extra = vi.fn(async () => new Date(Date.now() + 60000));
    await expect(verifyCredentialSecret(secret, valid, extra)).rejects.toMatchObject({
      code: 'BUSY',
    });
    expect(extra).not.toHaveBeenCalled();
    expect(native.derive).not.toHaveBeenCalled();
    refused.reject(new Error('distributed refusal'));
    await expect(second).rejects.toThrow('distributed refusal');
    const now = Date.now();
    const clock = vi.spyOn(Date, 'now').mockReturnValue(now);
    try {
      pending.resolve(new Date(now + 60000));
      await nativeStarted.promise;
      clock.mockReturnValue(now + 60001);
      const another = verifyCredentialSecret(secret, valid, extra);
      await expect(verifyCredentialSecret(secret, valid, extra)).rejects.toMatchObject({
        code: 'BUSY',
      });
      expect(extra).toHaveBeenCalledOnce();
      callback.resolve(null);
      await expect(Promise.all([first, another])).resolves.toEqual([true, true]);
    } finally {
      clock.mockRestore();
      callback.resolve(null);
    }
  });
});
