import type * as React from 'react';
import { expect, it, vi } from 'vitest';
import type { FeedbackBanner, Radio } from '@bunny-talks/bunny-ui';
import { en } from '../../../src/localization/en';
import { chooseLanguage, getLanguagePreference } from '../../../src/preferences/language';
import { LanguageSettings } from '../../../src/preferences/LanguageSettings';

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
vi.mock('@bunny-talks/bunny-ui', () => ({
  Button: 'Button',
  FeedbackBanner: 'FeedbackBanner',
  Radio: 'Radio',
  Section: 'Section',
  Text: 'Text',
}));

it('marks the active automatic language as selected and saves it when pressed', async () => {
  const screen = LanguageSettings();
  type RadioElement = React.ReactElement<React.ComponentProps<typeof Radio>>;
  const optionGroup = screen.props.children as React.ReactElement<{
    children: [RadioElement[], unknown];
  }>;
  const [choices] = optionGroup.props.children;
  expect(choices.map(({ props }) => [props.label, props.selected])).toEqual([
    ['Français', true],
    ['English', false],
  ]);
  expect(getLanguagePreference()).toMatchObject({ preference: null });
  expect(setItemAsync).not.toHaveBeenCalled();

  choices[0]?.props.onPress?.();
  expect(setItemAsync).toHaveBeenCalledExactlyOnceWith('language', 'fr');
  await Promise.resolve();
  expect(getLanguagePreference()).toMatchObject({ preference: 'fr', writeStatus: 'idle' });
});

it('renders a new banner occurrence for each failed language write', async () => {
  const snapshot = getLanguagePreference();
  const next = snapshot.status === 'ready' && snapshot.preference === 'en' ? 'fr' : 'en';
  setItemAsync.mockRejectedValueOnce(new Error('Write failed'));
  await chooseLanguage(next);

  function renderedNotice() {
    type Banner = React.ReactElement<React.ComponentProps<typeof FeedbackBanner>>;
    const group = LanguageSettings().props.children as React.ReactElement<{
      children: [unknown, Banner | false];
    }>;
    return group.props.children[1];
  }

  const first = renderedNotice();
  expect(first).toMatchObject({ props: { message: en.language.saveFailure } });
  setItemAsync.mockRejectedValueOnce(new Error('Write failed again'));
  await chooseLanguage(next);

  const second = renderedNotice();
  expect(second).toMatchObject({ props: { message: en.language.saveFailure } });
  expect(first && first.key).toBe('1');
  expect(second && second.key).toBe('2');
});
