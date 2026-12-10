import type { ExpoConfig } from 'expo/config';
import appJson from './app.json';

const standard = appJson.expo as ExpoConfig;

export default function getAppConfig(): ExpoConfig {
  const profile = process.env.BUNNY_CRYPTO_QUALIFICATION;
  if (
    process.env.BUNNY_CRYPTO_HISTORICAL_REQUALIFICATION !== undefined ||
    process.env.BUNNY_CRYPTO_HISTORICAL_ENTRY !== undefined
  ) {
    throw new Error('The historical crypto qualification profile has been retired');
  }

  const publicProfile = process.env.EXPO_PUBLIC_BUNNY_CRYPTO_QUALIFICATION;
  const iosInitialization = process.env.BUNNY_IOS_INITIALIZATION;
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
