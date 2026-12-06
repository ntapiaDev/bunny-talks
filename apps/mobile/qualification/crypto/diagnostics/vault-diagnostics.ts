import { CryptoDigestAlgorithm, digestStringAsync, getRandomValues } from 'expo-crypto';
import * as SecureStore from 'expo-secure-store';
import {
  deriveRecoveryWrappingKey,
  generateMasterKey,
  generateRecoveryKey,
  generateVaultId,
  openAccountVaultWithRecoveryKey,
  validateAccountVault,
} from '@bunny-talks/crypto-backup';
import vector from '../../../../../packages/crypto/backup/tests/fixtures/account-vault-v1.json';
import recoveryVector from '../../../../../packages/crypto/backup/tests/fixtures/key-envelope-recovery.json';
import { expoCryptographicRandomSource } from '../../../src/shared/crypto/random-provider';
import type { DiagnosticEntry } from './diagnostic-entry';
import { classifyVaultDiagnosticRecords } from './vault-diagnostic-state';

const prefix = 'bunny.vault.diagnostic.v1.';
const hex = (bytes: Uint8Array) =>
  Array.from(bytes, (value) => value.toString(16).padStart(2, '0')).join('');
const unhex = (value: string) => {
  if (!/^(?:[0-9a-f]{2})+$/.test(value)) throw new Error('Invalid diagnostic bytes');
  return Uint8Array.from(value.match(/../g)!, (byte) => parseInt(byte, 16));
};
const same = (a: Uint8Array, b: Uint8Array) =>
  a.length === b.length && a.every((value, index) => value === b[index]);
function requireCheck(value: unknown): asserts value {
  if (!value) throw new Error('Diagnostic check failed');
}
const text = new TextEncoder();

/** Diagnostic data only; failure never resets existing records. */
export async function runVaultDiagnostics(report: (entry: DiagnosticEntry) => void): Promise<void> {
  let stage = 'Initialisation coffre';
  let recovery: Uint8Array | undefined;
  let master: Uint8Array | undefined;
  const step = async <T>(label: string, run: () => Promise<T>): Promise<T> => {
    stage = label;
    report({ label: `${label} : en cours`, status: 'info' });
    const start = performance.now();
    const result = await run();
    report({ label, status: 'pass', durationMs: Math.round(performance.now() - start) });
    return result;
  };
  try {
    requireCheck(
      'HermesInternal' in globalThis && globalThis.crypto?.getRandomValues === getRandomValues,
    );
    const records = await Promise.all(
      ['password', 'recovery', 'publication', 'witness'].map((name) =>
        SecureStore.getItemAsync(prefix + name),
      ),
    );
    const [, , oldPublication, oldWitness] = records;
    if (classifyVaultDiagnosticRecords(records) === 'partial')
      throw new Error('Partial diagnostic state');
    if (oldWitness && oldPublication) {
      const witness = JSON.parse(oldWitness) as {
        process: string;
        account: string;
        vaultId: string;
        digest: string;
      };
      requireCheck(
        typeof witness.process === 'string' &&
          typeof witness.account === 'string' &&
          typeof witness.vaultId === 'string' &&
          /^[0-9a-f]{64}$/.test(witness.digest),
      );
      requireCheck(
        (await digestStringAsync(CryptoDigestAlgorithm.SHA256, oldPublication)) === witness.digest,
      );
      const context = { account: witness.account, vaultId: witness.vaultId };
      const publication = text.encode(oldPublication);
      requireCheck(validateAccountVault(publication, context).ok);
      report({
        label: 'Publication historique retrouvée et contrôlée en lecture seule',
        status: 'info',
      });
      return;
    }
    await step('Génération native des secrets', async () => {
      master = await generateMasterKey(expoCryptographicRandomSource);
      recovery = await generateRecoveryKey(expoCryptographicRandomSource);
      await generateVaultId(expoCryptographicRandomSource);
      requireCheck(master.length === 32 && recovery.length === 32 && !same(master, recovery));
    });
    await step('Vecteur indépendant HKDF récupération', async () => {
      const actual = deriveRecoveryWrappingKey(
        unhex(recoveryVector.secret),
        unhex(recoveryVector.salt),
      );
      try {
        requireCheck(hex(actual) === recoveryVector.key);
      } finally {
        actual.fill(0);
      }
    });
    await step('Vecteur indépendant : publication et manifest', async () => {
      const fixed = await openAccountVaultWithRecoveryKey(
        text.encode(vector.publication),
        unhex(vector.recoveryKey),
        vector.context,
      );
      requireCheck(fixed.ok && hex(fixed.plaintext) === vector.plaintext);
      fixed.plaintext.fill(0);
      const wrongKey = await openAccountVaultWithRecoveryKey(
        text.encode(vector.publication),
        new Uint8Array(32),
        vector.context,
      );
      requireCheck(!wrongKey.ok && wrongKey.code === 'AUTHENTICATION_FAILED');
      const wrongAccount = await openAccountVaultWithRecoveryKey(
        text.encode(vector.publication),
        unhex(vector.recoveryKey),
        { ...vector.context, account: 'other' },
      );
      requireCheck(!wrongAccount.ok && wrongAccount.code === 'CONTEXT_MISMATCH');
      const changed = JSON.parse(vector.publication) as { manifest: { mac: string } };
      changed.manifest.mac = 'A'.repeat(43);
      const wrongMac = await openAccountVaultWithRecoveryKey(
        text.encode(JSON.stringify(changed)),
        unhex(vector.recoveryKey),
        vector.context,
      );
      requireCheck(!wrongMac.ok && wrongMac.code === 'AUTHENTICATION_FAILED');
    });
    report({ label: 'Contrôles rapides terminés', status: 'info' });
  } catch {
    report({ label: stage, status: 'fail' });
  } finally {
    master?.fill(0);
    recovery?.fill(0);
  }
}
