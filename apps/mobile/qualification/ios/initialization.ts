import { sha256 } from '@noble/hashes/sha2.js';
import { hexToBytes } from '@noble/hashes/utils.js';
import { requireNativeModule } from 'expo';
import { randomUUID } from 'expo-crypto';
import { File, Paths } from 'expo-file-system';
import { Platform } from 'react-native';
import { generateVaultId } from '@bunny-talks/crypto-backup';
import { encodeBase64Url } from '@bunny-talks/crypto-backup/base64url';
import { expoCryptographicRandomSource } from '../../src/shared/crypto/random-provider';
import type { ApplicationHttpsModule } from '../../src/shared/http/native-https-transport';
import { createNativeHttpsTransport } from '../../src/shared/http/native-https-transport';
import { validBootstrapVaultId } from '../../src/vault/bootstrap/bootstrap-store-context';
import { codeOf } from '../initialization/initial-device-qualification-diagnostics';
import {
  initialDeviceQualificationHost as host,
  qualificationRegistrationDetails,
} from '../initialization/initial-device-qualification-host';
import { recoveryConfirmation } from '../initialization/initial-device-qualification-runtime';

const marker = '[BunnyInitialization] ';
const origin = 'https://localhost:30443';

function requireCheck(value: unknown, code: string): asserts value {
  if (!value) throw new Error(code);
}

async function expectRefusal(act: () => Promise<unknown>, code: string) {
  try {
    await act();
  } catch (error) {
    requireCheck(codeOf(error) === code, 'unexpected-partial-refusal');
    return;
  }
  throw new Error('partial-operation-admitted');
}

function fixtureInput() {
  const file = new File(Paths.document, 'initialization-input.json');
  const input = JSON.parse(file.textSync()) as Record<string, unknown>;
  file.delete();
  return input;
}

export function confirmFromRunner(
  input: Parameters<typeof recoveryConfirmation>[0],
  backupDigest: string,
) {
  if (input.signal.aborted) return Promise.resolve(null);
  const nonce = randomUUID();
  const decision = new File(Paths.document, `initialization-confirmation-${nonce}`);
  return new Promise<ReturnType<typeof recoveryConfirmation>>((resolve, reject) => {
    const stop = () => {
      clearInterval(poll);
      input.signal.removeEventListener('abort', cancel);
    };
    const cancel = () => {
      stop();
      resolve(null);
    };
    const poll = setInterval(() => {
      try {
        if (!decision.exists) return;
        const action = decision.textSync();
        decision.delete();
        if (action !== 'confirm' && action !== 'cancel') throw new Error('invalid-confirmation');
        stop();
        resolve(action === 'confirm' ? recoveryConfirmation(input) : null);
      } catch (error) {
        stop();
        reject(error);
      }
    }, 200);
    input.signal.addEventListener('abort', cancel, { once: true });
    const { account, vaultId, publicationDigest } = input;
    console.log(
      marker +
        'WAIT ' +
        JSON.stringify({ nonce, account, vaultId, publicationDigest, backupDigest }),
    );
  });
}

async function probe(phase: string, native: ApplicationHttpsModule) {
  const transport = createNativeHttpsTransport(() => native);
  const request = (base: string) =>
    transport({
      url: base + '/v1/session',
      method: 'GET',
      headers: { accept: 'application/json' },
      maxResponseBytes: 1024,
      timeoutMs: 5000,
      signal: new AbortController().signal,
      redirect: 'error',
      credentials: 'omit',
      retry: 'never',
    });
  const result = await request(origin);
  if (phase === 'untrusted') {
    requireCheck(!result.ok && result.kind === 'network', 'untrusted-origin-admitted');
    return;
  }
  requireCheck(result.ok && result.status === 401, 'trusted-origin-unreachable');
  for (const other of ['https://localhost:30444', 'http://localhost:30445']) {
    const refusal = await request(other);
    requireCheck(!refusal.ok && refusal.kind === 'network', 'other-origin-admitted');
  }
}

export async function runInitialization(phase: unknown) {
  try {
    requireCheck(
      Platform.OS === 'ios' &&
        !__DEV__ &&
        Reflect.get(globalThis, 'HermesInternal') &&
        host.application,
      'initialization-unavailable',
    );
    const app = host.application;
    if (phase === 'untrusted' || phase === 'trusted') {
      await probe(phase, requireNativeModule<ApplicationHttpsModule>('ApplicationHttps'));
    } else if (phase === 'partial') {
      const { sessionId, vaultId, password, recoveryKey } = fixtureInput();
      requireCheck(
        typeof sessionId === 'string' &&
          validBootstrapVaultId(vaultId) &&
          typeof password === 'string' &&
          typeof recoveryKey === 'string' &&
          /^[a-f0-9]{64}$/.test(recoveryKey),
        'invalid-partial-input',
      );
      const session = await app.validateOriginalSession();
      requireCheck(
        session.status === 'active' && session.session.sessionId === sessionId,
        'original-session-unavailable',
      );
      requireCheck(
        (await app.discoverLocalContext()).status === 'partial',
        'partial-state-not-refused',
      );
      const context = {
        account: session.session.accountId,
        device: session.session.deviceId,
        vaultId,
      };
      const key = hexToBytes(recoveryKey);
      try {
        await expectRefusal(
          () => app.initializeLocal({ mode: 'create', context, password, recoveryKey: key }),
          'LOCAL_CONTEXT_ALREADY_EXISTS',
        );
        await expectRefusal(
          () => app.initializeLocal({ mode: 'resume-password', context, password }),
          'LOCAL_CONTEXT_NOT_REOPENABLE',
        );
        await expectRefusal(() => app.recoverReceipt(), 'LOCAL_CONTEXT_REQUIRED');
      } finally {
        key.fill(0);
      }
    } else if (phase === 'resume') {
      const session = await app.validateOriginalSession();
      requireCheck(session.status === 'active', 'original-session-unavailable');
      const discovery = await app.discoverLocalContext();
      requireCheck(
        discovery.status === 'operation-prepared-or-uncertain',
        'journal-not-recoverable',
      );
      const server = await app.recoverReceipt();
      requireCheck(
        server.status === 'committed' && server.source === 'server',
        'server-receipt-mismatch',
      );
      const local = await app.recoverReceipt();
      requireCheck(
        local.status === 'committed' && local.source === 'local-journal',
        'local-receipt-mismatch',
      );
      console.log(
        marker +
          'RECEIPT ' +
          JSON.stringify({ sessionId: session.session.sessionId, server, local }),
      );
    } else {
      const { email, token, password, recoveryKey } = fixtureInput();
      requireCheck(
        typeof email === 'string' && /^initialization-[a-f0-9]+@example\.test$/.test(email),
        'invalid-fixture-email',
      );
      if (phase === 'registration') {
        const requested = await app.requestEmailVerification({ email });
        requireCheck(requested.status === 'accepted', 'registration-request-refused');
      } else {
        requireCheck(
          phase === 'activation' &&
            typeof token === 'string' &&
            typeof password === 'string' &&
            typeof recoveryKey === 'string' &&
            /^[a-f0-9]{64}$/.test(recoveryKey),
          'invalid-activation-input',
        );
        const passwordResult = await app.checkNewPassword(password);
        requireCheck(
          passwordResult === 'clear' || app.confirmNewPassword(password),
          'password-decision-refused',
        );
        const registered = await app.completeEmailVerification({
          token,
          password,
          ...qualificationRegistrationDetails,
        });
        requireCheck(registered.status === 'account-created', 'registration-completion-refused');
        await app.login({ email, password });
        const session = await app.validateOriginalSession();
        requireCheck(session.status === 'active', 'new-session-unavailable');
        requireCheck((await app.discoverLocalContext()).status === 'none', 'local-context-exists');
        const context = {
          account: session.session.accountId,
          device: session.session.deviceId,
          vaultId: await generateVaultId(expoCryptographicRandomSource),
        };
        const key = hexToBytes(recoveryKey);
        const backupDigest = encodeBase64Url(sha256(key));
        try {
          await app.initializeLocal({
            mode: 'create',
            context,
            password,
            recoveryKey: Uint8Array.from(key),
          });
          const release = host.registerConfirmationPresenter((input) =>
            confirmFromRunner(input, backupDigest),
          );
          try {
            const result = await app.activate({ password, recoveryKey: Uint8Array.from(key) });
            if (result.status === 'emission-uncertain') return;
            throw new Error(`activation-settled-${result.status}`);
          } finally {
            release();
          }
        } finally {
          key.fill(0);
        }
      }
    }
    await host.stop();
    console.log(marker + 'DONE ' + JSON.stringify({ phase, verdict: 'PASS' }));
  } catch (error) {
    console.log(marker + 'DETAIL ' + (error instanceof Error ? error.stack : codeOf(error)));
    console.log(marker + 'DONE ' + JSON.stringify({ phase, verdict: 'FAIL' }));
  }
}
