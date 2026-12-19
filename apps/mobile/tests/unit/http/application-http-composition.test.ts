import { expect, it, vi } from 'vitest';
import { createMobileApplicationHttpClient } from '../../../src/shared/http/http-composition';

const { platform, requireNativeModule } = vi.hoisted(() => ({
  platform: { OS: 'ios' },
  requireNativeModule: vi.fn(),
}));

vi.mock('react-native', () => ({ Platform: platform }));
vi.mock('expo', () => ({ requireNativeModule }));

const config = { origin: 'https://fixture.invalid', timeoutMs: 5000, maxResponseBytes: 50 };

it.each(['ios', 'web'])('refuses %s before loading the native module', (os) => {
  platform.OS = os;
  expect(() => createMobileApplicationHttpClient(config)).toThrow(
    expect.objectContaining({ kind: 'configuration', message: 'HTTP configuration' }),
  );
  expect(requireNativeModule).not.toHaveBeenCalled();
});

it('routes Android application requests through ApplicationHttps', async () => {
  platform.OS = 'android';
  const execute = vi.fn(async () => ({
    ok: true,
    status: 204,
    contentType: null,
    bytes: new ArrayBuffer(0),
  }));
  requireNativeModule.mockReturnValue({
    applicationOrigin: () => config.origin,
    reserve: () => 'fixture-id',
    execute,
    cancel: vi.fn(),
  });

  const client = createMobileApplicationHttpClient(config);
  await client.request({ method: 'GET', path: '/v1/fixture', expectedStatuses: [204] });
  expect(requireNativeModule).toHaveBeenCalledWith('ApplicationHttps');
  expect(execute).toHaveBeenCalledExactlyOnceWith(
    'fixture-id',
    'https://fixture.invalid/v1/fixture',
    'GET',
    { Accept: 'application/json' },
    null,
    50,
  );
});

it.each([{}, { applicationOrigin: () => 'https://another.invalid' }])(
  'refuses a missing or different Android APK origin before reserving a request',
  (native) => {
    platform.OS = 'android';
    const reserve = vi.fn();
    requireNativeModule.mockReturnValue({ ...native, reserve });
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.stubGlobal('__DEV__', true);
    try {
      expect(() => createMobileApplicationHttpClient(config)).toThrow('HTTP configuration');
      expect(warn).toHaveBeenCalledWith(
        expect.stringContaining('Check Metro and the installed APK'),
      );
      expect(reserve).not.toHaveBeenCalled();
    } finally {
      warn.mockRestore();
      vi.unstubAllGlobals();
    }
  },
);

it('requires the exact native admission on the iOS Initialization profile', async () => {
  platform.OS = 'ios';
  requireNativeModule.mockClear();
  vi.stubEnv('EXPO_PUBLIC_BUNNY_CRYPTO_QUALIFICATION', 'initialization');
  try {
    expect(() => createMobileApplicationHttpClient(config)).toThrow('HTTP configuration');
    expect(requireNativeModule).not.toHaveBeenCalled();
    const settings = { ...config, origin: 'https://localhost:30443' };
    const initializationOrigin = vi.fn<() => string | null>(() => null);
    const execute = vi.fn(async () => ({
      ok: true,
      status: 204,
      contentType: null,
      bytes: new ArrayBuffer(0),
    }));
    requireNativeModule.mockReturnValue({
      initializationOrigin,
      reserve: () => 'fixture-id',
      execute,
      cancel: vi.fn(),
    });
    expect(() => createMobileApplicationHttpClient(settings)).toThrow('HTTP configuration');
    expect(execute).not.toHaveBeenCalled();
    initializationOrigin.mockReturnValue(settings.origin);
    await createMobileApplicationHttpClient(settings).request({
      method: 'GET',
      path: '/v1/session',
      expectedStatuses: [204],
    });
    expect(execute).toHaveBeenCalledOnce();
  } finally {
    vi.unstubAllEnvs();
  }
});
