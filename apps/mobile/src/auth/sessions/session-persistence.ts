import type { InstallationJournal } from './installation-session-journal';
import {
  decodeInstallationJournal,
  encodeInstallationJournal,
  pendingRegistration,
} from './installation-session-journal';

export class SessionPersistenceError extends Error {
  public constructor(
    readonly code: 'INVALID_INPUT' | 'PARTIAL_STATE' | 'CONFLICT' | 'OUTCOME_UNKNOWN',
  ) {
    super(`Session persistence: ${code}`);
    this.name = 'SessionPersistenceError';
  }
}

export function createSessionPersistence(storage: {
  readonly origin: string;
  read(): Promise<string | null>;
  write(value: string): Promise<void>;
}) {
  const { origin } = storage;
  let queue = Promise.resolve();
  function serialize<T>(work: () => Promise<T>) {
    const result = queue.then(work);
    queue = result.then(
      () => undefined,
      () => undefined,
    );
    return result;
  }

  function readInstallation() {
    return serialize(async () => {
      const raw = await storage.read();
      if (raw === null) return null;
      const journal = decodeInstallationJournal(raw, origin);
      if (!journal) throw new SessionPersistenceError('PARTIAL_STATE');
      return journal;
    });
  }

  return {
    readInstallation,
    async read() {
      const journal = await readInstallation();
      if (journal?.state === 'logout') return { status: 'logout-pending' as const };
      if (journal?.state === 'installation') {
        const registration = pendingRegistration(journal);
        if (registration) return registration;
        if (journal.pending) return { status: 'issuance-pending' as const };
        if (journal.current)
          return { status: 'needs-validation' as const, session: journal.current.receipt.session };
      }
      return { status: 'none' as const };
    },
    replaceInstallation(expected: InstallationJournal | null, journal: InstallationJournal) {
      return serialize(async () => {
        if (
          (await storage.read()) !== (expected ? encodeInstallationJournal(origin, expected) : null)
        )
          throw new SessionPersistenceError('CONFLICT');
        const next = encodeInstallationJournal(origin, journal);
        if (!decodeInstallationJournal(next, origin))
          throw new SessionPersistenceError('INVALID_INPUT');
        try {
          await storage.write(next);
        } catch {
          // A native write can commit and still report failure.
        }
        let observed: string | null;
        try {
          observed = await storage.read();
        } catch {
          throw new SessionPersistenceError('OUTCOME_UNKNOWN');
        }
        if (observed !== next) throw new SessionPersistenceError('OUTCOME_UNKNOWN');
      });
    },
  };
}
