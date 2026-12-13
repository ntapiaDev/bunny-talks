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
  if (Platform.OS !== 'android') {
    if (
      Platform.OS !== 'ios' ||
      process.env.EXPO_PUBLIC_BUNNY_CRYPTO_QUALIFICATION !== 'initialization' ||
      config.origin !== 'https://localhost:30443' ||
      loadNative().initializationOrigin?.() !== config.origin
    ) {
      throw new ApplicationHttpError('configuration');
    }
  }

  return createApplicationHttpClient({
    ...config,
    transport: createNativeHttpsTransport(loadNative),
  });
}
