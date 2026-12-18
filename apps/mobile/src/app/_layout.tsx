import { Slot } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { useEffect } from 'react';
import { AppState } from 'react-native';
import { authentication } from '../auth/product-authentication';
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
    const lifecycle = AppState.addEventListener('change', (state) => {
      if (state !== 'active') return;
      refreshSystemLanguage();
      authentication.reconcileOnForeground();
    });
    return () => {
      lifecycle.remove();
      stopLanguage();
    };
  }, []);

  return (
    <AppearanceProvider onRootLayout={SplashScreen.hide}>
      <Slot />
    </AppearanceProvider>
  );
}
