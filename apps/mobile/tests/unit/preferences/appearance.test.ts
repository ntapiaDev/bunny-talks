import { beforeEach, expect, it, vi } from 'vitest';

const storage = vi.hoisted(() => ({
  getItemSync: vi.fn(),
  setItemAsync: vi.fn(),
  exclude: vi.fn(),
  open: vi.fn(),
}));

vi.mock('expo-sqlite', () => ({ defaultDatabaseDirectory: '/Documents/SQLite' }));
vi.mock('expo-sqlite/kv-store', () => ({
  SQLiteStorage: class {
    getItemSync = storage.getItemSync;
    setItemAsync = storage.setItemAsync;

    constructor(name: string) {
      storage.open(name);
    }
  },
}));
vi.mock('../../../src/shared/storage/installation-backup', () => ({
  excludeInstallationPathFromBackup: storage.exclude,
}));

beforeEach(() => {
  vi.resetAllMocks();
  vi.resetModules();
});

it.each([
  [null, 'system'],
  ['light', 'light'],
  ['dark', 'dark'],
  ['system', 'system'],
])('resolves a stored value of %s to %s', async (stored, preference) => {
  const { readAppearance } = await import('../../../src/preferences/appearance');
  storage.getItemSync.mockReturnValue(stored);

  expect(readAppearance()).toEqual({ status: 'ready', preference });
  expect(storage.open).toHaveBeenCalledExactlyOnceWith('display-preferences.db');
  expect(storage.exclude).toHaveBeenCalledExactlyOnceWith('file:///Documents/SQLite', true);
  expect(storage.getItemSync).toHaveBeenCalledExactlyOnceWith('appearance');
  expect(storage.exclude).toHaveBeenCalledBefore(storage.getItemSync);
  expect(storage.setItemAsync).not.toHaveBeenCalled();
});

it('falls back on an invalid value with a diagnostic that omits its contents', async () => {
  const { readAppearance } = await import('../../../src/preferences/appearance');
  const warning = vi.spyOn(console, 'warn').mockImplementation(() => {});
  storage.getItemSync.mockReturnValue('unrecognized');
  try {
    expect(readAppearance()).toEqual({ status: 'ready', preference: 'system' });
    expect(warning).toHaveBeenCalledExactlyOnceWith('Invalid local appearance preference.');
    expect(storage.setItemAsync).not.toHaveBeenCalled();
  } finally {
    warning.mockRestore();
  }
});

it('preserves unreadable data and allows a subsequent explicit read', async () => {
  const { readAppearance, writeAppearance } = await import('../../../src/preferences/appearance');
  storage.getItemSync.mockImplementationOnce(() => {
    throw new Error('read failure');
  });
  expect(readAppearance()).toEqual({ status: 'unavailable' });
  await expect(writeAppearance('light')).rejects.toThrow();
  expect(storage.setItemAsync).not.toHaveBeenCalled();

  storage.getItemSync.mockReturnValue('dark');
  expect(readAppearance()).toEqual({ status: 'ready', preference: 'dark' });
});

it('stops before opening if the backup exclusion fails', async () => {
  const { readAppearance } = await import('../../../src/preferences/appearance');
  storage.exclude.mockImplementation(() => {
    throw new Error('exclusion failed');
  });
  expect(readAppearance()).toEqual({ status: 'unavailable' });
  expect(storage.getItemSync).not.toHaveBeenCalled();
});

it('reports a write failure and writes only the appearance key', async () => {
  const { getAppearance, writeAppearance } = await import('../../../src/preferences/appearance');
  storage.getItemSync.mockReturnValue('dark');
  expect(getAppearance()).toEqual({ status: 'ready', preference: 'dark' });
  const failure = new Error('write failed');
  storage.setItemAsync.mockRejectedValueOnce(failure);

  await expect(writeAppearance('light')).rejects.toBe(failure);
  expect(getAppearance()).toEqual({ status: 'ready', preference: 'dark' });
  expect(storage.setItemAsync).toHaveBeenCalledExactlyOnceWith('appearance', 'light');
  expect(storage.getItemSync).toHaveBeenCalledTimes(1);
});

it('gives a later mount the last confirmed choice without reopening the storage', async () => {
  const { getAppearance, writeAppearance } = await import('../../../src/preferences/appearance');
  storage.getItemSync.mockReturnValue('system');
  let confirm!: () => void;
  storage.setItemAsync.mockReturnValue(
    new Promise<void>((resolve) => {
      confirm = resolve;
    }),
  );
  expect(getAppearance()).toEqual({ status: 'ready', preference: 'system' });
  const changing = writeAppearance('dark');
  expect(getAppearance()).toEqual({ status: 'ready', preference: 'system' });
  confirm();
  await changing;
  expect(getAppearance()).toEqual({ status: 'ready', preference: 'dark' });
  expect(storage.getItemSync).toHaveBeenCalledTimes(1);
});
