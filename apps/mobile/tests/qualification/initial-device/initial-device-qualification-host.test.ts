import { afterEach, describe, expect, it, vi } from 'vitest';

afterEach(() => {
  vi.doUnmock('react-native');
  vi.doUnmock('../../../src/vault/bootstrap/initial-device-application');
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.resetModules();
});

async function loadHost(platform: string, profile: string, origin: string) {
  const createApplication = vi.fn(() => ({ close: vi.fn(async () => {}) }));
  vi.doMock('react-native', () => ({ Platform: { OS: platform } }));
  vi.doMock('../../../src/vault/bootstrap/initial-device-application', () => ({
    createInitialDeviceApplication: createApplication,
  }));
  vi.stubEnv('EXPO_PUBLIC_BUNNY_CRYPTO_QUALIFICATION', profile);
  vi.stubEnv('EXPO_PUBLIC_BUNNY_INITIALIZATION_HTTPS_ORIGIN', origin);
  vi.stubGlobal('__DEV__', false);
  vi.resetModules();
  const { initialDeviceQualificationHost } =
    await import('../../../qualification/crypto/composition/initial-device-qualification-host');
  return { host: initialDeviceQualificationHost, createApplication };
}

describe('initialization host profile gating', () => {
  it('activates the Android host for the explicit profile with __DEV__ false', async () => {
    const { host, createApplication } = await loadHost(
      'android',
      'initialization',
      'https://10.0.2.2:30443',
    );
    expect(createApplication).toHaveBeenCalledOnce();
    expect(createApplication).toHaveBeenCalledWith(
      expect.objectContaining({ origin: 'https://10.0.2.2:30443' }),
    );
    expect(host.application).toBeDefined();
  });

  it('uses the fixed iOS origin independently of the Android build setting', async () => {
    const { host, createApplication } = await loadHost(
      'ios',
      'initialization',
      'https://10.0.2.2:30443',
    );
    expect(createApplication).toHaveBeenCalledWith(
      expect.objectContaining({ origin: 'https://localhost:30443' }),
    );
    expect(host.application).toBeDefined();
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
