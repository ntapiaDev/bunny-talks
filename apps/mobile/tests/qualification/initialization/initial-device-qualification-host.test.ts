import { afterEach, describe, expect, it, vi } from 'vitest';

afterEach(() => {
  vi.doUnmock('react-native');
  vi.doUnmock('../../../src/auth/sessions/expo-session-workflow');
  vi.doUnmock('../../../src/shared/http/http-composition');
  vi.doUnmock('../../../src/vault/bootstrap/initial-device-application');
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.resetModules();
});

async function loadHost(platform: string, profile: string, origin: string) {
  const createApplication = vi.fn(() => ({ close: vi.fn(async () => {}) }));
  const compose = vi.fn(() => ({ http: {}, sessions: {}, persistence: {} }));
  vi.doMock('../../../src/auth/sessions/expo-session-workflow', () => ({
    createExpoSessionWorkflow: compose,
  }));
  vi.doMock('../../../src/shared/http/http-composition', () => ({ mobilePasswordRange: vi.fn() }));
  vi.doMock('react-native', () => ({ Platform: { OS: platform } }));
  vi.doMock('../../../src/vault/bootstrap/initial-device-application', () => ({
    createInitialDeviceApplication: createApplication,
  }));
  vi.stubEnv('EXPO_PUBLIC_BUNNY_CRYPTO_QUALIFICATION', profile);
  vi.stubEnv('EXPO_PUBLIC_BUNNY_INITIALIZATION_HTTPS_ORIGIN', origin);
  vi.stubGlobal('__DEV__', false);
  vi.resetModules();
  const { initialDeviceQualificationHost } =
    await import('../../../qualification/initialization/initial-device-qualification-host');
  return { host: initialDeviceQualificationHost, createApplication, compose };
}

describe('initialization host profile gating', () => {
  it('activates the Android host for the explicit profile with __DEV__ false', async () => {
    const { host, createApplication, compose } = await loadHost(
      'android',
      'initialization',
      'https://10.0.2.2:30443',
    );
    expect(createApplication).toHaveBeenCalledOnce();
    expect(compose).toHaveBeenCalledWith(
      expect.objectContaining({ origin: 'https://10.0.2.2:30443' }),
    );
    expect(host.application).toBeDefined();
    expect(createApplication).toHaveBeenCalledWith(
      expect.objectContaining(compose.mock.results[0]!.value),
    );
  });

  it('uses the fixed iOS origin independently of the Android build setting', async () => {
    const { host, createApplication, compose } = await loadHost(
      'ios',
      'initialization',
      'https://10.0.2.2:30443',
    );
    expect(compose).toHaveBeenCalledWith(
      expect.objectContaining({ origin: 'https://localhost:30443' }),
    );
    expect(host.application).toBeDefined();
    expect(createApplication).toHaveBeenCalledWith(
      expect.objectContaining(compose.mock.results[0]!.value),
    );
  });

  it.each([
    ['android', 'synthetic', 'https://10.0.2.2:30443'],
    ['ios', 'synthetic', 'https://10.0.2.2:30443'],
    ['android', 'initialization', 'https://10.0.2.2:30444'],
  ])('keeps the host unavailable for %s, %s, %s', async (platform, profile, origin) => {
    const { host, createApplication } = await loadHost(platform, profile, origin);
    expect(createApplication).not.toHaveBeenCalled();
    expect(host.application).toBeUndefined();
  });
});
