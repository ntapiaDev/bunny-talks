import { beforeEach, expect, it, vi } from 'vitest';
import { resolveAppearanceMode } from '../../../src/preferences/appearance';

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
  [{ status: 'ready', preference: 'light' }, 'dark', 'light'],
  [{ status: 'ready', preference: 'dark' }, 'light', 'dark'],
  [{ status: 'ready', preference: 'system' }, 'dark', 'dark'],
  [{ status: 'unavailable' }, 'dark', 'dark'],
  [{ status: 'ready', preference: 'system' }, null, 'light'],
  [{ status: 'unavailable' }, undefined, 'light'],
] as const)('resolves %j with system %s to %s', (appearance, system, expected) => {
  expect(resolveAppearanceMode(appearance, system)).toBe(expected);
});

it.each([
  [null, 'system'],
  ['light', 'light'],
  ['dark', 'dark'],
  ['system', 'system'],
])('resolves a stored value of %s to %s', async (stored, preference) => {
  const { getAppearance } = await import('../../../src/preferences/appearance');
  storage.getItemSync.mockReturnValue(stored);

  expect(getAppearance()).toEqual({ status: 'ready', preference });
  expect(storage.open).toHaveBeenCalledExactlyOnceWith('display-preferences.db');
  expect(storage.exclude).toHaveBeenCalledExactlyOnceWith('file:///Documents/SQLite', true);
  expect(storage.getItemSync).toHaveBeenCalledExactlyOnceWith('appearance');
  expect(storage.exclude).toHaveBeenCalledBefore(storage.getItemSync);
  expect(storage.setItemAsync).not.toHaveBeenCalled();
});

it('falls back on an invalid value with a diagnostic that omits its contents', async () => {
  const { getAppearance } = await import('../../../src/preferences/appearance');
  const warning = vi.spyOn(console, 'warn').mockImplementation(() => {});
  storage.getItemSync.mockReturnValue('unrecognized');
  try {
    expect(getAppearance()).toEqual({ status: 'ready', preference: 'system' });
    expect(warning).toHaveBeenCalledExactlyOnceWith('Invalid local appearance preference.');
    expect(storage.setItemAsync).not.toHaveBeenCalled();
  } finally {
    warning.mockRestore();
  }
});

it('preserves unreadable data and allows a subsequent explicit read', async () => {
  const { getAppearance, chooseAppearance, retryAppearance } =
    await import('../../../src/preferences/appearance');
  storage.getItemSync.mockImplementationOnce(() => {
    throw new Error('read failure');
  });
  expect(getAppearance()).toEqual({ status: 'unavailable' });
  await chooseAppearance('light');
  expect(storage.setItemAsync).not.toHaveBeenCalled();

  storage.getItemSync.mockReturnValue('dark');
  retryAppearance();
  expect(getAppearance()).toEqual({ status: 'ready', preference: 'dark' });
});

it('stops before opening if the backup exclusion fails', async () => {
  const { getAppearance } = await import('../../../src/preferences/appearance');
  storage.exclude.mockImplementation(() => {
    throw new Error('exclusion failed');
  });
  expect(getAppearance()).toEqual({ status: 'unavailable' });
  expect(storage.getItemSync).not.toHaveBeenCalled();
  expect(storage.open).not.toHaveBeenCalled();
});

it('shares one protected database while keeping pending language and appearance writes independent', async () => {
  const { getAppearance, chooseAppearance } = await import('../../../src/preferences/appearance');
  const { chooseLanguage, getLanguagePreference, subscribeLanguagePreference } =
    await import('../../../src/preferences/language');
  storage.getItemSync.mockImplementation((key) => (key === 'appearance' ? 'light' : 'en'));
  expect(getAppearance()).toEqual({ status: 'ready', preference: 'light' });
  expect(getLanguagePreference()).toMatchObject({ preference: 'en', writeStatus: 'idle' });
  expect(storage.open).toHaveBeenCalledExactlyOnceWith('display-preferences.db');
  expect(storage.exclude).toHaveBeenCalledTimes(1);

  let confirm!: () => void;
  storage.setItemAsync.mockReturnValueOnce(
    new Promise<void>((resolve) => {
      confirm = resolve;
    }),
  );
  const pending = chooseLanguage('fr');
  await chooseLanguage('en');
  await chooseLanguage('fr');
  await chooseAppearance('dark');
  expect(storage.setItemAsync.mock.calls).toEqual([
    ['language', 'fr'],
    ['appearance', 'dark'],
  ]);
  expect(getAppearance()).toEqual({ status: 'ready', preference: 'dark' });
  expect(getLanguagePreference()).toMatchObject({ preference: 'en', writeStatus: 'pending' });

  const listener = vi.fn();
  const unsubscribe = subscribeLanguagePreference(listener);
  confirm();
  await pending;
  expect(listener).toHaveBeenCalledTimes(1);
  expect(getLanguagePreference()).toMatchObject({ preference: 'fr', writeStatus: 'idle' });
  unsubscribe();
});

it('does not replace an unreadable language and recovers only after a successful read', async () => {
  const { getApplicationLanguage } = await import('../../../src/localization/language-selection');
  const { chooseLanguage, getLanguagePreference, retryLanguagePreference } =
    await import('../../../src/preferences/language');
  storage.getItemSync.mockImplementationOnce(() => {
    throw new Error('private storage diagnostic');
  });
  expect(getLanguagePreference()).toEqual({ status: 'unavailable' });
  await chooseLanguage('fr');
  expect(storage.setItemAsync).not.toHaveBeenCalled();
  storage.getItemSync.mockReturnValue('fr');
  retryLanguagePreference();
  expect(getApplicationLanguage()).toBe('fr');

  storage.setItemAsync.mockRejectedValueOnce(new Error('private storage diagnostic'));
  await chooseLanguage('en');
  expect(getLanguagePreference()).toEqual({
    status: 'ready',
    preference: 'fr',
    writeStatus: 'failed',
    writeFailure: 1,
  });
  expect(getApplicationLanguage()).toBe('fr');
  await chooseLanguage('en');
  expect(getApplicationLanguage()).toBe('en');
});

it.each([null, 'fr-CA'])('keeps %s in automatic mode without an implicit write', async (value) => {
  const { getLanguagePreference } = await import('../../../src/preferences/language');
  storage.getItemSync.mockReturnValue(value);
  const warning = vi.spyOn(console, 'warn').mockImplementation(() => {});
  try {
    expect(getLanguagePreference()).toEqual({
      status: 'ready',
      preference: null,
      writeStatus: 'idle',
    });
    expect(storage.setItemAsync).not.toHaveBeenCalled();
    expect(warning.mock.calls).toEqual(
      value === null ? [] : [['Invalid local language preference.']],
    );
  } finally {
    warning.mockRestore();
  }
});

it('reports a write failure and writes only the appearance key', async () => {
  const { getAppearance, getAppearanceSnapshot, chooseAppearance } =
    await import('../../../src/preferences/appearance');
  storage.getItemSync.mockReturnValue('dark');
  expect(getAppearance()).toEqual({ status: 'ready', preference: 'dark' });
  const failure = new Error('write failed');
  storage.setItemAsync.mockRejectedValueOnce(failure);

  await chooseAppearance('light');
  expect(getAppearanceSnapshot()).toMatchObject({ writeStatus: 'failed', writeFailure: 1 });
  expect(getAppearance()).toEqual({ status: 'ready', preference: 'dark' });
  expect(storage.setItemAsync).toHaveBeenCalledExactlyOnceWith('appearance', 'light');
  expect(storage.getItemSync).toHaveBeenCalledTimes(1);
});

it('gives a later mount the last confirmed choice without reopening the storage', async () => {
  const { getAppearance, getAppearanceSnapshot, chooseAppearance } =
    await import('../../../src/preferences/appearance');
  storage.getItemSync.mockReturnValue('system');
  let confirm!: () => void;
  storage.setItemAsync.mockReturnValue(
    new Promise<void>((resolve) => {
      confirm = resolve;
    }),
  );
  expect(getAppearance()).toEqual({ status: 'ready', preference: 'system' });
  const changing = chooseAppearance('dark');
  await chooseAppearance('light');
  expect(storage.setItemAsync).toHaveBeenCalledTimes(1);
  expect(getAppearanceSnapshot()).toMatchObject({ writeStatus: 'pending' });
  expect(getAppearance()).toEqual({ status: 'ready', preference: 'system' });
  confirm();
  await changing;
  expect(getAppearance()).toEqual({ status: 'ready', preference: 'dark' });
  expect(storage.getItemSync).toHaveBeenCalledTimes(1);
});
