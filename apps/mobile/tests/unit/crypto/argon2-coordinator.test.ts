import { argon2id } from '@sonnetstationsolutions/expo-argon2';
import { describe, expect, it, vi } from 'vitest';
import { ARGON2ID_V1 } from '@bunny-talks/crypto-backup';
import { createVaultNativeProvider } from '../../../src/shared/crypto/vault-native-provider';
vi.mock('@sonnetstationsolutions/expo-argon2', () => ({ argon2id: vi.fn() }));
describe('shared native coordinator', () => {
  it('keeps the application lease when a consumer is recreated during native work', async () => {
    let finish!: (value: Uint8Array) => void;
    const native = vi.mocked(argon2id);
    native.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    const createConsumer = () => ({ provider: createVaultNativeProvider() });
    const original = createConsumer();
    const pending = original.provider.derive(new Uint8Array(1), new Uint8Array(16), ARGON2ID_V1);
    const recreated = createConsumer();
    await expect(
      recreated.provider.derive(new Uint8Array(1), new Uint8Array(16), ARGON2ID_V1),
    ).rejects.toThrow('ARGON2_BUSY');
    expect(native).toHaveBeenCalledTimes(1);
    finish(new Uint8Array(32));
    await pending;
    native.mockResolvedValueOnce(new Uint8Array(32));
    await expect(
      recreated.provider.derive(new Uint8Array(1), new Uint8Array(16), ARGON2ID_V1),
    ).resolves.toEqual(new Uint8Array(32));
    expect(native).toHaveBeenCalledTimes(2);
  });
  it('holds the shared lease across separate providers until native settlement and cleans failed calls', async () => {
    const mock = vi.mocked(argon2id);
    mock.mockClear();
    let reject!: (reason: Error) => void;
    let pass: Uint8Array | undefined;
    const native = vi.fn<typeof argon2id>(async (args) => {
      pass = args.password;
      return new Promise<Uint8Array>((_, fail) => {
        reject = fail;
      });
    });
    mock.mockImplementationOnce(native);
    const a = createVaultNativeProvider();
    const b = createVaultNativeProvider();
    const input = Uint8Array.of(1, 0, 255);
    const salt = new Uint8Array(16);
    const pending = a.derive(input, salt, ARGON2ID_V1);
    // An abandoned wait does not release the lease or trigger a second call.
    await expect(b.derive(input, salt, ARGON2ID_V1)).rejects.toThrow('ARGON2_BUSY');
    expect(native).toHaveBeenCalledTimes(1);
    expect(native).toHaveBeenCalledWith({
      password: input,
      salt,
      memory: 65536,
      iterations: 3,
      parallelism: 4,
      hashLength: 32,
      version: 19,
    });
    reject(new Error('sensitive detail'));
    await expect(pending).rejects.toThrow(/^ARGON2_NATIVE_FAILED$/);
    expect(pass).toEqual(new Uint8Array(3));
    expect(input).toEqual(Uint8Array.of(1, 0, 255));
    const output = new Uint8Array(32).fill(7);
    mock.mockResolvedValueOnce(output);
    const c = createVaultNativeProvider();
    expect(await c.derive(input, salt, ARGON2ID_V1)).toEqual(new Uint8Array(32).fill(7));
    expect(output).toEqual(new Uint8Array(32));
  });

  it.each([
    ['ERR_ARGON2_BUSY', 'ARGON2_BUSY'],
    ['ERR_ARGON2_UNCERTAIN', 'ARGON2_NATIVE_UNCERTAIN'],
  ])(
    'preserves the native admission category %s without provider details',
    async (code, message) => {
      vi.mocked(argon2id).mockRejectedValueOnce(
        Object.assign(new Error('private detail'), { code }),
      );
      const pending = createVaultNativeProvider().derive(
        Uint8Array.of(1),
        new Uint8Array(16),
        ARGON2ID_V1,
      );
      await expect(pending).rejects.toMatchObject({ message });
      await expect(pending).rejects.not.toHaveProperty('cause');
    },
  );
});
