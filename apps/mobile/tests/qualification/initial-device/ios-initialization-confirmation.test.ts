import { existsSync, mkdtempSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';
import { confirmFromRunner } from '../../../qualification/crypto/ios-initialization';

const { paths } = vi.hoisted(() => ({ paths: { document: '' } }));
vi.mock('react-native', () => ({ Platform: { OS: 'ios' } }));
vi.mock('expo', () => ({}));
vi.mock('expo-crypto', () => ({ randomUUID: () => 'fixture-nonce' }));
vi.mock('expo-file-system', async () => {
  const { existsSync, readFileSync, unlinkSync } = await import('node:fs');
  return {
    Paths: paths,
    File: class {
      private readonly path: string;
      constructor(root: string, name: string) {
        this.path = join(root, name);
      }
      get exists() {
        return existsSync(this.path);
      }
      textSync() {
        return readFileSync(this.path, 'utf8');
      }
      delete() {
        unlinkSync(this.path);
      }
    },
  };
});
vi.mock('../../../src/shared/crypto/random-provider', () => ({}));
vi.mock('../../../qualification/crypto/composition/initial-device-qualification-host', () => ({
  initialDeviceQualificationHost: {},
}));

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  rmSync(paths.document, { recursive: true, force: true });
});

it.each(['confirm', 'cancel', 'abort'] as const)(
  'settles only the active confirmation on %s',
  async (action) => {
    paths.document = mkdtempSync(join(tmpdir(), 'bunny-ios-confirmation-'));
    vi.useFakeTimers();
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    const controller = new AbortController();
    const binding = { account: 'account', vaultId: 'vault', publicationDigest: 'digest' };
    const confirmation = confirmFromRunner({ ...binding, signal: controller.signal }, 'backup');
    expect(log).toHaveBeenCalledWith(
      '[BunnyInitialization] WAIT ' +
        JSON.stringify({ nonce: 'fixture-nonce', ...binding, backupDigest: 'backup' }),
    );
    const decision = join(paths.document, 'initialization-confirmation-fixture-nonce');
    writeFileSync(join(paths.document, 'initialization-confirmation-stale'), 'confirm');
    writeFileSync(decision + '.tmp', action);
    vi.advanceTimersToNextTimer();
    expect(vi.getTimerCount()).toBe(1);
    if (action === 'abort') controller.abort();
    else {
      renameSync(decision + '.tmp', decision);
      vi.advanceTimersToNextTimer();
    }
    expect(await confirmation).toEqual(
      action === 'confirm'
        ? { kind: 'user-confirmed-independent-recovery-backup', ...binding }
        : null,
    );
    expect(existsSync(decision)).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
  },
);
