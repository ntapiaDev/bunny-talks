import type { ExpoConfig } from 'expo/config';
import { withMainActivity } from 'expo/config-plugins';
import appJson from './app.json';
import { qualificationOrigin } from './qualification/android/profiles.json';

const standard = appJson.expo as ExpoConfig;

export default function getAppConfig(): ExpoConfig {
  const profile = process.env.BUNNY_CRYPTO_QUALIFICATION;
  const publicProfile = process.env.EXPO_PUBLIC_BUNNY_CRYPTO_QUALIFICATION;
  const iosInitialization = process.env.BUNNY_IOS_INITIALIZATION;
  if (process.env.BUNNY_ANDROID_HTTPS_PROFILE === 'standard') {
    if (
      profile !== undefined ||
      publicProfile !== undefined ||
      iosInitialization !== undefined ||
      process.env.EXPO_PUBLIC_BUNNY_INITIALIZATION_HTTPS_ORIGIN !== undefined ||
      process.env.EXPO_PUBLIC_BUNNY_API_ORIGIN !== qualificationOrigin
    ) {
      throw new Error('Invalid Standard Debug HTTPS profile');
    }
    return withMainActivity({ ...standard }, (config) => {
      const { contents, language } = config.modResults;
      const onCreate = '    super.onCreate(null)';
      const protectPreview = '      setRecentsScreenshotEnabled(false)';
      if (language !== 'kt' || contents.split(onCreate).length !== 2) {
        throw new Error('Unsupported Standard Debug MainActivity template');
      }
      if (!contents.includes(protectPreview)) {
        config.modResults.contents = contents.replace(
          onCreate,
          [
            '    if (BuildConfig.DEBUG && Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {',
            protectPreview,
            '    }',
            onCreate,
          ].join('\n'),
        );
      }
      return config;
    });
  }
  if (
    iosInitialization !== undefined &&
    (iosInitialization !== '1' || profile !== 'initialization')
  ) {
    throw new Error('Invalid iOS Initialization profile');
  }
  if (profile === undefined && publicProfile === undefined) return standard;
  if (
    (profile !== 'synthetic' && profile !== 'initialization') ||
    (publicProfile !== undefined && publicProfile !== profile)
  ) {
    throw new Error('Invalid crypto qualification profile');
  }

  if (profile === 'initialization') {
    return {
      ...standard,
      android: { ...standard.android, package: 'fr.bunnytalks.mobile.cryptoinitialization' },
      ...(iosInitialization === '1' && {
        ios: {
          ...standard.ios,
          bundleIdentifier: 'fr.bunnytalks.mobile.cryptoinitialization',
          infoPlist: {
            ...standard.ios?.infoPlist,
            BunnyApplicationHttpsOrigin: 'https://localhost:30443',
          },
        },
      }),
    };
  }
  return {
    ...standard,
    android: { ...standard.android, package: 'fr.bunnytalks.mobile.cryptoqualification' },
    ios: { ...standard.ios, bundleIdentifier: 'fr.bunnytalks.mobile.cryptoqualification' },
  };
}
