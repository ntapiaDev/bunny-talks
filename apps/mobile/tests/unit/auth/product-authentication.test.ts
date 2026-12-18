import { afterEach, expect, it, vi } from 'vitest';

const platform = vi.hoisted(() => ({ OS: 'android' }));
const nativeClient = vi.hoisted(() => vi.fn(() => ({ request: vi.fn() })));
const sessionWorkflow = vi.hoisted(() =>
  vi.fn(() => ({ sessions: { validateCurrent: vi.fn(async () => ({ status: 'none' })) } })),
);

vi.mock('react-native', () => ({ Platform: platform }));
vi.mock('../../../src/shared/http/http-composition', () => ({
  createMobileApplicationHttpClient: nativeClient,
}));
vi.mock('../../../src/auth/sessions/expo-session-workflow', () => ({
  createExpoSessionWorkflow: sessionWorkflow,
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
  expect(sessionWorkflow).toHaveBeenCalledExactlyOnceWith(
    origin,
    nativeClient.mock.results[0]!.value.request,
  );
});
