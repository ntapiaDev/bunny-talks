import type * as React from 'react';
import { expect, it, vi } from 'vitest';
import { en } from '../../../src/localization/en';
import { getLanguagePreference } from '../../../src/preferences/language';
import { LanguageSettings } from '../../../src/preferences/LanguageSettings';
import type { PreferenceButton } from '../../../src/preferences/PreferenceControls';

const setItemAsync = vi.hoisted(() => vi.fn(async () => {}));
vi.mock('../../../src/preferences/display-preferences', () => ({
  getDisplayPreferencesStorage: () => ({ getItemSync: () => null, setItemAsync }),
}));
vi.mock('react', async (importOriginal) => ({
  ...(await importOriginal<typeof React>()),
  useSyncExternalStore: (_subscribe: unknown, getSnapshot: () => unknown) => getSnapshot(),
}));
vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    i18n: { resolvedLanguage: 'fr' },
    t: (selector: (catalog: typeof en) => string) => selector(en),
  }),
}));
vi.mock('react-native', () => ({ Text: 'Text' }));
vi.mock('@bunny-talks/bunny-ui', () => ({
  FeedbackBanner: 'FeedbackBanner',
  typography: {},
  useTheme: () => ({ colors: {} }),
}));
vi.mock('../../../src/preferences/PreferenceControls', () => ({
  PreferenceButton: 'PreferenceButton',
  PreferenceGroup: 'PreferenceGroup',
}));

it('marks the active automatic language as selected and saves it when pressed', async () => {
  const screen = LanguageSettings();
  type Button = React.ReactElement<React.ComponentProps<typeof PreferenceButton>>;
  const optionGroup = screen.props.children as React.ReactElement<{
    children: [Button[], unknown];
  }>;
  const [choices] = optionGroup.props.children;
  expect(choices.map(({ props }) => [props.label, props.selected])).toEqual([
    ['Français', true],
    ['English', false],
  ]);
  expect(getLanguagePreference()).toMatchObject({ preference: null });
  expect(setItemAsync).not.toHaveBeenCalled();

  choices[0]!.props.onPress();
  expect(setItemAsync).toHaveBeenCalledExactlyOnceWith('language', 'fr');
  await Promise.resolve();
  expect(getLanguagePreference()).toMatchObject({ preference: 'fr', writeStatus: 'idle' });
});
