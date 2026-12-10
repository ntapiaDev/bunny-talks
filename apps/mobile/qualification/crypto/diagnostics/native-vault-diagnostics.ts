import { bytesToHex } from '@noble/hashes/utils.js';
import * as SecureStore from 'expo-secure-store';
import type { Argon2idProvider } from '@bunny-talks/crypto-backup';
import {
  createAccountVault,
  openAccountVaultForAuthentication,
  openAccountVaultWithPassword,
  openAccountVaultWithRecoveryKey,
  rewrapAccountVaultPassword,
} from '@bunny-talks/crypto-backup';
import vector from '../../../../../packages/crypto/backup/tests/fixtures/account-vault-v1.json';
import nativeVector from '../../../../../packages/crypto/backup/tests/fixtures/native-vault-v1.json';
import derivationVector from '../../../../../packages/crypto/backup/tests/fixtures/password-derivation-v1.json';
import { expoCryptographicRandomSource } from '../../../src/shared/crypto/random-provider';
import type { DiagnosticEntry } from './diagnostic-entry';

const encode = new TextEncoder();
const decode = new TextDecoder();
const recovery = Uint8Array.from({ length: 32 }, (_, i) => i + 1);
const password = derivationVector.password;
const descriptor = JSON.stringify({
  version: 1,
  profile: 'argon2id-64m-t3-p4-v19',
  salt: derivationVector.salt,
});
const context = { account: 'native-vault-diagnostic', vaultId: 'AAECAwQFBgcICQoLDA0ODw' };
const storage = 'bunny.native-vault.diagnostic.v1';
const check = (value: unknown) => {
  if (!value) throw new Error('CHECK_FAILED');
};

/** Public test credentials only. One manually requested step at a time, fail-stop. */
export function createNativeVaultDiagnostics(provider: Argon2idProvider) {
  let index = 0;
  let stopped = false;
  let running = false;
  let publication: Uint8Array | undefined;
  let kdfs = 0;
  const bounded: Argon2idProvider = {
    async derive(...args) {
      if (++kdfs > 16) throw new Error('DIAGNOSTIC_BUDGET');
      return provider.derive(...args);
    },
  };
  const opened = async (data: Uint8Array, pass: string) => {
    const result = await openAccountVaultWithPassword(data, pass, context, bounded);
    check(result.ok);
    if (result.ok) {
      try {
        check(decode.decode(result.plaintext) === 'public native vault payload');
      } finally {
        result.plaintext.fill(0);
      }
    }
  };
  const restored = async (data: Uint8Array) => {
    const result = await openAccountVaultWithRecoveryKey(data, recovery, context);
    check(result.ok);
    if (result.ok) {
      try {
        check(decode.decode(result.plaintext) === 'public native vault payload');
      } finally {
        result.plaintext.fill(0);
      }
    }
  };
  const rewrap = async (
    access: { type: 'password'; password: string } | { type: 'recovery'; recoveryKey: Uint8Array },
    next: string,
  ) => {
    const before = kdfs;
    const old = JSON.parse(decode.decode(publication!)) as {
      content: string;
      recoveryEnvelope: string;
    };
    const result = await rewrapAccountVaultPassword(
      publication!,
      context,
      access,
      next,
      expoCryptographicRandomSource,
      bounded,
    );
    const updated = JSON.parse(decode.decode(result)) as typeof old;
    check(kdfs - before === (access.type === 'password' ? 2 : 1));
    check(old.content === updated.content && old.recoveryEnvelope === updated.recoveryEnvelope);
    publication = result;
  };
  const steps: [string, () => Promise<void>][] = [
    [
      'Création native du coffre (1 KDF)',
      async () => {
        let counter = 0;
        // Deterministic entropy is exclusively for this public interoperability fixture.
        const fixtureRandom = {
          async fill(bytes: Uint8Array) {
            // The public credential descriptor supplies the salt in the existing fixture.
            if (counter === 32) counter += 16;
            for (let i = 0; i < bytes.length; i++) bytes[i] = counter++ % 256;
          },
        };
        const result = await createAccountVault(
          context,
          password,
          descriptor,
          recovery,
          encode.encode('public native vault payload'),
          fixtureRandom,
          {
            async derive(...args) {
              const root = await bounded.derive(...args);
              if (bytesToHex(root) !== derivationVector.root) {
                root.fill(0);
                throw new Error('Unexpected root');
              }
              return root;
            },
          },
        );
        check(kdfs === 1);
        check(decode.decode(result) === nativeVector.publication);
        publication = result;
      },
    ],
    [
      'Ouverture et dérivation du credential (1 KDF)',
      async () => {
        const before = kdfs;
        const result = await openAccountVaultForAuthentication(
          publication!,
          password,
          descriptor,
          context,
          bounded,
        );
        try {
          check(kdfs === before + 1);
          check(result.ok && decode.decode(result.plaintext) === 'public native vault payload');
          check(
            result.credentialSecret &&
              bytesToHex(result.credentialSecret) === derivationVector.credentialSecret,
          );
        } finally {
          if (result.ok) result.plaintext.fill(0);
          result.credentialSecret?.fill(0);
        }
      },
    ],
    ['Ouverture récupération (sans KDF)', async () => restored(publication!)],
    [
      'Réenveloppement ancien mot de passe (2 KDF)',
      async () => rewrap({ type: 'password', password }, password + '2'),
    ],
    [
      'Accès après réenveloppement (1 KDF)',
      async () => {
        await opened(publication!, password + '2');
        await restored(publication!);
      },
    ],
    [
      'Réenveloppement récupération (1 KDF)',
      async () => rewrap({ type: 'recovery', recoveryKey: recovery }, password + '3'),
    ],
    [
      'Manifest et deux accès finaux (1 KDF)',
      async () => {
        await opened(publication!, password + '3');
        await restored(publication!);
      },
    ],
    [
      'Rejets secrets et contexte (1 KDF)',
      async () => {
        const bad = await openAccountVaultWithPassword(publication!, 'incorrect', context, bounded);
        check(!bad.ok && bad.code === 'AUTHENTICATION_FAILED');
        const key = await openAccountVaultWithRecoveryKey(
          publication!,
          new Uint8Array(32),
          context,
        );
        check(!key.ok && key.code === 'AUTHENTICATION_FAILED');
        const ctx = await openAccountVaultWithPassword(
          publication!,
          password + '3',
          { ...context, account: 'other' },
          bounded,
        );
        check(!ctx.ok && ctx.code === 'CONTEXT_MISMATCH');
      },
    ],
    [
      'Vecteur Node vers Android (1 KDF)',
      async () => {
        const result = await openAccountVaultWithPassword(
          encode.encode(vector.publication),
          vector.password,
          vector.context,
          bounded,
        );
        check(result.ok);
        if (result.ok) {
          try {
            check(
              Array.from(result.plaintext, (b) => b.toString(16).padStart(2, '0')).join('') ===
                vector.plaintext,
            );
          } finally {
            result.plaintext.fill(0);
          }
        }
      },
    ],
    [
      'Persistance isolée (sans KDF)',
      async () => {
        check((await SecureStore.getItemAsync(storage)) === null);
        const value = decode.decode(publication!);
        await SecureStore.setItemAsync(storage, value);
        check((await SecureStore.getItemAsync(storage)) === value);
      },
    ],
  ];
  async function runStep(report: (entry: DiagnosticEntry) => void) {
    const [label, run] = steps[index]!;
    const start = performance.now();
    const before = kdfs;
    let ticks = 0;
    const timer = setInterval(() => {
      ticks++;
    }, 50);
    try {
      await run();
      index++;
      report({
        label: `${label} ; activité JS ${ticks} ; KDF cumulés ${kdfs}/16`,
        status: 'pass',
        kdfCount: kdfs - before,
        durationMs: Math.round(performance.now() - start),
      });
    } catch {
      stopped = true;
      report({ label, status: 'fail' });
    } finally {
      clearInterval(timer);
    }
  }

  return {
    label: () =>
      stopped
        ? 'Diagnostic arrêté'
        : (steps[index]?.[0] ?? 'Terminé : arrêt forcé puis réouverture'),
    async next(report: (entry: DiagnosticEntry) => void) {
      if (running || stopped || index >= steps.length) return;
      running = true;
      try {
        await runStep(report);
      } finally {
        running = false;
      }
    },
    async run(report: (entry: DiagnosticEntry) => void) {
      if (running || stopped || index !== 0) return false;
      running = true;
      try {
        while (index < steps.length && !stopped) await runStep(report);
        return !stopped;
      } finally {
        running = false;
      }
    },
    async reopen(report: (entry: DiagnosticEntry) => void) {
      if (running || stopped) return;
      running = true;
      const start = performance.now();
      const before = kdfs;
      try {
        // A fresh controller has no in-memory candidate. Do not certify a same-runtime read.
        check(publication === undefined);
        const saved = await SecureStore.getItemAsync(storage);
        check(saved);
        await opened(encode.encode(saved!), password + '3');
        await restored(encode.encode(saved!));
        report({
          label: 'Publication persistée : deux accès (nouveau contrôleur)',
          status: 'pass',
          kdfCount: kdfs - before,
          durationMs: Math.round(performance.now() - start),
        });
      } catch {
        stopped = true;
        report({ label: 'Réouverture persistante', status: 'fail' });
      } finally {
        running = false;
      }
    },
  };
}
