import { execFileSync } from 'node:child_process';
import { closeSync, mkdtempSync, openSync, readFileSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { getConfig } from 'expo/config';
import type { ExportedConfig } from 'expo/config-plugins';
import { afterEach, expect, it, vi } from 'vitest';
import getAppConfig from '../../../app.config';
import manifest from '../../../package.json';
import androidProfiles from '../../../qualification/android/profiles.json';

const mobile = resolve(import.meta.dirname, '../../..');
const resolveExpo = createRequire(import.meta.url).resolve;
const profileEnvironment = {
  BUNNY_ANDROID_HTTPS_PROFILE: undefined,
  BUNNY_IOS_INITIALIZATION: undefined,
  BUNNY_CRYPTO_QUALIFICATION: undefined,
  EXPO_PUBLIC_BUNNY_CRYPTO_QUALIFICATION: undefined,
  EXPO_PUBLIC_BUNNY_API_ORIGIN: undefined,
  EXPO_PUBLIC_BUNNY_INITIALIZATION_HTTPS_ORIGIN: undefined,
};

afterEach(() => vi.unstubAllEnvs());

function readExpoOutput(binary: string, args: string[], overrides: Record<string, string> = {}) {
  const directory = mkdtempSync(join(tmpdir(), 'bunny-expo-config-'));
  const output = join(directory, 'output.json');
  const errors = join(directory, 'errors.log');
  try {
    const descriptor = openSync(output, 'wx', 0o600);
    const stderr = openSync(errors, 'wx', 0o600);
    try {
      execFileSync(process.execPath, [resolveExpo(binary), ...args, '--json'], {
        cwd: mobile,
        env: {
          ...process.env,
          ...profileEnvironment,
          ...overrides,
          EXPO_OFFLINE: '1',
          EXPO_NO_DOTENV: '1',
          EXPO_NO_GIT_STATUS: '1',
        },
        stdio: ['ignore', descriptor, stderr],
      });
    } catch (error) {
      throw new Error(readFileSync(errors, 'utf8'), { cause: error });
    } finally {
      closeSync(stderr);
      closeSync(descriptor);
    }
    return JSON.parse(readFileSync(output, 'utf8'));
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

it('resolves the standard Expo identity, minimum iOS and ATS settings', () => {
  const config = readExpoOutput('expo/bin/cli', ['config', '--type', 'introspect']);
  const { android, ios } = config._internal.modResults;
  expect(manifest.main).toBe('index.ts');
  expect(config.name).toBe('Bunny Talks');
  expect(config.slug).toBe('bunny-talks');
  expect(config.scheme).toBe('bunnytalks');
  expect(config.sdkVersion).toBe('58.0.0');
  expect(config.extra?.eas?.projectId).toBeUndefined();
  expect(config.extra?.router?.sitemap).toBe(false);
  expect(config.ios.bundleIdentifier).toBe('fr.bunnytalks.mobile');
  expect(config.android.package).toBe('fr.bunnytalks.mobile');
  expect(ios.podfileProperties).toMatchObject({
    'ios.deploymentTarget': '16.4',
    'expo.sqlite.useSQLCipher': 'true',
  });
  expect(ios.infoPlist.BunnyApplicationHttpsOrigin).toBeUndefined();
  expect(ios.infoPlist.NSUserActivityTypes).toContain(
    '$(PRODUCT_BUNDLE_IDENTIFIER).expo.index_route',
  );
  expect(ios.infoPlist.NSAppTransportSecurity).toEqual({ NSAllowsArbitraryLoads: false });
  expect(ios.infoPlist.UIUserInterfaceStyle).toBe('Automatic');
  expect(ios.infoPlist.UILaunchStoryboardName).toBe('SplashScreen');
  expect(ios.infoPlist.UIAppFonts).toEqual([
    'Nunito-SemiBold.ttf',
    'Nunito-Bold.ttf',
    'NunitoSans-Regular.ttf',
    'NunitoSans-SemiBold.ttf',
  ]);
  expect(ios.infoPlist.CFBundleLocalizations).toBeUndefined();
  expect(android.strings.resources.string).toContainEqual(
    expect.objectContaining({
      $: expect.objectContaining({ name: 'expo_system_ui_user_interface_style' }),
      _: 'automatic',
    }),
  );
  expect(android.colors.resources.color).toContainEqual({
    $: { name: 'splashscreen_background' },
    _: '#EDF3FA',
  });
  expect(android.colorsNight.resources.color).toContainEqual({
    $: { name: 'splashscreen_background' },
    _: '#182231',
  });
  expect(JSON.stringify(config.plugins)).not.toContain('qualification');
});

it('preserves the Standard identity and applies Debug preview protection with the Expo splash plugin', async () => {
  for (const [name, value] of Object.entries(profileEnvironment)) vi.stubEnv(name, value);
  expect((getAppConfig() as ExportedConfig).mods?.android?.mainActivity).toBeUndefined();
  vi.stubEnv('BUNNY_ANDROID_HTTPS_PROFILE', 'standard');
  expect(getAppConfig).toThrow('Invalid Standard Debug HTTPS profile');
  vi.stubEnv('EXPO_PUBLIC_BUNNY_API_ORIGIN', androidProfiles.qualificationOrigin);
  const config: ExportedConfig = getConfig(mobile, { isModdedConfig: true }).exp;
  expect(config).toMatchObject({
    name: 'Bunny Talks',
    slug: 'bunny-talks',
    scheme: 'bunnytalks',
    android: { package: 'fr.bunnytalks.mobile' },
  });
  const mainActivity = config.mods?.android?.mainActivity;
  if (!mainActivity) throw new Error('Missing Standard Debug MainActivity mod');
  const fixture = {
    ...config,
    modRawConfig: config,
    modRequest: {
      projectRoot: mobile,
      platformProjectRoot: join(mobile, 'android'),
      platform: 'android' as const,
      modName: 'mainActivity',
      introspect: false,
    },
    modResults: {
      path: 'MainActivity.kt',
      language: 'kt' as const,
      contents: execFileSync(
        'tar',
        [
          '-xOzf',
          resolveExpo('expo/template.tgz'),
          'package/android/app/src/main/java/com/helloworld/MainActivity.kt',
        ],
        { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] },
      ),
    },
  };
  const generated = await mainActivity(fixture);
  const expected = [
    '    SplashScreenManager.registerOnActivity(this)',
    '    // @generated end expo-splashscreen',
    '    if (BuildConfig.DEBUG && Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {',
    '      setRecentsScreenshotEnabled(false)',
    '    }',
    '    super.onCreate(null)',
  ].join('\n');
  const contents = generated.modResults.contents;
  expect(contents).toContain('import android.os.Build');
  expect(contents).toContain('import expo.modules.splashscreen.SplashScreenManager');
  expect(contents).toContain('BuildConfig.IS_NEW_ARCHITECTURE_ENABLED');
  expect(contents).toContain(expected);
  expect((await mainActivity(generated)).modResults.contents).toBe(contents);
  vi.stubEnv('BUNNY_CRYPTO_QUALIFICATION', 'initialization');
  expect(getAppConfig).toThrow('Invalid Standard Debug HTTPS profile');
});

it('resolves isolated synthetic crypto qualification identities without an Initialization origin', () => {
  const config = readExpoOutput('expo/bin/cli', ['config', '--type', 'introspect'], {
    BUNNY_CRYPTO_QUALIFICATION: 'synthetic',
  });
  expect(config.android.package).toBe(androidProfiles.profiles['synthetic-release'].package);
  expect(config.ios.bundleIdentifier).toBe('fr.bunnytalks.mobile.cryptoqualification');
  expect(config._internal.modResults.ios.infoPlist.BunnyApplicationHttpsOrigin).toBeUndefined();
});

it('resolves the initialization identity independently of standard', () => {
  const config = readExpoOutput('expo/bin/cli', ['config', '--type', 'public'], {
    BUNNY_CRYPTO_QUALIFICATION: 'initialization',
    EXPO_PUBLIC_BUNNY_CRYPTO_QUALIFICATION: 'initialization',
  });
  expect(config.android.package).toBe('fr.bunnytalks.mobile.cryptoinitialization');
  expect(config.ios.bundleIdentifier).toBe('fr.bunnytalks.mobile');
});

it('resolves a dedicated iOS Initialization origin', () => {
  const config = readExpoOutput('expo/bin/cli', ['config', '--type', 'introspect'], {
    BUNNY_IOS_INITIALIZATION: '1',
    BUNNY_CRYPTO_QUALIFICATION: 'initialization',
    EXPO_PUBLIC_BUNNY_CRYPTO_QUALIFICATION: 'initialization',
  });
  const plist = config._internal.modResults.ios.infoPlist;
  expect(config.ios.bundleIdentifier).toBe('fr.bunnytalks.mobile.cryptoinitialization');
  expect(plist.NSUserActivityTypes).toContain('$(PRODUCT_BUNDLE_IDENTIFIER).expo.index_route');
  expect(plist.BunnyApplicationHttpsOrigin).toBe('https://localhost:30443');
  expect(plist.NSAppTransportSecurity).toEqual({ NSAllowsArbitraryLoads: false });
  vi.stubEnv('BUNNY_IOS_INITIALIZATION', '1');
  vi.stubEnv('BUNNY_CRYPTO_QUALIFICATION', 'synthetic');
  expect(() => getAppConfig()).toThrow('Invalid iOS Initialization profile');
});

const invalidProfile = 'Invalid crypto qualification profile';

it.each([
  [{ BUNNY_CRYPTO_QUALIFICATION: 'historical' }, invalidProfile],
  [{ EXPO_PUBLIC_BUNNY_CRYPTO_QUALIFICATION: 'historical' }, invalidProfile],
  [
    {
      BUNNY_CRYPTO_QUALIFICATION: 'synthetic',
      EXPO_PUBLIC_BUNNY_CRYPTO_QUALIFICATION: 'historical',
    },
    invalidProfile,
  ],
] as const)('rejects invalid qualification settings %j', (env, message) => {
  for (const [name, value] of Object.entries({ ...profileEnvironment, ...env })) {
    vi.stubEnv(name, value);
  }
  expect(getAppConfig).toThrow(message);
});

it('rejects contradictory qualification selectors through Expo CLI', () => {
  expect(() =>
    readExpoOutput('expo/bin/cli', ['config', '--type', 'public'], {
      BUNNY_CRYPTO_QUALIFICATION: 'initialization',
      EXPO_PUBLIC_BUNNY_CRYPTO_QUALIFICATION: 'synthetic',
    }),
  ).toThrow(invalidProfile);
});

it('resolves the shared native modules on Apple and Android', () => {
  const apple = readExpoOutput('expo/bin/autolinking', ['resolve', '--platform', 'apple']);
  expect(apple.modules).toContainEqual(
    expect.objectContaining({
      packageName: 'application-https',
      pods: [
        {
          podName: 'ApplicationHttps',
          podspecDir: resolve(mobile, 'modules/application-https/ios'),
        },
      ],
      swiftModuleNames: ['ApplicationHttps'],
      modules: [{ name: null, class: 'ApplicationHttpsModule' }],
      debugOnly: false,
    }),
  );
  expect(apple.modules).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        packageName: 'expo-sqlite',
        pods: [expect.objectContaining({ podName: 'ExpoSQLite' })],
      }),
      expect.objectContaining({
        packageName: 'expo-secure-store',
        pods: [expect.objectContaining({ podName: 'ExpoSecureStore' })],
      }),
      expect.objectContaining({
        packageName: 'installation-backup',
        modules: [{ name: null, class: 'InstallationBackupModule' }],
      }),
    ]),
  );
  const android = readExpoOutput('expo/bin/autolinking', ['resolve', '--platform', 'android']);
  for (const { modules } of [apple, android]) {
    for (const name of ['expo-font', 'expo-localization', 'expo-splash-screen', 'expo-system-ui']) {
      expect(
        modules.filter(({ packageName }: { packageName: string }) => packageName === name),
        name,
      ).toHaveLength(1);
    }
  }
  expect(
    android.modules.map(({ packageName }: { packageName: string }) => packageName),
  ).not.toContain('installation-backup');
  for (const packageName of [
    'expo-sqlite',
    'expo-secure-store',
    'expo-file-system',
    '@sonnetstationsolutions/expo-argon2',
  ]) {
    expect(
      android.modules.filter((entry: { packageName: string }) => entry.packageName === packageName),
    ).toHaveLength(1);
  }
  expect(android.modules).toContainEqual(
    expect.objectContaining({
      packageName: 'application-https',
      projects: [
        expect.objectContaining({
          sourceDir: resolve(mobile, 'modules/application-https/android'),
          modules: [
            { classifier: 'fr.bunnytalks.applicationhttps.ApplicationHttpsModule', name: null },
          ],
        }),
      ],
    }),
  );
});
