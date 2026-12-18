import { Slot } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { useEffect } from 'react';
import { AppState } from 'react-native';
import {
  resumeProductAuthentication,
  suspendProductAuthentication,
} from '../auth/product-authentication';
import {
  initializeLocalization,
  refreshSystemLanguage,
  watchApplicationLanguage,
} from '../localization/i18n';
import { AppearanceProvider } from '../preferences/AppearanceProvider';

export { StartupError as ErrorBoundary } from '../localization/StartupError';

export const unstable_settings = { anchor: 'index' };

void SplashScreen.preventAutoHideAsync().catch(() => {
  console.warn('Could not hold the native splash screen.');
});

export default function RootLayout() {
  initializeLocalization();
  useEffect(() => {
    const stopLanguage = watchApplicationLanguage();
    if (AppState.currentState === 'background' || AppState.currentState === 'inactive')
      suspendProductAuthentication();
    else resumeProductAuthentication();
    const lifecycle = AppState.addEventListener('change', (state) => {
      if (state !== 'active') {
        suspendProductAuthentication();
        return;
      }
      refreshSystemLanguage();
      resumeProductAuthentication();
    });
    return () => {
      lifecycle.remove();
      suspendProductAuthentication();
      stopLanguage();
    };
  }, []);

  return (
    <AppearanceProvider onRootLayout={SplashScreen.hide}>
      <Slot />
    </AppearanceProvider>
  );
}
