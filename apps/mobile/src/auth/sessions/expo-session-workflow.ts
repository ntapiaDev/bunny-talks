import * as Crypto from 'expo-crypto';
import { createMobileApplicationHttpClient } from '../../shared/http/http-composition';
import { createExpoSessionPersistence } from './expo-session-storage';
import { createSessionWorkflow } from './session-workflow';

export function createExpoSessionWorkflow(
  config: Parameters<typeof createMobileApplicationHttpClient>[0],
  onSessionValidationLost?: () => void,
) {
  const http = createMobileApplicationHttpClient(config);
  const persistence = createExpoSessionPersistence(config.origin);
  const sessions = createSessionWorkflow(http.request, persistence, {
    ...(onSessionValidationLost && { onSessionValidationLost }),
    random: (bytes) => {
      Crypto.getRandomValues(bytes);
    },
    uuid: () => Crypto.randomUUID(),
    async deriveCredential(password, descriptor) {
      const { deriveMobileCredential } = await import('../expo-credential');
      return deriveMobileCredential(password, descriptor);
    },
  });
  return { http, sessions, persistence };
}
