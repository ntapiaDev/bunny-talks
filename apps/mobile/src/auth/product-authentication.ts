import { Platform } from 'react-native';
import { createAuthentication } from './authentication';

// One owner per product runtime. Native construction waits for a command.
export const authentication = createAuthentication(async () => {
  const origin = process.env.EXPO_PUBLIC_BUNNY_API_ORIGIN;
  if (
    !origin ||
    Platform.OS !== 'android' ||
    process.env.EXPO_PUBLIC_BUNNY_CRYPTO_QUALIFICATION !== undefined
  )
    return;
  const [{ createMobileApplicationHttpClient }, { createExpoSessionWorkflow }] = await Promise.all([
    import('../shared/http/http-composition'),
    import('./sessions/expo-session-workflow'),
  ]);
  const http = createMobileApplicationHttpClient({
    origin,
    timeoutMs: 15_000,
    maxResponseBytes: 8 * 1024,
  });
  return createExpoSessionWorkflow(origin, http.request).sessions;
});
