import { expect, it, vi } from 'vitest';
import { firstSupportedLanguage } from '../../../src/localization/language-selection';

vi.mock('../../../src/preferences/language', () => ({ getLanguagePreference: vi.fn() }));

it('selects the first supported language, including regional variants', () => {
  expect(
    firstSupportedLanguage([
      { languageCode: 'de', languageTag: 'de-DE' },
      { languageCode: null, languageTag: 'fr-CA' },
      { languageCode: 'en', languageTag: 'en-US' },
    ]),
  ).toBe('fr');
  expect(
    firstSupportedLanguage([
      { languageCode: 'en', languageTag: 'en-GB' },
      { languageCode: 'fr', languageTag: 'fr-FR' },
    ]),
  ).toBe('en');
});

it('defaults to English for empty or unsupported locale lists', () => {
  expect(firstSupportedLanguage([])).toBe('en');
  expect(firstSupportedLanguage([{ languageCode: 'ja', languageTag: 'ja-JP' }])).toBe('en');
});
