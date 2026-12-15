import { Slot } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { AppearanceProvider } from '../preferences/AppearanceProvider';

void SplashScreen.preventAutoHideAsync().catch(() => {
  console.warn('Could not hold the native splash screen.');
});

export default function RootLayout() {
  return (
    <AppearanceProvider onRootLayout={SplashScreen.hide}>
      <Slot />
    </AppearanceProvider>
  );
}
