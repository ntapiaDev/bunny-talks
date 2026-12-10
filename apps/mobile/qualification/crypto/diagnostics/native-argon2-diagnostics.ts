import { bytesToHex, hexToBytes } from '@noble/hashes/utils.js';
import { argon2id } from '@sonnetstationsolutions/expo-argon2';
import { ARGON2ID_V1, encodeEnvelopePassword, KeyEnvelopeError } from '@bunny-talks/crypto-backup';
import { encodeBase64Url } from '@bunny-talks/crypto-backup/base64url';
import vector from '../../../../../packages/crypto/backup/tests/fixtures/password-derivation-v1.json';
import { deriveMobileCredential } from '../../../src/auth/expo-credential';
import { createVaultNativeProvider } from '../../../src/shared/crypto/vault-native-provider';
import type { DiagnosticEntry } from './diagnostic-entry';

function publicParameters() {
  return {
    password: new TextEncoder().encode(vector.password),
    salt: Uint8Array.from({ length: 16 }, (_, index) => index + 32),
    memory: ARGON2ID_V1.memoryKiB,
    iterations: ARGON2ID_V1.passes,
    parallelism: ARGON2ID_V1.parallelism,
    version: ARGON2ID_V1.version,
    hashLength: ARGON2ID_V1.outputBytes,
  };
}

const errorCode = (error: unknown) =>
  error instanceof Error && 'code' in error ? error.code : undefined;

export async function observeCredential(report: (entry: DiagnosticEntry) => void) {
  const descriptor = { version: 1, profile: 'argon2id-64m-t3-p4-v19', salt: vector.salt } as const;
  const label = 'Credential V1 : vecteur indépendant et bornes Unicode';
  const started = performance.now();
  const atLimit = '🐇'.repeat(256);
  const bytes = encodeEnvelopePassword(atLimit);
  try {
    if (bytes.length !== 1024 || bytes[0] !== 0xf0 || bytes[1023] !== 0x87) {
      throw new Error('Unexpected UTF-8 bytes at the password limit');
    }
    for (const [invalid, code] of [
      [atLimit + 'x', 'LIMIT_EXCEEDED'],
      ['Bunny\ud800', 'INVALID_INPUT'],
    ] as const) {
      try {
        await deriveMobileCredential(invalid, descriptor);
        throw new Error('Invalid credential input accepted');
      } catch (error) {
        if (!(error instanceof KeyEnvelopeError) || error.code !== code) throw error;
      }
    }
    const secret = await deriveMobileCredential(vector.password, descriptor);
    if (secret !== encodeBase64Url(hexToBytes(vector.credentialSecret))) {
      throw new Error('Credential V1 vector mismatch');
    }
    report({ label, status: 'pass', durationMs: Math.round(performance.now() - started) });
  } finally {
    bytes.fill(0);
  }
}

async function observePublicDerivation() {
  const params = publicParameters();
  let output: Uint8Array | undefined;
  try {
    output = await argon2id(params);
    return bytesToHex(output) === vector.root ? 'conforme' : 'résultat inattendu';
  } catch (error) {
    const code = errorCode(error);
    return code === 'ERR_ARGON2_BUSY' || code === 'ERR_ARGON2_UNCERTAIN'
      ? code
      : 'erreur inattendue';
  } finally {
    output?.fill(0);
    params.password.fill(0);
    params.salt.fill(0);
  }
}

/** An abandoned result is discarded while the native operation keeps its own lifetime. */
export async function observeNativeLifecycle(
  report: (entry: DiagnosticEntry) => void,
  signal: AbortSignal,
  observe?: (outcome: {
    discarded: boolean;
    conforming: boolean;
    contender: 'busy' | 'conforming' | 'failed' | 'not-run';
  }) => void,
) {
  let contender: Promise<string> | undefined;
  const reportResult = (
    label: string,
    result: Awaited<ReturnType<typeof observePublicDerivation>>,
  ) =>
    report({
      label: `${label} : ${result}`,
      status: result === 'conforme' ? 'pass' : result.startsWith('ERR_ARGON2_') ? 'info' : 'fail',
    });
  const abandon = () => {
    report({ label: 'Abandon demandé', status: 'info' });
    contender = observePublicDerivation().then((result) => {
      reportResult('Demande après abandon', result);
      return result;
    });
  };
  signal.addEventListener('abort', abandon, { once: true });
  try {
    report({ label: 'Dérivation demandée', status: 'info' });
    const result = await observePublicDerivation();
    const discarded = signal.aborted;
    if (discarded) {
      report({ label: 'Résultat de la demande abandonnée écarté', status: 'info' });
    } else {
      reportResult('Dérivation native', result);
    }
    const refusal = await contender;
    if (observe) {
      const outcomes = { ERR_ARGON2_BUSY: 'busy', conforme: 'conforming' } as const;
      observe({
        discarded,
        conforming: result === 'conforme',
        contender:
          refusal === undefined
            ? 'not-run'
            : (outcomes[refusal as keyof typeof outcomes] ?? 'failed'),
      });
    }
  } finally {
    signal.removeEventListener('abort', abandon);
  }
}

export async function observeAbandonment(report: (entry: DiagnosticEntry) => void) {
  const controller = new AbortController();
  const observation = { contender: 'failed' };
  const pending = observeNativeLifecycle(report, controller.signal, (outcome) => {
    if (outcome.discarded && outcome.conforming) observation.contender = outcome.contender;
  });
  controller.abort();
  await pending;
  const label = 'Abandon, refus concurrent et réadmission Argon2id';
  if (observation.contender === 'conforming') {
    report({ label: label + ' : chevauchement non observé', status: 'info' });
    return 'INCONCLUSIVE';
  }
  if (observation.contender !== 'busy' || (await observePublicDerivation()) !== 'conforme') {
    throw new Error('Native abandonment or readmission not established');
  }
  report({ label, status: 'pass' });
  return 'PASS';
}

/** Uses public fixtures to observe native admission independently of the retained JS guard. */
export async function observeNativeAdmission(report: (entry: DiagnosticEntry) => void) {
  const params = publicParameters();
  const label = 'Argon2id natif : admission et refus concurrent';
  try {
    try {
      const unexpected = await argon2id({ ...params, salt: new Uint8Array(8) });
      unexpected.fill(0);
      throw new Error('Expected native validation failure');
    } catch (error) {
      if (errorCode(error) !== 'ERR_ARGON2_INVALID_PARAMS') throw error;
    }
    const application = createVaultNativeProvider();
    const applicationRequest = application.derive(params.password, params.salt, ARGON2ID_V1);
    const diagnosticRequest = argon2id(params);
    const results = await Promise.allSettled([applicationRequest, diagnosticRequest]);
    const outputs = results.flatMap((result) =>
      result.status === 'fulfilled' ? [result.value] : [],
    );
    const refusal = results.find((result) => result.status === 'rejected');
    try {
      if (
        outputs.length === 0 ||
        outputs.some((output) => bytesToHex(output) !== vector.root) ||
        (refusal && errorCode(refusal.reason) !== 'ERR_ARGON2_BUSY')
      )
        throw new Error('Unexpected concurrent Argon2id results');
    } finally {
      for (const output of outputs) output.fill(0);
    }
    const next = await argon2id(params);
    try {
      if (bytesToHex(next) !== vector.root) throw new Error('Unexpected root');
    } finally {
      next.fill(0);
    }
    report(
      refusal
        ? { label: `${label} : réponses observées`, status: 'pass' }
        : { label: `${label} : INCONCLUSIVE, chevauchement à établir`, status: 'info' },
    );
  } catch {
    report({ label, status: 'fail' });
  } finally {
    params.password.fill(0);
    params.salt.fill(0);
  }
}
