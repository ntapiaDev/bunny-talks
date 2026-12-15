import { createInstance } from 'i18next';
import { initReactI18next } from 'react-i18next';
import { AppState } from 'react-native';
import { getLanguagePreference, subscribeLanguagePreference } from '../preferences/language';
import { en } from './en';
import { fr } from './fr';
import { getApplicationLanguage } from './language-selection';
import { ensurePluralRules } from './plural-rules';

const i18n = createInstance();
let ready = false;

export function initializeLocalization(): void {
  if (ready) return;
  ensurePluralRules();
  void i18n.use(initReactI18next).init(
    {
      resources: { fr: { translation: fr }, en: { translation: en } },
      lng: getApplicationLanguage(),
      supportedLngs: ['fr', 'en'],
      fallbackLng: 'en',
      initAsync: false,
      interpolation: { escapeValue: false },
      react: { useSuspense: false },
    },
    (error) => {
      if (!error) ready = true;
    },
  );
  if (!ready) throw new Error('Local translation resources failed to initialize');
}

export function watchApplicationLanguage(): () => void {
  function applyLanguage() {
    const language = getApplicationLanguage();
    if (i18n.language !== language) void i18n.changeLanguage(language);
  }

  const unsubscribe = subscribeLanguagePreference(applyLanguage);
  const appState = AppState.addEventListener('change', (state) => {
    const local = getLanguagePreference();
    if (state === 'active' && (local.status === 'unavailable' || local.preference === null))
      applyLanguage();
  });
  applyLanguage();
  return () => {
    unsubscribe();
    appState.remove();
  };
}
