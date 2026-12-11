import { existsSync, mkdtempSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';
import { confirmFromRunner, runInitialization } from '../../../qualification/ios/initialization';

const { paths, host } = vi.hoisted(() => ({
  paths: { document: '' },
  host: {
    stop: vi.fn(),
    application: {
      validateOriginalSession: vi.fn(),
      discoverLocalContext: vi.fn(),
      initializeLocal: vi.fn(),
      recoverReceipt: vi.fn(),
    },
  },
}));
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
vi.mock('../../../qualification/initialization/initial-device-qualification-host', () => ({
  initialDeviceQualificationHost: host,
}));

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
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

it.each(['refused', 'admitted'])('reports the partial-state operations as %s', async (outcome) => {
  paths.document = mkdtempSync(join(tmpdir(), 'bunny-ios-partial-'));
  vi.stubGlobal('__DEV__', false);
  vi.stubGlobal('HermesInternal', {});
  const log = vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
  const app = host.application;
  for (const mock of Object.values(app)) mock.mockReset();
  const context = { account: 'account', device: 'device', vaultId: 'AAAAAAAAAAAAAAAAAAAAAA' };
  const password = 'Synthetic-password';
  const sessionId = 'original-session';
  const input = join(paths.document, 'initialization-input.json');
  writeFileSync(
    input,
    JSON.stringify({ sessionId, vaultId: context.vaultId, password, recoveryKey: '42'.repeat(32) }),
  );
  app.validateOriginalSession.mockResolvedValue({
    status: 'active',
    session: { accountId: context.account, deviceId: context.device, sessionId },
  });
  app.discoverLocalContext.mockResolvedValue({ status: 'partial' });
  app.initializeLocal.mockImplementation(async ({ recoveryKey }: { recoveryKey?: Uint8Array }) => {
    if (recoveryKey) {
      expect([...recoveryKey]).toEqual(Array<number>(32).fill(0x42));
      throw Object.assign(new Error(), { code: 'LOCAL_CONTEXT_ALREADY_EXISTS' });
    }
    throw Object.assign(new Error(), { code: 'LOCAL_CONTEXT_NOT_REOPENABLE' });
  });
  if (outcome === 'refused')
    app.recoverReceipt.mockRejectedValue(
      Object.assign(new Error(), { code: 'LOCAL_CONTEXT_REQUIRED' }),
    );
  else app.recoverReceipt.mockResolvedValue({ status: 'committed' });

  await runInitialization('partial');

  expect(existsSync(input)).toBe(false);
  expect(app.validateOriginalSession).toHaveBeenCalledOnce();
  expect(app.initializeLocal).toHaveBeenNthCalledWith(1, {
    context,
    mode: 'create',
    password,
    recoveryKey: new Uint8Array(32),
  });
  expect(app.initializeLocal).toHaveBeenNthCalledWith(2, {
    context,
    mode: 'resume-password',
    password,
  });
  expect(app.recoverReceipt).toHaveBeenCalledOnce();
  expect(log).toHaveBeenCalledWith(
    '[BunnyInitialization] DONE ' +
      JSON.stringify({ phase: 'partial', verdict: outcome === 'refused' ? 'PASS' : 'FAIL' }),
  );
});
