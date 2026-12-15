import { defaultDatabaseDirectory } from 'expo-sqlite';
import { SQLiteStorage } from 'expo-sqlite/kv-store';
import { excludeInstallationPathFromBackup } from '../shared/storage/installation-backup';

export type AppearancePreference = 'system' | 'light' | 'dark';

export type AppearanceRead =
  { status: 'ready'; preference: AppearancePreference } | { status: 'unavailable' };

const storage = new SQLiteStorage('display-preferences.db');
const key = 'appearance';
let latestRead: AppearanceRead | undefined;

function loadAppearance(): AppearanceRead {
  try {
    excludeInstallationPathFromBackup(`file://${defaultDatabaseDirectory}`, true);
    const stored = storage.getItemSync(key);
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
  await storage.setItemAsync(key, preference);
  latestRead = { status: 'ready', preference };
}
