import { Slot } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { useEffect } from 'react';
import { initializeLocalization, watchApplicationLanguage } from '../localization/i18n';
import { AppearanceProvider } from '../preferences/AppearanceProvider';

export { StartupError as ErrorBoundary } from '../localization/StartupError';

export const unstable_settings = { anchor: 'index' };

void SplashScreen.preventAutoHideAsync().catch(() => {
  console.warn('Could not hold the native splash screen.');
});

export default function RootLayout() {
  initializeLocalization();
  useEffect(watchApplicationLanguage, []);

  return (
    <AppearanceProvider onRootLayout={SplashScreen.hide}>
      <Slot />
    </AppearanceProvider>
  );
}
