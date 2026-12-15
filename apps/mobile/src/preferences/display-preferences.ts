import { defaultDatabaseDirectory } from 'expo-sqlite';
import { SQLiteStorage } from 'expo-sqlite/kv-store';
import { excludeInstallationPathFromBackup } from '../shared/storage/installation-backup';

let storage: SQLiteStorage | undefined;

export function getDisplayPreferencesStorage(): SQLiteStorage {
  if (!storage) {
    excludeInstallationPathFromBackup(`file://${defaultDatabaseDirectory}`, true);
    storage = new SQLiteStorage('display-preferences.db');
  }
  return storage;
}
