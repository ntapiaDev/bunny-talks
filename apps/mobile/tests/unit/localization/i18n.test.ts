import { getI18n } from 'react-i18next';
import { afterEach, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  language: 'fr' as 'fr' | 'en',
  preference: null as 'fr' | 'en' | null,
  onPreference: undefined as undefined | (() => void),
  onAppState: undefined as undefined | ((state: string) => void),
}));
const unsubscribe = vi.hoisted(() => vi.fn());
const remove = vi.hoisted(() => vi.fn());
vi.mock('../../../src/localization/language-selection', () => ({
  getApplicationLanguage: () => state.preference ?? state.language,
}));
vi.mock('../../../src/preferences/language', () => ({
  getLanguagePreference: () => ({ status: 'ready', preference: state.preference }),
  subscribeLanguagePreference(listener: () => void) {
    state.onPreference = listener;
    return unsubscribe;
  },
}));
vi.mock('react-native', () => ({
  AppState: {
    addEventListener(_type: string, listener: (state: string) => void) {
      state.onAppState = listener;
      return { remove };
    },
  },
}));

afterEach(() => vi.resetAllMocks());

it('provides synchronous local translations and updates subscribers with the same engine', async () => {
  const { initializeLocalization, watchApplicationLanguage } =
    await import('../../../src/localization/i18n');

  initializeLocalization();
  const engine = getI18n();
  expect(engine.t(($) => $.appearance.title)).toBe('Apparence');
  const updated = vi.fn();
  engine.on('languageChanged', updated);

  const stop = watchApplicationLanguage();
  state.language = 'en';
  state.onAppState?.('background');
  expect(updated).not.toHaveBeenCalled();
  state.onAppState?.('active');
  expect(updated).toHaveBeenLastCalledWith('en');
  expect(engine.t(($) => $.appearance.title)).toBe('Appearance');

  state.preference = 'fr';
  state.onPreference?.();
  state.onAppState?.('active');
  expect(updated.mock.calls).toEqual([['en'], ['fr']]);
  expect(engine.t(($) => $.appearance.title)).toBe('Apparence');
  initializeLocalization();
  expect(getI18n()).toBe(engine);
  stop();
  engine.off('languageChanged', updated);
  expect(unsubscribe).toHaveBeenCalledTimes(1);
  expect(remove).toHaveBeenCalledTimes(1);
});
