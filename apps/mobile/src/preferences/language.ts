import { getDisplayPreferencesStorage } from './display-preferences';

export type Language = 'fr' | 'en';

type LanguagePreference =
  | { status: 'unavailable' }
  | {
      status: 'ready';
      preference: Language | null;
      writeStatus: 'idle' | 'pending' | 'failed';
      writeFailure?: number;
    };

const key = 'language';
const listeners = new Set<() => void>();
let current: LanguagePreference | undefined;

function loadLanguagePreference(): LanguagePreference {
  try {
    const value = getDisplayPreferencesStorage().getItemSync(key);
    const preference = value === 'fr' || value === 'en' ? value : null;
    if (preference === null && value !== null) console.warn('Invalid local language preference.');
    return { status: 'ready', preference, writeStatus: 'idle' };
  } catch {
    return { status: 'unavailable' };
  }
}

function publish(preference: LanguagePreference): void {
  current = preference;
  for (const listener of listeners) listener();
}

export function getLanguagePreference(): LanguagePreference {
  return (current ??= loadLanguagePreference());
}

export function subscribeLanguagePreference(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function retryLanguagePreference(): void {
  if (getLanguagePreference().status === 'unavailable') publish(loadLanguagePreference());
}

export async function chooseLanguage(language: Language): Promise<void> {
  const previous = getLanguagePreference();
  if (
    previous.status !== 'ready' ||
    previous.writeStatus === 'pending' ||
    previous.preference === language
  )
    return;

  publish({ ...previous, writeStatus: 'pending' });
  try {
    await getDisplayPreferencesStorage().setItemAsync(key, language);
  } catch {
    publish({ ...previous, writeStatus: 'failed', writeFailure: (previous.writeFailure ?? 0) + 1 });
    return;
  }
  publish({ status: 'ready', preference: language, writeStatus: 'idle' });
}
