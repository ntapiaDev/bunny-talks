import { argon2id } from '@sonnetstationsolutions/expo-argon2';
import type { Argon2idProvider } from '@bunny-talks/crypto-backup';
import { ARGON2ID_V1 } from '@bunny-talks/crypto-backup';
import { createArgon2Coordinator } from './argon2-coordinator';

// Retain the shared JS guard until native exclusion has been qualified.
const coordinator = createArgon2Coordinator();

function sanitizedNativeFailure(error: unknown): Error {
  const code = error instanceof Error && 'code' in error ? error.code : undefined;
  if (code === 'ERR_ARGON2_BUSY') return Object.assign(new Error('ARGON2_BUSY'), { code });
  if (code === 'ERR_ARGON2_UNCERTAIN') return new Error('ARGON2_NATIVE_UNCERTAIN');
  return new Error('ARGON2_NATIVE_FAILED');
}

export function createVaultNativeProvider(): Argon2idProvider {
  return {
    async derive(password, salt, parameters) {
      if (
        !(password instanceof Uint8Array) ||
        password.length < 1 ||
        password.length > 1024 ||
        !(salt instanceof Uint8Array) ||
        salt.length !== 16 ||
        parameters.memoryKiB !== ARGON2ID_V1.memoryKiB ||
        parameters.passes !== ARGON2ID_V1.passes ||
        parameters.parallelism !== ARGON2ID_V1.parallelism ||
        parameters.version !== ARGON2ID_V1.version ||
        parameters.outputBytes !== ARGON2ID_V1.outputBytes
      )
        throw new Error('ARGON2_INVALID_INPUT');
      return coordinator.run(async () => {
        let passwordCopy: Uint8Array | undefined;
        let saltCopy: Uint8Array | undefined;
        let output: Uint8Array | undefined;
        try {
          passwordCopy = Uint8Array.from(password);
          saltCopy = Uint8Array.from(salt);
          output = await argon2id({
            password: passwordCopy,
            salt: saltCopy,
            memory: ARGON2ID_V1.memoryKiB,
            iterations: ARGON2ID_V1.passes,
            parallelism: ARGON2ID_V1.parallelism,
            version: ARGON2ID_V1.version,
            hashLength: ARGON2ID_V1.outputBytes,
          });
          if (!(output instanceof Uint8Array) || output.length !== ARGON2ID_V1.outputBytes)
            throw new Error();
          return Uint8Array.from(output);
        } catch (error) {
          throw sanitizedNativeFailure(error);
        } finally {
          passwordCopy?.fill(0);
          saltCopy?.fill(0);
          if (output instanceof Uint8Array) output.fill(0);
        }
      });
    },
  };
}
