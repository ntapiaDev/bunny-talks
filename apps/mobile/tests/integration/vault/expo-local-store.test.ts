import { existsSync, mkdirSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { validBootstrapContext } from '../../../src/vault/bootstrap/bootstrap-operation-record';
import {
  discoverLocalStoreReservation,
  localExpoStorePaths,
  openExistingStore,
  openFreshStore,
} from '../../../src/vault/bootstrap/expo-local-store';
import { LocalStoreCloseError } from '../../../src/vault/bootstrap/local-store-close-error';

const fixture = vi.hoisted(() => ({
  parent: '',
  directory: '',
  keys: new Map<string, string>(),
  opened: new Set<string>(),
  connections: new Set<{ close(): void }>(),
  exclude: vi.fn(),
  openSdk: vi.fn(),
  readKey: vi.fn(),
  writeKey: vi.fn(),
  deleteKey: vi.fn(),
  silentListing: false,
  listDirectory: vi.fn(),
  sqlWrite: vi.fn(),
  afterBegin: vi.fn(),
  coordinationEvents: [] as string[],
  afterCommit: vi.fn(),
  afterClose: vi.fn(),
}));
const coordination = 'bunny-local-crypto-reservations.db';

vi.mock('../../../src/shared/storage/installation-backup', () => ({
  excludeInstallationPathFromBackup: fixture.exclude,
}));

vi.mock('expo-file-system', () => {
  class File {
    readonly path: string;
    constructor(parent: Directory, name: string) {
      this.path = join(parent.path, name);
    }
    get name() {
      return basename(this.path);
    }
    info() {
      if (!existsSync(this.path)) return { exists: false };
      const stat = statSync(this.path);
      if (!stat.isFile()) throw new Error('Synthetic invalid path');
      return { exists: true, size: stat.size };
    }
  }
  class Directory {
    readonly path: string;
    constructor(uri: string) {
      this.path = fileURLToPath(uri);
    }
    get name() {
      return basename(this.path);
    }
    get uri() {
      return pathToFileURL(this.path).href;
    }
    get parentDirectory() {
      return new Directory(pathToFileURL(dirname(this.path)).href);
    }
    list() {
      if (fixture.silentListing) return [];
      return readdirSync(this.path, { withFileTypes: true }).map((entry) =>
        entry.isFile()
          ? new File(this, entry.name)
          : new Directory(`file://${join(this.path, entry.name)}`),
      );
    }
  }
  return { File, Directory };
});

vi.mock('expo-file-system/legacy', () => ({ readDirectoryAsync: fixture.listDirectory }));

vi.mock('expo-sqlite', () => ({
  get defaultDatabaseDirectory() {
    return fixture.directory;
  },
  async openDatabaseAsync(name: string, options: { useNewConnection?: boolean }) {
    expect(name).toBe(coordination);
    expect(options.useNewConnection).toBe(true);
    mkdirSync(fixture.directory, { recursive: true });
    const sql = new DatabaseSync(join(fixture.directory, name));
    fixture.connections.add(sql);
    return {
      async execAsync(query: string) {
        sql.exec(query);
        if (query === 'BEGIN IMMEDIATE') fixture.afterBegin();
        if (query === 'COMMIT') {
          fixture.coordinationEvents.push('commit');
          fixture.afterCommit();
        }
      },
      async runAsync(query: string, ...bindings: string[]) {
        fixture.sqlWrite(query);
        return sql.prepare(query).run(...bindings);
      },
      async getFirstAsync(query: string, ...bindings: string[]) {
        const row = sql.prepare(query).get(...bindings) ?? null;
        if (row && query.startsWith('SELECT name,')) fixture.coordinationEvents.push('read');
        return row;
      },
      async closeAsync() {
        sql.close();
        fixture.connections.delete(sql);
        fixture.afterClose();
      },
    };
  },
}));

vi.mock('expo-secure-store', () => ({
  AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY: 'test-options',
  getItemAsync: fixture.readKey,
  setItemAsync: fixture.writeKey,
  deleteItemAsync: fixture.deleteKey,
}));

vi.mock('@open-e2ee/signal-protocol-sdk/local/store/expo', () => ({
  expoStore: fixture.openSdk,
}));

const context = {
  account: 'synthetic-account',
  device: 'synthetic-device',
  vaultId: 'AQEBAQEBAQEBAQEBAQEBAQ',
};
const paths = localExpoStorePaths(context);
const alternate = { ...context, device: 'other-device' };
const sessionId = 'cbbbf3b9-b6e3-41a2-8c6c-bbe37186625f';

it('preserves the database and key locations for a valid context', () => {
  const scope = '126b133547d1c3711b276248232e2f0a7cbea4bfbc567140b77a37ad6b55bc98';
  const name = `bunny-local-crypto-${scope}.db`;
  expect(paths).toEqual({
    scope,
    name,
    vaultId: context.vaultId,
    slot: `signal_protocol_sqlite_key.${name}`,
    pendingSlot: `signal_protocol_sqlite_pending_key.${name}`,
    conversionName: `${name}.oe2e-convert`,
  });
  const boundary = {
    account: '"'.repeat(128),
    device: '-'.repeat(128),
    vaultId: `${'A'.repeat(21)}w`,
  };
  expect(localExpoStorePaths(boundary).vaultId).toBe(boundary.vaultId);
  expect(validBootstrapContext({ ...boundary, sessionId })).toBe(true);
});

it.each([
  ['account', 'a'.repeat(129)],
  ['account', 'with space'],
  ['account', 'non-ascii-é'],
  ['device', 'a'.repeat(129)],
  ['device', 'with.dot'],
  ['device', ''],
  ['vaultId', 'A'.repeat(21)],
  ['vaultId', 'B'.repeat(22)],
] as const)(
  'refuses the same invalid %s value in the journal and Expo store',
  async (field, value) => {
    const invalid = { ...context, [field]: value };
    expect(validBootstrapContext({ ...invalid, sessionId })).toBe(false);
    await expect(openExistingStore(invalid)).rejects.toMatchObject({ code: 'CONTEXT' });
  },
);

function reservation() {
  const sql = new DatabaseSync(join(fixture.directory, coordination), { readOnly: true });
  try {
    return sql.prepare('SELECT name, vault_id FROM reservation WHERE scope = ?').get(paths.scope);
  } finally {
    sql.close();
  }
}

const validKey = Buffer.alloc(32, 0x31).toString('base64');
type FakeVault = {
  getSecret(name: string): Promise<Uint8Array | null>;
  setSecret(name: string, key: Uint8Array): Promise<void>;
  deleteSecret(name: string): Promise<void>;
};

describe('Expo store opening against a real SQLite coordination file', () => {
  beforeEach(async () => {
    fixture.parent = await mkdtemp(join(tmpdir(), 'bunny-expo-local-store-'));
    fixture.directory = join(fixture.parent, 'SQLite');
    mkdirSync(fixture.directory);
    fixture.keys.clear();
    fixture.exclude.mockReset();
    fixture.opened.clear();
    fixture.silentListing = false;
    fixture.listDirectory.mockReset().mockImplementation(async (uri: string) => {
      return readdirSync(fileURLToPath(uri));
    });
    fixture.sqlWrite.mockReset();
    fixture.afterBegin.mockReset();
    fixture.coordinationEvents.length = 0;
    fixture.afterCommit.mockReset();
    fixture.afterClose.mockReset();
    fixture.readKey
      .mockReset()
      .mockImplementation(async (slot: string) => fixture.keys.get(slot) ?? null);
    fixture.writeKey.mockReset().mockImplementation(async (slot: string, secret: string) => {
      fixture.keys.set(slot, secret);
    });
    fixture.deleteKey.mockReset();
    fixture.openSdk
      .mockReset()
      .mockImplementation(async ({ name, vault }: { name: string; vault: FakeVault }) => {
        if (fixture.opened.has(name)) throw new Error('Synthetic SDK exclusive database lock');
        const file = join(fixture.directory, name);
        const slot = `signal_protocol_sqlite_key.${name}`;
        const key = await vault.getSecret(slot);
        if (key === null) {
          expect(await vault.getSecret(`signal_protocol_sqlite_pending_key.${name}`)).toBeNull();
          await vault.setSecret(slot, new Uint8Array(32).fill(0x31));
          writeFileSync(file, Buffer.alloc(4096), { flag: 'wx' });
        }
        fixture.opened.add(name);
        return {
          async close() {
            fixture.opened.delete(name);
          },
        };
      });
  });

  afterEach(async () => {
    try {
      expect(fixture.connections.size).toBe(0);
    } finally {
      for (const connection of fixture.connections) connection.close();
      fixture.connections.clear();
      await rm(fixture.parent, { recursive: true, force: true });
    }
  });

  it('requires exclusion before the first SQLite open and reapplies it during discovery', async () => {
    const coordinationPath = join(fixture.directory, coordination);
    fixture.exclude.mockImplementationOnce(() => {
      throw new Error('Exclusion unavailable');
    });
    await expect(openFreshStore(context)).rejects.toMatchObject({ code: 'UNAVAILABLE' });
    expect(existsSync(coordinationPath)).toBe(false);
    expect(fixture.writeKey).not.toHaveBeenCalled();
    fixture.exclude.mockImplementationOnce(() => expect(existsSync(coordinationPath)).toBe(false));
    await (await openFreshStore(context)).close();
    const uri = pathToFileURL(fixture.directory).href;
    expect(fixture.exclude).toHaveBeenLastCalledWith(uri, true);
    await expect(
      discoverLocalStoreReservation(context.account, context.device),
    ).resolves.toMatchObject({ status: 'reserved' });
    expect(fixture.exclude).toHaveBeenLastCalledWith(uri);
    expect(fixture.exclude).toHaveBeenCalledTimes(3);
  });

  it('reports a lost coordination close response on discovery', async () => {
    await (await openFreshStore(context)).close();
    fixture.afterClose.mockClear().mockImplementationOnce(() => {
      throw new Error('Synthetic close response lost');
    });
    await expect(
      discoverLocalStoreReservation(context.account, context.device),
    ).rejects.toBeInstanceOf(LocalStoreCloseError);
    expect(fixture.afterClose).toHaveBeenCalledOnce();
  });

  it('does not repeat an uncertain coordination close during store handoff', async () => {
    fixture.afterClose.mockImplementationOnce(() => {
      throw new Error('Synthetic close response lost');
    });
    await expect(openFreshStore(context)).rejects.toBeInstanceOf(LocalStoreCloseError);
    expect(fixture.afterClose).toHaveBeenCalledOnce();
    expect(fixture.opened.has(paths.name)).toBe(false);
    expect(reservation()).toBeDefined();
  });

  it('commits and rereads the reservation before provisioning, then releases the coordination database', async () => {
    fixture.afterCommit.mockImplementationOnce(() => {
      const contender = new DatabaseSync(join(fixture.directory, coordination));
      try {
        expect(() => contender.exec('BEGIN IMMEDIATE')).toThrow();
      } finally {
        contender.close();
      }
    });
    fixture.writeKey.mockImplementationOnce(async (slot: string, secret: string) => {
      expect(fixture.coordinationEvents).toEqual(['commit', 'read']);
      const other = new DatabaseSync(join(fixture.directory, coordination));
      try {
        expect(() => other.exec('BEGIN IMMEDIATE')).toThrow();
      } finally {
        other.close();
      }
      fixture.keys.set(slot, secret);
    });
    const first = await openFreshStore(context);
    expect(reservation()).toMatchObject({ name: paths.name, vault_id: context.vaultId });
    expect(fixture.connections.size).toBe(0);
    expect(fixture.writeKey).toHaveBeenCalledTimes(1);
    await expect(openExistingStore(context)).rejects.toMatchObject({ code: 'SDK' });
    fixture.readKey.mockClear();
    await expect(openFreshStore(context)).rejects.toMatchObject({ code: 'RESERVATION' });
    expect(fixture.readKey).not.toHaveBeenCalled();
    const independent = await openFreshStore(alternate);
    expect(fixture.opened.size).toBe(2);
    await Promise.all([first.close(), independent.close()]);
    const resumed = await openExistingStore(context);
    expect(fixture.writeKey).toHaveBeenCalledTimes(2);
    await resumed.close();
  });

  it('discovers only the durable reservation and treats an orphan store as partial state', async () => {
    await expect(discoverLocalStoreReservation(context.account, context.device)).resolves.toEqual({
      status: 'none',
    });
    fixture.keys.set(paths.slot, validKey);
    await expect(discoverLocalStoreReservation(context.account, context.device)).resolves.toEqual({
      status: 'partial',
    });
    fixture.keys.delete(paths.slot);
    const store = await openFreshStore(context);
    await store.close();
    fixture.readKey.mockClear();
    await expect(discoverLocalStoreReservation(context.account, context.device)).resolves.toEqual({
      status: 'reserved',
      context,
    });
    expect(fixture.readKey).not.toHaveBeenCalled();

    const reservationDb = new DatabaseSync(join(fixture.directory, coordination));
    reservationDb.exec('DELETE FROM reservation');
    reservationDb.close();
    await expect(discoverLocalStoreReservation(context.account, context.device)).resolves.toEqual({
      status: 'partial',
    });
  });

  it('classifies SecureStore access errors as unavailable instead of an empty context', async () => {
    fixture.readKey.mockRejectedValueOnce(new Error('Synthetic SecureStore read failure'));
    await expect(discoverLocalStoreReservation(context.account, context.device)).resolves.toEqual({
      status: 'unavailable',
    });
    expect(fixture.openSdk).not.toHaveBeenCalled();
  });

  it('classifies a persisted noncanonical vault ID as a partial reservation', async () => {
    await (await openFreshStore(context)).close();
    const reservationDb = new DatabaseSync(join(fixture.directory, coordination));
    try {
      reservationDb.prepare('UPDATE reservation SET vault_id = ?').run('B'.repeat(22));
    } finally {
      reservationDb.close();
    }
    fixture.readKey.mockClear();
    await expect(discoverLocalStoreReservation(context.account, context.device)).resolves.toEqual({
      status: 'partial',
    });
    expect(fixture.readKey).not.toHaveBeenCalled();
  });

  it('refuses a coordination file with no reservation table', async () => {
    const sql = new DatabaseSync(join(fixture.directory, coordination));
    sql.exec('CREATE TABLE unrelated (id INTEGER PRIMARY KEY)');
    sql.close();
    await expect(discoverLocalStoreReservation(context.account, context.device)).resolves.toEqual({
      status: 'partial',
    });
    await expect(openFreshStore(context)).rejects.toMatchObject({ code: 'UNAVAILABLE' });
    expect(fixture.readKey).not.toHaveBeenCalled();
    expect(fixture.sqlWrite).not.toHaveBeenCalled();
  });

  it('refuses an inconsistent reservation claiming the store name before INSERT', async () => {
    await (await openFreshStore(alternate)).close();
    await expect(discoverLocalStoreReservation(context.account, context.device)).resolves.toEqual({
      status: 'none',
    });
    const sql = new DatabaseSync(join(fixture.directory, coordination));
    sql
      .prepare('INSERT INTO reservation (scope, name, vault_id) VALUES (?, ?, ?)')
      .run('synthetic-inconsistent-scope', paths.name, paths.vaultId);
    sql.close();
    fixture.sqlWrite.mockClear();
    fixture.readKey.mockClear();
    await expect(discoverLocalStoreReservation(context.account, context.device)).resolves.toEqual({
      status: 'partial',
    });
    await expect(openFreshStore(context)).rejects.toMatchObject({ code: 'RESERVATION' });
    expect(fixture.readKey).not.toHaveBeenCalled();
    expect(fixture.sqlWrite).not.toHaveBeenCalled();
    expect(reservation()).toBeUndefined();
  });

  it.each(['empty', 'absent'])('admits a genuinely %s directory', async (state) => {
    if (state === 'absent') await rm(fixture.directory, { recursive: true });
    await expect(discoverLocalStoreReservation(context.account, context.device)).resolves.toEqual({
      status: 'none',
    });
    expect(fixture.listDirectory.mock.calls).toEqual([
      [pathToFileURL(fixture.directory).href],
      ...(state === 'absent' ? [[pathToFileURL(fixture.parent).href]] : []),
    ]);
    expect(fixture.connections.size).toBe(0);
    expect(fixture.readKey).toHaveBeenCalledTimes(2);
    expect(existsSync(join(fixture.directory, coordination))).toBe(false);
    fixture.readKey.mockClear();
    const store = await openFreshStore(context);
    await store.close();
    expect(fixture.readKey).toHaveBeenCalledTimes(2);
    expect(fixture.sqlWrite).toHaveBeenCalledOnce();
    expect(reservation()).toMatchObject({ name: paths.name, vault_id: context.vaultId });
  });

  it.each([true, false])(
    'refuses a failed listing with no proof of absence (parent readable: %s)',
    async (parentReadable) => {
      fixture.listDirectory.mockImplementation(async (uri: string) => {
        if (parentReadable && fileURLToPath(uri) === fixture.parent) return ['SQLite'];
        throw new Error('Synthetic directory listing failure');
      });
      await expect(discoverLocalStoreReservation(context.account, context.device)).resolves.toEqual(
        {
          status: 'unavailable',
        },
      );
      await expect(openFreshStore(context)).rejects.toMatchObject({ code: 'UNAVAILABLE' });
      expect(existsSync(join(fixture.directory, coordination))).toBe(false);
      expect(fixture.readKey).not.toHaveBeenCalled();
      expect(fixture.sqlWrite).not.toHaveBeenCalled();
    },
  );

  it.each([
    'empty database',
    'coordination file',
    'wal only',
    'shm only',
    'conversion trace',
    'coordination wal only',
  ] as const)('classifies %s as partial local state instead of absence', async (artifact) => {
    const directory = fixture.directory;
    if (artifact === 'empty database') writeFileSync(join(directory, paths.name), Buffer.alloc(0));
    if (artifact === 'coordination file')
      writeFileSync(join(directory, coordination), Buffer.alloc(0));
    if (artifact === 'wal only') writeFileSync(join(directory, `${paths.name}-wal`), 'fixture');
    if (artifact === 'shm only') writeFileSync(join(directory, `${paths.name}-shm`), 'fixture');
    if (artifact === 'conversion trace')
      writeFileSync(join(directory, `${paths.conversionName}-wal`), 'fixture');
    if (artifact === 'coordination wal only')
      writeFileSync(join(directory, `${coordination}-wal`), 'fixture');
    await expect(discoverLocalStoreReservation(context.account, context.device)).resolves.toEqual({
      status: 'partial',
    });
    expect(fixture.readKey).not.toHaveBeenCalled();
    expect(fixture.openSdk).not.toHaveBeenCalled();
  });

  it('hands over only after the SDK has acquired the live store, with no second writer before handover', async () => {
    const open = fixture.openSdk.getMockImplementation()!;
    let release!: () => void;
    let entered!: () => void;
    const barrier = new Promise<void>((resolve) => {
      release = resolve;
    });
    const reached = new Promise<void>((resolve) => {
      entered = resolve;
    });
    fixture.openSdk.mockImplementationOnce(async (...args: unknown[]) => {
      entered();
      await barrier;
      return open(...args);
    });
    const first = openFreshStore(context);
    await reached;
    try {
      await expect(openFreshStore(context)).rejects.toMatchObject({ code: 'UNAVAILABLE' });
      await expect(openFreshStore(alternate)).rejects.toMatchObject({ code: 'UNAVAILABLE' });
      expect(fixture.writeKey).not.toHaveBeenCalled();
      expect(fixture.openSdk).toHaveBeenCalledTimes(1);
    } finally {
      release();
      await (await first).close();
    }
  });

  it('leaves a committed reservation intact after a lost commit response', async () => {
    fixture.afterCommit.mockImplementationOnce(() => {
      throw new Error('Synthetic lost reservation commit response');
    });
    await expect(openFreshStore(context)).rejects.toMatchObject({ code: 'UNAVAILABLE' });
    expect(reservation()).toMatchObject({ name: paths.name, vault_id: context.vaultId });
    expect(fixture.openSdk).not.toHaveBeenCalled();
    expect(fixture.writeKey).not.toHaveBeenCalled();
    await expect(openFreshStore(context)).rejects.toMatchObject({ code: 'RESERVATION' });
  });

  it('never recreates a missing reservation or a file after an uncertain key write', async () => {
    await expect(openExistingStore(context)).rejects.toMatchObject({ code: 'RESERVATION' });
    expect(readdirSync(fixture.directory)).toEqual([]);
    fixture.writeKey.mockImplementationOnce(async (slot: string, key: string) => {
      fixture.keys.set(slot, key);
      throw new Error('Synthetic lost result after SecureStore commit');
    });
    await expect(openFreshStore(context)).rejects.toMatchObject({ code: 'UNAVAILABLE' });
    expect(reservation()).toMatchObject({ name: paths.name, vault_id: context.vaultId });
    await expect(openExistingStore(context)).rejects.toMatchObject({ code: 'FILE' });
    await expect(openFreshStore(context)).rejects.toMatchObject({ code: 'RESERVATION' });
    expect(existsSync(join(fixture.directory, paths.name))).toBe(false);
    expect(fixture.keys.get(paths.slot) === validKey).toBe(true);
    expect(fixture.writeKey).toHaveBeenCalledTimes(1);
    expect(fixture.deleteKey).not.toHaveBeenCalled();
    expect(fixture.openSdk).toHaveBeenCalledTimes(1);
  });

  it('refuses a coordination sidecar appearing after discovery before opening SQLite', async () => {
    await expect(discoverLocalStoreReservation(context.account, context.device)).resolves.toEqual({
      status: 'none',
    });
    const sidecar = join(fixture.directory, `${coordination}-journal`);
    writeFileSync(sidecar, 'fixture');
    await expect(openFreshStore(context)).rejects.toMatchObject({ code: 'FILE' });
    expect(existsSync(sidecar)).toBe(true);
    expect(existsSync(join(fixture.directory, coordination))).toBe(false);
    expect(fixture.sqlWrite).not.toHaveBeenCalled();
  });

  it.each([
    'file',
    'wal',
    'shm',
    'conversion',
    'key',
    'pending key',
    'unreadable key',
    'empty listing',
  ] as const)('refuses %s under the opening lock before INSERT', async (residual) => {
    await expect(discoverLocalStoreReservation(context.account, context.device)).resolves.toEqual({
      status: 'none',
    });
    fixture.afterBegin.mockImplementationOnce(() => {
      if (residual === 'file') writeFileSync(join(fixture.directory, paths.name), Buffer.alloc(0));
      if (residual === 'wal' || residual === 'shm')
        writeFileSync(join(fixture.directory, `${paths.name}-${residual}`), 'fixture');
      if (residual === 'conversion')
        writeFileSync(join(fixture.directory, `${paths.conversionName}-wal`), 'fixture');
      if (residual === 'key') fixture.keys.set(paths.slot, validKey);
      if (residual === 'pending key') fixture.keys.set(paths.pendingSlot, validKey);
      if (residual === 'unreadable key')
        fixture.readKey.mockRejectedValueOnce(new Error('Synthetic SecureStore read failure'));
      if (residual === 'empty listing') fixture.silentListing = true;
    });
    await expect(openFreshStore(context)).rejects.toMatchObject({
      code:
        residual === 'key' || residual === 'pending key'
          ? 'KEY'
          : residual === 'unreadable key'
            ? 'UNAVAILABLE'
            : 'FILE',
    });
    expect(fixture.sqlWrite).not.toHaveBeenCalled();
    expect(reservation()).toBeUndefined();
    expect(fixture.openSdk).not.toHaveBeenCalled();
    expect(fixture.writeKey).not.toHaveBeenCalled();
    expect(fixture.deleteKey).not.toHaveBeenCalled();
  });

  it.each([
    'empty',
    'short',
    'directory',
    'missing-key',
    'malformed-key',
    'pending-key',
    'unreadable-key',
    'other-vault',
  ] as const)('refuses %s before handing custody to the SDK', async (scenario) => {
    await (await openFreshStore(context)).close();
    const file = join(fixture.directory, paths.name);
    const filesBefore = readdirSync(fixture.directory);
    if (scenario === 'empty' || scenario === 'short')
      writeFileSync(file, Buffer.alloc(scenario === 'empty' ? 0 : 17));
    if (scenario === 'directory') {
      await rm(file);
      mkdirSync(file);
    }
    if (scenario === 'missing-key') fixture.keys.delete(paths.slot);
    if (scenario === 'malformed-key') fixture.keys.set(paths.slot, 'invalid');
    if (scenario === 'pending-key') fixture.keys.set(paths.pendingSlot, validKey);
    if (scenario === 'unreadable-key')
      fixture.readKey.mockRejectedValueOnce(new Error('Synthetic secure read failure'));
    const keysBefore = new Map(fixture.keys);
    await expect(
      openExistingStore(
        scenario === 'other-vault' ? { ...context, vaultId: 'AAAAAAAAAAAAAAAAAAAAAA' } : context,
      ),
    ).rejects.toBeDefined();
    expect(fixture.openSdk).toHaveBeenCalledTimes(1);
    expect(readdirSync(fixture.directory)).toEqual(filesBefore);
    expect([...keysBefore].every(([name, key]) => fixture.keys.get(name) === key)).toBe(true);
    expect(fixture.keys.size).toBe(keysBefore.size);
    expect(fixture.writeKey).toHaveBeenCalledTimes(1);
    expect(fixture.deleteKey).not.toHaveBeenCalled();
  });

  it('limits the reopen vault to a single read-only key and never invokes reset or conversion', async () => {
    await (await openFreshStore(context)).close();
    fixture.openSdk.mockImplementationOnce(
      async (options: {
        name: string;
        encryptionAtRest: boolean;
        convertPlaintext: boolean;
        vault: FakeVault;
      }) => {
        expect(options).toMatchObject({
          name: paths.name,
          encryptionAtRest: true,
          convertPlaintext: false,
        });
        const key = await options.vault.getSecret(paths.slot);
        expect(key?.byteLength).toBe(32);
        await expect(options.vault.getSecret(paths.pendingSlot)).rejects.toMatchObject({
          code: 'KEY',
        });
        await expect(options.vault.setSecret(paths.slot, new Uint8Array(32))).rejects.toMatchObject(
          { code: 'KEY' },
        );
        await expect(options.vault.deleteSecret(paths.slot)).rejects.toMatchObject({ code: 'KEY' });
        return { async close() {} };
      },
    );
    await (await openExistingStore(context)).close();
    expect(fixture.readKey).toHaveBeenCalledTimes(4);
    expect(fixture.writeKey).toHaveBeenCalledTimes(1);
  });
});
