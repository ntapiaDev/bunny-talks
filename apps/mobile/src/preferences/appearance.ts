import { getDisplayPreferencesStorage } from './display-preferences';

export type AppearancePreference = 'system' | 'light' | 'dark';

export type AppearanceRead =
  { status: 'ready'; preference: AppearancePreference } | { status: 'unavailable' };

export function resolveAppearanceMode(
  appearance: AppearanceRead,
  system: 'light' | 'dark' | null | undefined,
): 'light' | 'dark' {
  if (appearance.status === 'ready' && appearance.preference !== 'system')
    return appearance.preference;
  return system ?? 'light';
}

const key = 'appearance';
let latestRead: AppearanceRead | undefined;

function loadAppearance(): AppearanceRead {
  try {
    const stored = getDisplayPreferencesStorage().getItemSync(key);
    if (stored === 'light' || stored === 'dark' || stored === 'system') {
      return { status: 'ready', preference: stored };
    }
    if (stored !== null) console.warn('Invalid local appearance preference.');
    return { status: 'ready', preference: 'system' };
  } catch {
    return { status: 'unavailable' };
  }
}

export function readAppearance(): AppearanceRead {
  latestRead = loadAppearance();
  return latestRead;
}

export function getAppearance(): AppearanceRead {
  return latestRead ?? readAppearance();
}

export async function writeAppearance(preference: AppearancePreference): Promise<void> {
  if (latestRead?.status !== 'ready') throw new Error('Appearance preferences are unavailable');
  await getDisplayPreferencesStorage().setItemAsync(key, preference);
  latestRead = { status: 'ready', preference };
}
