import type { ReactElement } from 'react';
import { expect, it, vi } from 'vitest';
import Layout, { ErrorBoundary } from '../../../src/app/_layout';

const hide = vi.hoisted(() => vi.fn());
vi.mock('expo-router', () => ({ Slot: 'Slot' }));
vi.mock('expo-splash-screen', () => ({ hide, preventAutoHideAsync: async () => true }));
vi.mock('react-native', () => ({
  StatusBar: 'StatusBar',
  StyleSheet: { create: (styles: unknown) => styles },
  useColorScheme: () => 'light',
}));
vi.mock('react-native-safe-area-context', () => ({ SafeAreaView: 'SafeAreaView' }));
vi.mock('@bunny-talks/bunny-ui', () => ({
  Button: 'Button',
  Screen: 'Screen',
  Text: 'Text',
  ThemeProvider: 'ThemeProvider',
  spacing: { lg: 16 },
  themes: {
    light: { colors: { background: '#EDF3FA' } },
    dark: { colors: { background: '#182231' } },
  },
}));
vi.mock('../../../src/preferences/AppearanceProvider', () => ({
  AppearanceProvider: 'AppearanceProvider',
}));
vi.mock('../../../src/preferences/display-preferences', () => ({
  getDisplayPreferencesStorage: () => ({ getItemSync: () => 'dark' }),
}));
vi.mock('../../../src/localization/i18n', () => ({
  initializeLocalization: () => {
    throw new Error('private initialization diagnostic');
  },
  watchApplicationLanguage: vi.fn(),
}));
vi.mock('../../../src/localization/language-selection', () => ({
  getApplicationLanguage: () => 'fr',
}));

it('uses the saved dark appearance and releases the splash when startup fails before the product layout', () => {
  expect(() => Layout()).toThrow('private initialization diagnostic');
  const retry = vi.fn(async () => {});
  const element = ErrorBoundary({ retry, error: new Error('private initialization diagnostic') });
  const surface = element.props.children as ReactElement<{
    onLayout: () => void;
    style: unknown[];
    children: [
      ReactElement<{ barStyle: string }>,
      ReactElement<{
        gap: number;
        children: [
          ReactElement<{ children: string }>,
          ReactElement<{ label: string; onPress: () => void }>,
        ];
      }>,
    ];
  }>;
  const [statusBar, screen] = surface.props.children;
  const [message, button] = screen.props.children;
  expect(element.props.mode).toBe('dark');
  expect(surface.type).toBe('SafeAreaView');
  expect(surface.props.style).toContainEqual({ backgroundColor: '#182231' });
  expect(statusBar.props.barStyle).toBe('light-content');
  expect(screen).toMatchObject({ type: 'Screen', props: { gap: 16 } });
  expect(message.props.children).toBe('Bunny Talks n’a pas pu ouvrir cet écran.');
  expect(button.props.label).toBe('Réessayer');
  expect(JSON.stringify(element)).not.toContain('private initialization diagnostic');
  surface.props.onLayout();
  button.props.onPress();
  expect(hide).toHaveBeenCalledTimes(1);
  expect(retry).toHaveBeenCalledTimes(1);
});
