import { argon2id } from '@sonnetstationsolutions/expo-argon2';
import { beforeEach, expect, it, vi } from 'vitest';
import { ARGON2ID_V1 } from '@bunny-talks/crypto-backup';
import vector from '../../../../../packages/crypto/backup/tests/fixtures/password-derivation-v1.json';
import {
  observeAbandonment,
  observeNativeAdmission,
  observeNativeLifecycle,
} from '../../../qualification/android/crypto/native-argon2-diagnostics';
import { deriveMobileCredential } from '../../../src/auth/expo-credential';
import { createVaultNativeProvider } from '../../../src/shared/crypto/vault-native-provider';

vi.mock('@sonnetstationsolutions/expo-argon2', () => ({ argon2id: vi.fn() }));

const native = vi.mocked(argon2id);
const root = () => Uint8Array.from(Buffer.from(vector.root, 'hex'));
const nativeError = (code: string) => Object.assign(new Error('Native failure'), { code });

beforeEach(() => {
  native.mockReset().mockRejectedValueOnce(nativeError('ERR_ARGON2_INVALID_PARAMS'));
});

it('derives the mobile credential and refuses invalid Unicode before native admission', async () => {
  native.mockReset().mockResolvedValueOnce(root());
  const descriptor = { version: 1, profile: 'argon2id-64m-t3-p4-v19', salt: vector.salt } as const;

  await expect(deriveMobileCredential('🐇'.repeat(256) + 'x', descriptor)).rejects.toMatchObject({
    code: 'LIMIT_EXCEEDED',
  });
  await expect(deriveMobileCredential('Bunny\ud800', descriptor)).rejects.toMatchObject({
    code: 'INVALID_INPUT',
  });
  expect(await deriveMobileCredential(vector.password, descriptor)).toBe(
    Buffer.from(vector.credentialSecret, 'hex').toString('base64url'),
  );
  expect(native).toHaveBeenCalledTimes(1);
});

it.each(['application', 'diagnostic'] as const)(
  'accepts a native busy refusal when the %s call wins',
  async (winner) => {
    const winnerRoot = root();
    const followupRoot = root();
    if (winner === 'application') {
      native
        .mockResolvedValueOnce(winnerRoot)
        .mockRejectedValueOnce(nativeError('ERR_ARGON2_BUSY'));
    } else {
      native
        .mockRejectedValueOnce(nativeError('ERR_ARGON2_BUSY'))
        .mockResolvedValueOnce(winnerRoot);
    }
    native.mockResolvedValueOnce(followupRoot);

    const report = vi.fn();
    await observeNativeAdmission(report);

    expect(native).toHaveBeenCalledTimes(4);
    expect(native.mock.calls[0]?.[0].salt).toHaveLength(8);
    expect(report).toHaveBeenCalledExactlyOnceWith({
      label: expect.stringContaining('réponses observées'),
      status: 'pass',
    });
    expect(winnerRoot).toEqual(new Uint8Array(32));
    expect(followupRoot).toEqual(new Uint8Array(32));
  },
);

it('checks availability after two successes and reports an inconclusive overlap', async () => {
  native.mockResolvedValueOnce(root()).mockResolvedValueOnce(root()).mockResolvedValueOnce(root());
  const report = vi.fn();

  await observeNativeAdmission(report);

  expect(native).toHaveBeenCalledTimes(4);
  expect(report).toHaveBeenCalledExactlyOnceWith({
    label: expect.stringContaining('INCONCLUSIVE'),
    status: 'info',
  });
});

it('rejects an incorrect root even alongside a native busy refusal', async () => {
  native
    .mockResolvedValueOnce(new Uint8Array(32))
    .mockRejectedValueOnce(nativeError('ERR_ARGON2_BUSY'));
  const report = vi.fn();

  await observeNativeAdmission(report);

  expect(native).toHaveBeenCalledTimes(3);
  expect(report).toHaveBeenCalledExactlyOnceWith({ label: expect.any(String), status: 'fail' });
});

it('does not count the JavaScript guard as a native busy refusal', async () => {
  let complete!: (value: Uint8Array) => void;
  native
    .mockReset()
    .mockImplementationOnce(() => new Promise((resolve) => (complete = resolve)))
    .mockRejectedValueOnce(nativeError('ERR_ARGON2_INVALID_PARAMS'))
    .mockResolvedValueOnce(root());
  const held = createVaultNativeProvider().derive(
    Uint8Array.of(1),
    new Uint8Array(16),
    ARGON2ID_V1,
  );
  const report = vi.fn();
  try {
    await observeNativeAdmission(report);
    expect(native).toHaveBeenCalledTimes(3);
    expect(report).toHaveBeenCalledExactlyOnceWith({ label: expect.any(String), status: 'fail' });
  } finally {
    complete(root());
    (await held).fill(0);
  }
});

it('drops an abandoned result and only submits one overlapping probe', async () => {
  let complete!: (value: Uint8Array) => void;
  const first = new Promise<Uint8Array>((resolve) => (complete = resolve));
  const output = root();
  native
    .mockReset()
    .mockReturnValueOnce(first)
    .mockRejectedValueOnce(nativeError('ERR_ARGON2_BUSY'));
  const report = vi.fn();
  const observation = vi.fn();
  const attempt = new AbortController();
  const pending = observeNativeLifecycle(report, attempt.signal, observation);
  attempt.abort();
  attempt.abort();
  expect(native).toHaveBeenCalledTimes(2);
  complete(output);
  await pending;
  expect(report).toHaveBeenCalledWith({
    label: 'Demande après abandon : ERR_ARGON2_BUSY',
    status: 'info',
  });
  expect(report).toHaveBeenCalledWith({
    label: 'Résultat de la demande abandonnée écarté',
    status: 'info',
  });
  expect(report.mock.calls.every(([entry]) => entry.status !== 'pass')).toBe(true);
  expect(observation).toHaveBeenCalledExactlyOnceWith({
    discarded: true,
    conforming: true,
    contender: 'busy',
  });
  expect(output).toEqual(new Uint8Array(32));
});

it('reports uncertainty from the native boundary without retrying', async () => {
  native.mockReset().mockRejectedValue(nativeError('ERR_ARGON2_UNCERTAIN'));
  const report = vi.fn();

  await observeNativeLifecycle(report, new AbortController().signal);

  expect(native).toHaveBeenCalledTimes(1);
  expect(report).toHaveBeenLastCalledWith({
    label: 'Dérivation native : ERR_ARGON2_UNCERTAIN',
    status: 'info',
  });
});

it.each([
  ['busy', 'PASS', 3],
  ['conforming', 'INCONCLUSIVE', 2],
] as const)(
  'reports the abandonment verdict for a %s contender',
  async (contender, verdict, calls) => {
    native.mockReset().mockResolvedValueOnce(root());
    if (contender === 'busy') native.mockRejectedValueOnce(nativeError('ERR_ARGON2_BUSY'));
    else native.mockResolvedValueOnce(root());
    native.mockResolvedValueOnce(root());
    const report = vi.fn();

    await expect(observeAbandonment(report)).resolves.toBe(verdict);

    expect(native).toHaveBeenCalledTimes(calls);
    expect(report).toHaveBeenLastCalledWith({
      label: expect.stringContaining('réadmission Argon2id'),
      status: verdict === 'PASS' ? 'pass' : 'info',
    });
  },
);
