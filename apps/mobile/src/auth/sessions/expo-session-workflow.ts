import * as Crypto from 'expo-crypto';
import { createExpoSessionPersistence } from './expo-session-storage';
import type { SessionRequest } from './session-workflow';
import { createSessionWorkflow } from './session-workflow';

export function createExpoSessionWorkflow(
  origin: string,
  request: SessionRequest,
  passwordApproved?: (password: string) => boolean,
) {
  const persistence = createExpoSessionPersistence(origin);
  const sessions = createSessionWorkflow(request, persistence, {
    random: (bytes) => {
      Crypto.getRandomValues(bytes);
    },
    uuid: () => Crypto.randomUUID(),
    ...(passwordApproved && { passwordApproved }),
    async deriveCredential(password, descriptor) {
      const { deriveMobileCredential } = await import('../expo-credential');
      return deriveMobileCredential(password, descriptor);
    },
  });
  return { sessions, persistence };
}
