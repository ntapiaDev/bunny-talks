import { requireNativeModule } from 'expo';
import { Platform } from 'react-native';
import { ApplicationHttpError, createApplicationHttpClient } from './application-http';
import type { ApplicationHttpsModule } from './native-https-transport';
import {
  createNativeHttpsTransport,
  createNativePasswordRangeTransport,
} from './native-https-transport';

const loadNative = () => requireNativeModule<ApplicationHttpsModule>('ApplicationHttps');

export const mobilePasswordRange = createNativePasswordRangeTransport(loadNative);

export function createMobileApplicationHttpClient(config: {
  origin: string;
  timeoutMs: number;
  maxResponseBytes: number;
}) {
  // iOS remains gated until the standard Release transport is qualified.
  if (Platform.OS !== 'android') throw new ApplicationHttpError('configuration');

  return createApplicationHttpClient({
    ...config,
    transport: createNativeHttpsTransport(loadNative),
  });
}
