import { Platform } from 'react-native';
import { syntheticRegistrationTermsVersion } from '@bunny-talks/validation';
import { createInitialDeviceApplication } from '../../src/vault/bootstrap/initial-device-application';
import { createInitialDeviceQualificationRuntime } from './initial-device-qualification-runtime';

type Application = ReturnType<typeof createInitialDeviceApplication>;

export const qualificationRegistrationDetails = {
  birthDate: '1990-02-28',
  termsVersion: syntheticRegistrationTermsVersion,
} as const;

function configuredOrigin(): string | undefined {
  if (process.env.EXPO_PUBLIC_BUNNY_CRYPTO_QUALIFICATION !== 'initialization') {
    return undefined;
  }
  if (Platform.OS === 'ios') return 'https://localhost:30443';
  if (Platform.OS !== 'android') return undefined;
  const origin = process.env.EXPO_PUBLIC_BUNNY_INITIALIZATION_HTTPS_ORIGIN;
  return origin === 'https://10.0.2.2:30443' ? origin : undefined;
}

const origin = configuredOrigin();
let application: Application | undefined;
const runtime = createInitialDeviceQualificationRuntime(async () => {
  await application?.close();
});

if (origin) {
  try {
    application = createInitialDeviceApplication({
      origin,
      timeoutMs: 15_000,
      maxResponseBytes: 256 * 1024,
      recoveryBackupConfirmation: {
        confirmRecoveryBackup: (input) => runtime.presentRecoveryConfirmation(input),
      },
    });
  } catch {
    application = undefined;
  }
}

/** One owner for this qualification JavaScript runtime; React screens only borrow it. */
export const initialDeviceQualificationHost = Object.freeze(
  Object.assign(runtime, { application }),
);
