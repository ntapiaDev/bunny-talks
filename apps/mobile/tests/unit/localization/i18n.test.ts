import { getI18n } from 'react-i18next';
import { afterEach, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  language: 'fr' as 'fr' | 'en',
  preference: null as 'fr' | 'en' | null,
  writeStatus: 'idle' as 'idle' | 'pending' | 'failed',
  onPreference: undefined as undefined | (() => void),
}));
const unsubscribe = vi.hoisted(() => vi.fn());
const getApplicationLanguage = vi.hoisted(() => vi.fn(() => state.preference ?? state.language));
vi.mock('../../../src/localization/language-selection', () => ({
  getApplicationLanguage,
}));
vi.mock('../../../src/preferences/language', () => ({
  getLanguagePreference: () => ({
    status: 'ready',
    preference: state.preference,
    writeStatus: state.writeStatus,
  }),
  subscribeLanguagePreference(listener: () => void) {
    state.onPreference = listener;
    return unsubscribe;
  },
}));
afterEach(() => vi.resetAllMocks());

it('provides synchronous local translations and updates subscribers with the same engine', async () => {
  const { initializeLocalization, refreshSystemLanguage, watchApplicationLanguage } =
    await import('../../../src/localization/i18n');

  initializeLocalization();
  const engine = getI18n();
  expect(engine.t(($) => $.appearance.title)).toBe('Apparence');
  const updated = vi.fn();
  engine.on('languageChanged', updated);

  const stop = watchApplicationLanguage();
  state.language = 'en';
  expect(updated).not.toHaveBeenCalled();
  refreshSystemLanguage();
  expect(updated).toHaveBeenLastCalledWith('en');
  expect(engine.t(($) => $.appearance.title)).toBe('Appearance');

  getApplicationLanguage.mockClear();
  state.writeStatus = 'pending';
  state.onPreference?.();
  state.writeStatus = 'failed';
  state.onPreference?.();
  expect(getApplicationLanguage).not.toHaveBeenCalled();

  state.preference = 'fr';
  state.writeStatus = 'idle';
  state.onPreference?.();
  refreshSystemLanguage();
  expect(getApplicationLanguage).toHaveBeenCalledOnce();
  expect(updated.mock.calls).toEqual([['en'], ['fr']]);
  expect(engine.t(($) => $.appearance.title)).toBe('Apparence');
  initializeLocalization();
  expect(getI18n()).toBe(engine);
  stop();
  engine.off('languageChanged', updated);
  expect(unsubscribe).toHaveBeenCalledTimes(1);
});
