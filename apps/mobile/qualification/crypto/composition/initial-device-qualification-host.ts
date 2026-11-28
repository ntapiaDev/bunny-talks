import { Platform } from 'react-native';
import { createInitialDeviceApplication } from '../../../src/composition/initial-device-application';
import { createInitialDeviceQualificationRuntime } from './initial-device-qualification-runtime';

type Application = ReturnType<typeof createInitialDeviceApplication>;

function configuredOrigin(): string | undefined {
  if (!__DEV__ || Platform.OS !== 'android') return undefined;
  const origin = process.env.EXPO_PUBLIC_BUNNY_INITIALIZATION_HTTPS_ORIGIN;
  if (
    !origin ||
    !/^https:\/\/(?:\[[a-f0-9:.]+\]|[^:/?#\\%[\]\s@]+)(?::[0-9]+)?\/?$/i.test(origin)
  ) {
    return undefined;
  }
  return origin;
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
