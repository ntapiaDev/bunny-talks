import { Slot } from 'expo-router';
import { AppearanceProvider } from '../preferences/AppearanceProvider';

export default function RootLayout() {
  return (
    <AppearanceProvider>
      <Slot />
    </AppearanceProvider>
  );
}
