import { describe, expect, it, vi } from 'vitest';
import { createExpoSessionPersistence } from '../../../src/auth/sessions/expo-session-storage';
import { createSessionPersistence } from '../../../src/auth/sessions/session-persistence';

const native = vi.hoisted(() => ({
  entries: new Map<string, string>(),
  marker: false,
  read: vi.fn(async (key: string) => native.entries.get(key) ?? null),
  write: vi.fn(async (key: string, value: string) => {
    native.entries.set(key, value);
  }),
}));

vi.mock('expo-secure-store', () => ({
  AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY: 1,
  getItemAsync: native.read,
  setItemAsync: native.write,
}));

vi.mock('expo-file-system', () => ({
  Paths: { document: 'fixture' },
  File: class {
    info() {
      return { exists: native.marker };
    }
    create() {
      native.marker = true;
    }
  },
}));

const origin = 'https://session-fixture.invalid';
const empty = { state: 'signed-out' as const };

describe('session journal persistence', () => {
  it('confirms writes that report failure after persisting the exact record', async () => {
    let raw: string | null = null;
    const persistence = createSessionPersistence({
      origin,
      async read() {
        return raw;
      },
      async write(value) {
        raw = value;
        throw new Error('Uncertain storage response');
      },
    });
    await expect(persistence.replaceInstallation(null, empty)).resolves.toBeUndefined();
    await expect(persistence.readInstallation()).resolves.toEqual(empty);
  });

  it('serializes competing writes and compares the entire journal before replacing it', async () => {
    let raw: string | null = null;
    const write = vi.fn(async (value: string) => {
      raw = value;
    });
    const persistence = createSessionPersistence({ origin, read: async () => raw, write });
    const first = persistence.replaceInstallation(null, empty);
    const second = persistence.replaceInstallation(null, empty);
    await expect(first).resolves.toBeUndefined();
    await expect(second).rejects.toMatchObject({ code: 'CONFLICT' });
    expect(write).toHaveBeenCalledOnce();
  });

  it.each([
    '{"version":2',
    JSON.stringify({ version: 2, origin, journal: { state: 'installation' } }),
    JSON.stringify({ version: 2, origin: 'https://other.invalid', journal: empty }),
    'x'.repeat(1801),
  ])('refuses partial, divergent or oversized stored data %#', async (raw) => {
    const write = vi.fn();
    const persistence = createSessionPersistence({ origin, read: async () => raw, write });
    await expect(persistence.readInstallation()).rejects.toMatchObject({ code: 'PARTIAL_STATE' });
    await expect(persistence.replaceInstallation(null, empty)).rejects.toMatchObject({
      code: 'CONFLICT',
    });
    expect(write).not.toHaveBeenCalled();
  });

  it('distinguishes an unreadable store from a verified absent journal', async () => {
    const write = vi.fn();
    const persistence = createSessionPersistence({
      origin,
      read: async () => {
        throw new Error('Store unavailable');
      },
      write,
    });
    await expect(persistence.read()).rejects.toThrow('Store unavailable');
    expect(write).not.toHaveBeenCalled();
  });
});

it('opens the new journal independently of historical entries and detects later SecureStore loss', async () => {
  const historical = {
    'bunny-talks.session.bearer.v1': 'fixture-historical-bearer',
    'bunny-talks.session.metadata.v1': '{"state":"invalid"}',
  };
  Object.entries(historical).forEach(([key, value]) => native.entries.set(key, value));
  const persistence = createExpoSessionPersistence(origin);
  await expect(persistence.read()).resolves.toEqual({ status: 'none' });
  await persistence.replaceInstallation(null, empty);
  expect(Object.fromEntries(native.entries)).toMatchObject(historical);
  expect(new Set(native.read.mock.calls.map(([key]) => key))).toEqual(
    new Set(['bunny-talks.session.installation.v2']),
  );
  expect(native.marker).toBe(true);
  native.entries.delete('bunny-talks.session.installation.v2');
  await expect(persistence.read()).rejects.toMatchObject({ code: 'PARTIAL_STATE' });
});
