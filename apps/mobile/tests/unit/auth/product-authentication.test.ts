import { afterEach, expect, it, vi } from 'vitest';
import type * as sessionComposition from '../../../src/auth/sessions/session-workflow';

const platform = vi.hoisted(() => ({ OS: 'android' }));
const nativeClient = vi.hoisted(() => vi.fn(() => ({ request: vi.fn() })));
const persistence = vi.hoisted(() => vi.fn(() => ({})));
const sessionWorkflow = vi.hoisted(() =>
  vi.fn(() => ({
    validateCurrent: vi.fn<() => Promise<unknown>>(async () => ({ status: 'none' })),
    waitForSessionOperation: vi.fn<() => Promise<void> | undefined>(),
    login: vi.fn(),
  })),
);

vi.mock('react-native', () => ({ Platform: platform }));
vi.mock('../../../src/shared/http/http-composition', () => ({
  createMobileApplicationHttpClient: nativeClient,
}));
vi.mock('expo-crypto', () => ({}));
vi.mock('../../../src/auth/sessions/expo-session-storage', () => ({
  createExpoSessionPersistence: persistence,
}));
vi.mock('../../../src/auth/sessions/session-workflow', async (importOriginal) => ({
  ...(await importOriginal<typeof sessionComposition>()),
  createSessionWorkflow: sessionWorkflow,
}));

afterEach(() => {
  vi.unstubAllEnvs();
  vi.clearAllMocks();
  vi.resetModules();
});

it.each([
  ['android', undefined, undefined],
  ['ios', 'https://localhost:30443', undefined],
  ['android', 'https://10.0.2.2:30443', 'initialization'],
] as const)(
  'leaves the product session closed for %s with origin %s and profile %s',
  async (os, origin, profile) => {
    platform.OS = os;
    vi.stubEnv('EXPO_PUBLIC_BUNNY_API_ORIGIN', origin);
    vi.stubEnv('EXPO_PUBLIC_BUNNY_CRYPTO_QUALIFICATION', profile);
    const { authentication } = await import('../../../src/auth/product-authentication');
    await authentication.check();
    expect(authentication.getSnapshot()).toEqual({ session: { status: 'disabled' } });
    expect(nativeClient).not.toHaveBeenCalled();
    expect(sessionWorkflow).not.toHaveBeenCalled();
  },
);

it('reuses the same Android application and session owner across route mounts', async () => {
  platform.OS = 'android';
  const origin = 'https://session-fixture.invalid';
  vi.stubEnv('EXPO_PUBLIC_BUNNY_API_ORIGIN', origin);
  vi.stubEnv('EXPO_PUBLIC_BUNNY_CRYPTO_QUALIFICATION', undefined);
  const { authentication } = await import('../../../src/auth/product-authentication');
  expect(nativeClient).not.toHaveBeenCalled();
  const stop = authentication.observeSession();
  await authentication.check();
  stop();
  const stopAgain = authentication.observeSession();
  await authentication.check();
  stopAgain();
  expect(authentication.getSnapshot()).toEqual({ session: { status: 'signedOut' } });
  expect(nativeClient).toHaveBeenCalledOnce();
  expect(persistence).toHaveBeenCalledExactlyOnceWith(origin);
  expect(sessionWorkflow).toHaveBeenCalledExactlyOnceWith(
    nativeClient.mock.results[0]!.value.request,
    persistence.mock.results[0]!.value,
    expect.objectContaining({ deriveCredential: expect.any(Function) }),
  );
});

it('does no vault work for ordinary login and coalesces foreground checks behind protected work', async () => {
  platform.OS = 'android';
  vi.stubEnv('EXPO_PUBLIC_BUNNY_API_ORIGIN', 'https://session-fixture.invalid');
  vi.stubEnv('EXPO_PUBLIC_BUNNY_CRYPTO_QUALIFICATION', undefined);
  const {
    authentication,
    observeFocusedAccess,
    resumeProductAuthentication,
    suspendProductAuthentication,
  } = await import('../../../src/auth/product-authentication');
  const stop = authentication.observeSession();
  await authentication.check();
  const owner = sessionWorkflow.mock.results[0]!.value;
  owner.login.mockResolvedValueOnce({ status: 'needs-validation' });
  owner.validateCurrent.mockResolvedValue({
    status: 'active',
    session: { deviceState: 'authorized', firstDeviceBootstrapEligible: false },
  });
  const clearDraft = vi.fn();
  const unbind = observeFocusedAccess(clearDraft);
  await expect(
    authentication.login({ email: 'user@example.com', password: 'fixture-password' }),
  ).resolves.toBeUndefined();
  expect(owner.login).toHaveBeenCalledOnce();
  expect(owner.validateCurrent).toHaveBeenCalledTimes(2);

  let finish!: () => void;
  owner.waitForSessionOperation.mockReturnValueOnce(
    new Promise<void>((resolve) => {
      finish = resolve;
    }),
  );
  suspendProductAuthentication();
  suspendProductAuthentication();
  resumeProductAuthentication();
  resumeProductAuthentication();
  const checking = authentication.check();
  await Promise.resolve();
  expect(clearDraft).toHaveBeenCalledOnce();
  expect(owner.validateCurrent).toHaveBeenCalledTimes(2);
  finish();
  await checking;
  expect(owner.validateCurrent).toHaveBeenCalledTimes(3);
  expect(nativeClient).toHaveBeenCalledOnce();
  unbind();
  stop();
  suspendProductAuthentication();
  resumeProductAuthentication();
  expect(owner.validateCurrent).toHaveBeenCalledTimes(3);
});
