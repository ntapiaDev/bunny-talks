import type { Theme } from 'expo-router';
import { DarkTheme, DefaultTheme, ThemeProvider as RouterThemeProvider } from 'expo-router';
import type { ReactNode } from 'react';
import { useLayoutEffect, useSyncExternalStore } from 'react';
import { useTranslation } from 'react-i18next';
import { Appearance, StatusBar, StyleSheet, useColorScheme, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import type { ThemeMode } from '@bunny-talks/bunny-ui';
import { FeedbackBanner, spacing, ThemeProvider, themes } from '@bunny-talks/bunny-ui';
import { getAppearance, resolveAppearanceMode, subscribeAppearance } from './appearance';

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
  const appearance = useSyncExternalStore(subscribeAppearance, getAppearance);
  const scheme = useColorScheme();
  const preference = appearance.status === 'ready' ? appearance.preference : null;
  const mode = resolveAppearanceMode(appearance, scheme);
  const { colors } = themes[mode];

  useLayoutEffect(() => {
    Appearance.setColorScheme(preference === null || preference === 'system' ? 'auto' : preference);
  }, [preference]);

  return (
    <ThemeProvider mode={mode}>
      <RouterThemeProvider value={routerThemes[mode]}>
        <View onLayout={onRootLayout} style={[styles.root, { backgroundColor: colors.background }]}>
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
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  feedback: { paddingHorizontal: spacing.lg },
});
