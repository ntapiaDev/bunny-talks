import { Platform } from 'react-native';
import { createAuthentication } from './authentication';
import { createPasswordCheck } from './password-check';
import type { createExpoSessionWorkflow } from './sessions/expo-session-workflow';

export const qualificationRegistrationAvailable =
  typeof __DEV__ !== 'undefined' &&
  __DEV__ &&
  Platform.OS === 'android' &&
  process.env.EXPO_PUBLIC_BUNNY_API_ORIGIN === 'https://10.0.2.2:30443' &&
  process.env.EXPO_PUBLIC_BUNNY_CRYPTO_QUALIFICATION === undefined;

// One owner per product runtime. Native construction waits for a command.
let composition: Promise<ReturnType<typeof createExpoSessionWorkflow>> | undefined;

export function openProductAuthentication() {
  const origin = process.env.EXPO_PUBLIC_BUNNY_API_ORIGIN;
  if (
    !origin ||
    Platform.OS !== 'android' ||
    process.env.EXPO_PUBLIC_BUNNY_CRYPTO_QUALIFICATION !== undefined
  )
    return;
  composition ??= import('./sessions/expo-session-workflow')
    .then(({ createExpoSessionWorkflow }) =>
      createExpoSessionWorkflow({ origin, timeoutMs: 15_000, maxResponseBytes: 8 * 1024 }, () =>
        authentication.requireSessionValidation(),
      ),
    )
    .catch((error: unknown) => {
      composition = undefined;
      throw error;
    });
  return composition;
}

export const authentication = createAuthentication(
  async () => (await openProductAuthentication())?.sessions,
  qualificationRegistrationAvailable,
);

export function createSignupPasswordCheck() {
  return createPasswordCheck(async (prefix, signal) => {
    const { mobilePasswordRange } = await import('../shared/http/http-composition');
    return mobilePasswordRange(prefix, signal);
  });
}

let foreground = true;
let focusedAccess: (() => void) | undefined;

export function observeFocusedAccess(suspend: () => void) {
  focusedAccess = suspend;
  return () => {
    if (focusedAccess === suspend) focusedAccess = undefined;
  };
}

export function isAuthenticationForeground() {
  return foreground;
}

export function suspendProductAuthentication() {
  if (!foreground) return;
  foreground = false;
  focusedAccess?.();
}

export function resumeProductAuthentication() {
  if (foreground) return;
  foreground = true;
  authentication.reconcileOnForeground(isAuthenticationForeground);
}
