import type { ErrorBoundaryProps } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar, StyleSheet, useColorScheme } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { ScreenHeading, spacing, ThemeProvider, themes } from '@bunny-talks/bunny-ui';
import { getAppearance, resolveAppearanceMode } from '../preferences/appearance';
import { PreferenceButton } from '../preferences/PreferenceControls';
import { en } from './en';
import { fr } from './fr';
import { getApplicationLanguage } from './language-selection';

export function StartupError({ retry }: ErrorBoundaryProps) {
  const system = useColorScheme();
  const mode = resolveAppearanceMode(getAppearance(), system);
  const messages = getApplicationLanguage() === 'fr' ? fr : en;
  return (
    <ThemeProvider mode={mode}>
      <SafeAreaView
        onLayout={SplashScreen.hide}
        style={[styles.content, { backgroundColor: themes[mode].colors.background }]}
      >
        <StatusBar barStyle={mode === 'dark' ? 'light-content' : 'dark-content'} />
        <ScreenHeading>{messages.errors.startup}</ScreenHeading>
        <PreferenceButton label={messages.common.retry} onPress={() => void retry()} />
      </SafeAreaView>
    </ThemeProvider>
  );
}

const styles = StyleSheet.create({ content: { flex: 1, gap: spacing.lg, padding: spacing.lg } });
