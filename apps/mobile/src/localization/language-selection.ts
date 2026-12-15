import type { getLocales, Locale } from 'expo-localization';
import type { Language } from '../preferences/language';
import { getLanguagePreference } from '../preferences/language';

export function firstSupportedLanguage(
  locales: readonly Pick<Locale, 'languageCode' | 'languageTag'>[],
): Language {
  for (const { languageCode, languageTag } of locales) {
    const primary = (languageCode ?? languageTag).split('-')[0]?.toLowerCase();
    if (primary === 'fr' || primary === 'en') return primary;
  }
  return 'en';
}

export function getApplicationLanguage(): Language {
  const local = getLanguagePreference();
  if (local.status === 'ready' && local.preference !== null) return local.preference;
  try {
    // Load the native binding inside the fallback path in case it is unavailable.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const native = require('expo-localization') as { getLocales: typeof getLocales };
    return firstSupportedLanguage(native.getLocales());
  } catch {
    return 'en';
  }
}
