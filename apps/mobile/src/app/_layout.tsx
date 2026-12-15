import { useFonts } from 'expo-font';
import { Slot } from 'expo-router';
import { useEffect, useState } from 'react';
import { fontAssets } from '@bunny-talks/bunny-ui/fonts';
import { AppearanceProvider } from '../preferences/AppearanceProvider';

const fontStartupTimeoutMs = 5000;

export default function RootLayout() {
  const [fontsLoaded, fontError] = useFonts(fontAssets);
  const [fontWaitExpired, setFontWaitExpired] = useState(false);

  useEffect(() => {
    if (fontWaitExpired) return;
    if (fontError) {
      console.warn('Some Bunny UI fonts could not be loaded. Missing faces use system fonts.');
      return;
    }
    if (fontsLoaded) return;

    const timer = setTimeout(() => {
      console.warn('Bunny UI font loading exceeded the startup deadline. Opening the application.');
      setFontWaitExpired(true);
    }, fontStartupTimeoutMs);
    return () => clearTimeout(timer);
  }, [fontError, fontsLoaded, fontWaitExpired]);

  if (!fontsLoaded && !fontError && !fontWaitExpired) return null;

  return (
    <AppearanceProvider>
      <Slot />
    </AppearanceProvider>
  );
}
