import type { Theme } from 'expo-router';
import { DarkTheme, DefaultTheme, ThemeProvider as RouterThemeProvider } from 'expo-router';
import type { ReactNode } from 'react';
import { createContext, use, useLayoutEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Appearance, StatusBar, StyleSheet, useColorScheme, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import type { ThemeMode } from '@bunny-talks/bunny-ui';
import { FeedbackBanner, spacing, ThemeProvider, themes } from '@bunny-talks/bunny-ui';
import type { AppearancePreference } from './appearance';
import {
  getAppearance,
  readAppearance,
  resolveAppearanceMode,
  writeAppearance,
} from './appearance';

// Keep a single write in flight, including across provider remounts.
let pendingWrite: Promise<boolean> | undefined;

const AppearanceContext = createContext<{
  preference: AppearancePreference | null;
  writeStatus: 'idle' | 'pending' | 'failed';
  writeFailure: number;
  choose: (value: AppearancePreference) => void;
  retry: () => void;
} | null>(null);

function routerTheme(base: Theme, mode: ThemeMode): Theme {
  const { background, surface, primary, text } = themes[mode].colors;
  return { ...base, colors: { ...base.colors, background, card: surface, primary, text } };
}

const routerThemes = {
  light: routerTheme(DefaultTheme, 'light'),
  dark: routerTheme(DarkTheme, 'dark'),
};

export function AppearanceProvider({
  children,
  onRootLayout,
}: {
  children: ReactNode;
  onRootLayout: () => void;
}) {
  const { t } = useTranslation();
  const [appearance, setAppearance] = useState(getAppearance);
  const [write, setWrite] = useState(pendingWrite);
  const [writeFailure, setWriteFailure] = useState(0);
  const scheme = useColorScheme();
  const preference = appearance.status === 'ready' ? appearance.preference : null;
  const mode = resolveAppearanceMode(appearance, scheme);
  const { colors } = themes[mode];

  useLayoutEffect(() => {
    Appearance.setColorScheme(preference === null || preference === 'system' ? 'auto' : preference);
  }, [preference]);

  useLayoutEffect(() => {
    setAppearance(getAppearance());
    if (!write) return;
    let active = true;
    void write.then((saved) => {
      if (!active) return;
      setAppearance(getAppearance());
      setWriteFailure((previous) => (saved ? 0 : previous + 1));
      setWrite(undefined);
    });
    return () => {
      active = false;
    };
  }, [write]);

  function choose(next: AppearancePreference) {
    if (preference === null || preference === next || pendingWrite || write) return;
    pendingWrite = writeAppearance(next)
      .then(
        () => true,
        () => false,
      )
      .finally(() => {
        pendingWrite = undefined;
      });
    setWrite(pendingWrite);
  }

  function retry() {
    setAppearance(readAppearance());
  }

  return (
    <AppearanceContext
      value={{
        preference,
        choose,
        retry,
        writeStatus: write ? 'pending' : writeFailure ? 'failed' : 'idle',
        writeFailure,
      }}
    >
      <ThemeProvider mode={mode}>
        <RouterThemeProvider value={routerThemes[mode]}>
          <View
            onLayout={onRootLayout}
            style={[styles.root, { backgroundColor: colors.background }]}
          >
            <StatusBar barStyle={mode === 'dark' ? 'light-content' : 'dark-content'} />
            <SafeAreaView style={styles.root}>
              {preference === null && (
                <View style={styles.feedback}>
                  <FeedbackBanner
                    message={t(($) => $.appearance.readNotice)}
                    dismissLabel={t(($) => $.common.dismiss)}
                    dismissAfterMs={8000}
                  />
                </View>
              )}
              {children}
            </SafeAreaView>
          </View>
        </RouterThemeProvider>
      </ThemeProvider>
    </AppearanceContext>
  );
}

export function useAppearanceSettings() {
  const settings = use(AppearanceContext);
  if (!settings) throw new Error('Missing appearance provider');
  return settings;
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  feedback: { paddingHorizontal: spacing.lg },
});
