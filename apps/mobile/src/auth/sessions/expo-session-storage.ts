import { File, Paths } from 'expo-file-system';
import * as SecureStore from 'expo-secure-store';
import { excludeInstallationPathFromBackup } from '../../shared/storage/installation-backup';
import { createSessionPersistence, SessionPersistenceError } from './session-persistence';

// Keep reading the same slots so an incompatible stored journal remains a partial state.
const journalKey = 'bunny-talks.session.installation.v2';
const options = { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY };

let singleton:
  { origin: string; persistence: ReturnType<typeof createSessionPersistence> } | undefined;

/** One journal entry commits all installation session state. */
export function createExpoSessionPersistence(origin: string) {
  const normalizedOrigin = new URL(origin).origin;
  if (normalizedOrigin === 'null') throw new SessionPersistenceError('INVALID_INPUT');
  if (singleton) {
    if (singleton.origin !== normalizedOrigin) throw new SessionPersistenceError('INVALID_INPUT');
    return singleton.persistence;
  }
  const marker = new File(Paths.document, 'session-installation-v2');
  let markerConfirmed = false;
  const persistence = createSessionPersistence({
    origin: normalizedOrigin,
    async read() {
      const value = await SecureStore.getItemAsync(journalKey, options);
      // Android SecureStore can return null after losing the Keystore key.
      if (value === null) {
        if (markerConfirmed || marker.info().exists) {
          throw new SessionPersistenceError('PARTIAL_STATE');
        }
        return null;
      }
      // Confirm this non-secret marker before a journal can authorize any HTTP mutation.
      if (!markerConfirmed) {
        if (!marker.info().exists) {
          marker.create();
          if (!marker.info().exists) throw new SessionPersistenceError('OUTCOME_UNKNOWN');
        }
        excludeInstallationPathFromBackup(marker.uri);
        markerConfirmed = true;
      }
      return value;
    },
    write: (value) => SecureStore.setItemAsync(journalKey, value, options),
  });
  singleton = { origin: normalizedOrigin, persistence };
  return persistence;
}
