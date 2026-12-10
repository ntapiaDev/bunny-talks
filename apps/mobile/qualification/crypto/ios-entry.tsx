import '../../src/shared/crypto/random-provider';
import { registerRootComponent, requireNativeModule } from 'expo';
import { AppState, Platform, Settings, Text } from 'react-native';
import { createPasswordCheck } from '../../src/auth/password-check';
import type { ApplicationHttpsModule } from '../../src/shared/http/native-https-transport';
import { createNativePasswordRangeTransport } from '../../src/shared/http/native-https-transport';
import { createBootstrapOperationMetadataStore } from '../../src/vault/bootstrap/bootstrap-operation-metadata';
import { parseBootstrapOperationRecord } from '../../src/vault/bootstrap/bootstrap-operation-record';
import {
  localExpoStorePaths,
  openExistingStore,
  openFreshStore,
} from '../../src/vault/bootstrap/expo-local-store';
import {
  passwordRangeInput,
  passwordRangeLimit,
  passwordRangeProbes,
} from '../https/password-range';
import type { DiagnosticEntry } from './diagnostics/diagnostic-entry';
import { runDiagnostics } from './diagnostics/diagnostics';
import {
  initializationInterruption,
  initializationScenarios,
} from './diagnostics/initialization-diagnostics';
import { observeAbandonment, observeCredential } from './diagnostics/native-argon2-diagnostics';

const marker = '[BunnyCryptoSynthetic] ';
const context = {
  account: 'synthetic-ios-j1',
  device: 'd8c49125-e0fb-4a9e-bdc2-09c57ad4382a',
  sessionId: '27dbc8d8-b60d-47f9-8282-f7fc5e4b7464',
  vaultId: 'AAECAwQFBgcICQoLDA0ODw',
};
const candidateDigest = 'A'.repeat(43);
const journal = JSON.stringify({
  format: 'bootstrap-operation-v1',
  ...context,
  operationId: 'dd4e4766-e231-4469-94e1-ca2456bc90a7',
  expectedCredentialRevision: '1',
  candidateDigest,
  status: 'emission-uncertain',
});
type Native = ApplicationHttpsModule & {
  executeFixturePasswordRange(id: string, prefix: string): Promise<unknown>;
  qualificationStoreAccessGroup(key: string): string | null;
};
type Verdict = 'PASS' | 'FAIL' | 'INCONCLUSIVE';
type Diagnostic = (report: (entry: DiagnosticEntry) => void) => Promise<Verdict | void>;

const pending = initializationInterruption('reservation');
const identity = initializationInterruption('identity');
const ready = initializationInterruption('ready');
const diagnostics = {
  credential: { derivation: observeCredential, abandonment: observeAbandonment },
  initialization: {
    nominal: initializationScenarios.nominal.run,
    contention: initializationScenarios.contention.run,
    missingKey: initializationScenarios.missingKey.run,
    wrongKey: initializationScenarios.wrongKey.run,
  },
  interruptionPending: { checkpoint: pending.prepare.run },
  resumePending: { localStore: pending.resume.run },
  interruptionIdentity: { checkpoint: identity.prepare.run },
  resumeIdentity: { localStore: identity.resume.run },
  interruptionReady: { checkpoint: ready.prepare.run },
  resumeReady: { localStore: ready.resume.run },
  exchange: { directExchange: (report) => runDiagnostics(report, 'fresh') },
  exchangeReopen: { directExchangeAndArchive: (report) => runDiagnostics(report, 'reopen') },
} satisfies Record<string, Record<string, Diagnostic>>;

function isDiagnosticPhase(phase: unknown): phase is keyof typeof diagnostics {
  return typeof phase === 'string' && Object.hasOwn(diagnostics, phase);
}

function emitResult(phase: string, started: number, verdict: Verdict, evidence: object = {}) {
  console.log(
    marker +
      'DONE ' +
      JSON.stringify({
        phase,
        verdict,
        ...evidence,
        durationMs: Math.round(performance.now() - started),
      }),
  );
}

async function observeDiagnostics(phase: keyof typeof diagnostics, started: number) {
  const cases: Record<string, Verdict | 'NOT_RUN'> = {};
  const counts: Record<string, { kdfs: number; freshOpens: number; existingOpens: number }> = {};
  const scenarios: Record<string, Diagnostic> = diagnostics[phase];
  for (const id of Object.keys(scenarios)) cases[id] = 'NOT_RUN';
  for (const [id, execute] of Object.entries(scenarios)) {
    let failed = false;
    let passed = false;
    try {
      const observed = await execute(
        ({ label, status, durationMs, kdfCount, storeOpenings, readyToStop, error }) => {
          console.log(
            marker + 'DETAIL ' + JSON.stringify({ id, label, status, durationMs, kdfCount }),
          );
          if (error instanceof Error) console.log(marker + 'DETAIL ' + error.stack);
          if (storeOpenings && kdfCount !== undefined) {
            counts[id] = {
              kdfs: kdfCount,
              freshOpens: storeOpenings.fresh,
              existingOpens: storeOpenings.existing,
            };
          }
          failed ||= status === 'fail';
          passed ||= status === 'pass';
          if (readyToStop && id === 'checkpoint' && !failed) {
            // The pilot terminates the process after the persisted witness is logged.
            emitResult(phase, started, 'PASS', { cases: { checkpoint: 'PASS' }, counts });
          }
        },
      );
      if (failed) cases[id] = 'FAIL';
      else if (observed === 'INCONCLUSIVE') cases[id] = observed;
      else cases[id] = passed ? 'PASS' : 'FAIL';
    } catch (error) {
      console.log(marker + 'DETAIL ' + (error instanceof Error ? error.stack : 'unknown failure'));
      cases[id] = 'FAIL';
    }
    if (cases[id] === 'FAIL') break;
  }
  const values = Object.values(cases);
  const verdict = values.includes('FAIL')
    ? 'FAIL'
    : values.includes('INCONCLUSIVE')
      ? 'INCONCLUSIVE'
      : 'PASS';
  emitResult(phase, started, verdict, { cases, counts });
}

function requireCheck(value: unknown, code: string): asserts value {
  if (!value) throw new Error(code);
}

async function observeStore(phase: 'vault' | 'reopen', native: Native) {
  const store = await (phase === 'vault' ? openFreshStore(context) : openExistingStore(context));
  try {
    const metadata = createBootstrapOperationMetadataStore(
      (work) => work(store),
      () => {},
    );
    if (phase === 'vault') {
      requireCheck((await metadata.read()) === null, 'journal-already-present');
      const saved = await metadata.compareAndSet(null, journal, candidateDigest);
      requireCheck(saved.acquired === true, 'journal-cas');
    }
    const raw = await metadata.read();
    requireCheck(
      raw === journal && parseBootstrapOperationRecord(raw, context),
      'journal-readback',
    );
    const group = native.qualificationStoreAccessGroup(localExpoStorePaths(context).slot);
    requireCheck(group, 'keychain-access-group');
    return group;
  } finally {
    await store.close();
  }
}

async function observeBackground() {
  await new Promise<void>((resolve) => {
    let active = false;
    let background = false;
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active' && !active) {
        active = true;
        console.log(marker + 'LIFECYCLE ready');
      } else if (active && state === 'background' && !background) {
        background = true;
        console.log(marker + 'LIFECYCLE background');
      } else if (background && state === 'active') {
        subscription.remove();
        resolve();
      }
    });
    if (AppState.currentState === 'active') {
      active = true;
      console.log(marker + 'LIFECYCLE ready');
    }
  });
}

async function observePasswordRange(native: Native) {
  const real = createNativePasswordRangeTransport(() => native);
  const check = createPasswordCheck(real);
  const password = 'Password123!';
  const observed = await check.check(password);
  const provider: Verdict =
    observed === 'compromised' ? 'PASS' : observed === 'unavailable' ? 'INCONCLUSIVE' : 'FAIL';
  const decisions =
    !check.approved(password) &&
    !check.confirm(password + '!') &&
    check.confirm(password) &&
    check.approved(password) &&
    !check.approved(password + '!');
  check.cancel();
  const explicitDecisions = decisions && !check.approved(password) && !check.confirm(password);

  const cases: [passed: boolean, startedAtMs: number, terminalAtMs: number][] = [];
  for (const [name, prefix, expected] of passwordRangeProbes) {
    let nativeEnvelope = 'pending';
    let witness:
      | {
          reason: string;
          status: number | null;
          bytes: number | null;
          headersAccepted: boolean;
        }
      | undefined;
    const fixture = createNativePasswordRangeTransport(() => ({
      reserve: native.reserve.bind(native),
      execute: native.execute.bind(native),
      cancel: native.cancel.bind(native),
      reservePasswordRange: () => native.reservePasswordRange?.() ?? null,
      async executePasswordRange(id, prefix) {
        let raw: unknown;
        try {
          raw = await native.executeFixturePasswordRange(id, prefix);
        } catch (error) {
          nativeEnvelope = 'rejected';
          throw error;
        }
        nativeEnvelope = 'invalid';
        if (raw && typeof raw === 'object' && 'ok' in raw) {
          if (raw.ok === true) nativeEnvelope = 'success';
          if (raw.ok === false && !('bytes' in raw) && 'passwordRangeWitness' in raw) {
            nativeEnvelope = 'refusal';
            witness = raw.passwordRangeWitness as typeof witness;
          }
        }
        return raw;
      },
    }));
    const observed: Awaited<ReturnType<typeof fixture>>[] = [];
    let attempts = 0;
    let terminalAtMs: number | undefined;
    const fixtureCheck = createPasswordCheck(async (actualPrefix, signal) => {
      requireCheck(actualPrefix === prefix, 'fixture-prefix');
      attempts += 1;
      const result = await fixture(actualPrefix, signal);
      terminalAtMs ??= Date.now();
      observed.push(result);
      return result;
    });
    const input = passwordRangeInput(name);
    const started = performance.now();
    const timer =
      name === 'cancel'
        ? setTimeout(() => {
            terminalAtMs ??= Date.now();
            fixtureCheck.cancel();
          }, 500)
        : undefined;
    try {
      const startedAtMs = Date.now();
      const decision = await fixtureCheck.check(input);
      const duration = performance.now() - started;
      const [result] = observed;
      const lifecycle =
        name === 'cancel'
          ? decision === 'cancelled' &&
            !fixtureCheck.approved(input) &&
            !fixtureCheck.confirm(input)
          : decision === 'unavailable' &&
            !fixtureCheck.approved(input) &&
            fixtureCheck.confirm(input) &&
            fixtureCheck.approved(input);
      fixtureCheck.cancel();
      const nativeBoundary =
        witness?.status === 200 &&
        (name === 'oversize-length'
          ? witness.reason === 'framing' && !witness.headersAccepted && witness.bytes === 0
          : witness.reason === 'body' &&
            witness.headersAccepted &&
            witness.bytes === passwordRangeLimit + 1);
      let responseMatches: boolean;
      if (result?.ok && name === 'cut-chunked') {
        responseMatches = result.status === 200 && result.body.length === 1;
      } else if (result?.ok) {
        responseMatches =
          expected === 'ok' &&
          result.status === 200 &&
          result.body.length === (name === 'warm' ? 1 : passwordRangeLimit) &&
          result.body.every((byte) => byte === 65);
      } else if (expected === 'size') {
        responseMatches = result?.kind === 'size' && nativeBoundary;
      } else if (expected === 'failure') {
        responseMatches =
          nativeEnvelope === 'refusal' &&
          (result?.kind === 'network' || result?.kind === 'response');
      } else {
        responseMatches =
          !!result &&
          (result.kind === expected || (name === 'deadline' && result.kind === 'network'));
      }
      const passed =
        lifecycle &&
        !fixtureCheck.approved(input) &&
        attempts === 1 &&
        observed.length === 1 &&
        terminalAtMs !== undefined &&
        responseMatches &&
        (name !== 'deadline' || (duration >= 1800 && duration < 3500)) &&
        (name !== 'cancel' || (duration >= 500 && duration < 1800));
      cases.push([passed, startedAtMs, terminalAtMs ?? 0]);
      if (!passed || expected === 'size' || name === 'cut-chunked') {
        console.log(
          marker +
            'DETAIL ' +
            JSON.stringify({
              name,
              decision,
              durationMs: Math.round(duration),
              attempts,
              resultCount: observed.length,
              response: result?.ok
                ? { status: result.status, bytes: result.body.length }
                : result?.kind,
              nativeEnvelope,
              witness,
            }),
        );
      }
    } finally {
      clearTimeout(timer);
    }
  }
  return { provider, explicitDecisions, fixtureCases: cases };
}

async function run() {
  const phase: unknown = Settings.get('BunnyCryptoPhase');
  if (
    Platform.OS !== 'ios' ||
    __DEV__ ||
    process.env.EXPO_PUBLIC_BUNNY_CRYPTO_QUALIFICATION !== 'synthetic' ||
    !Reflect.get(globalThis, 'HermesInternal') ||
    (phase !== 'vault' &&
      phase !== 'reopen' &&
      phase !== 'background' &&
      phase !== 'hibp' &&
      !isDiagnosticPhase(phase))
  ) {
    console.log(marker + 'UNAVAILABLE');
    return;
  }
  const started = performance.now();
  if (isDiagnosticPhase(phase)) {
    await observeDiagnostics(phase, started);
    return;
  }
  let verdict: Verdict = 'FAIL';
  let evidence: object | undefined;
  try {
    const native = requireNativeModule<Native>('ApplicationHttps');
    if (phase === 'hibp') {
      const observed = await observePasswordRange(native);
      const { explicitDecisions, fixtureCases, provider } = observed;
      verdict = explicitDecisions && fixtureCases.every(([passed]) => passed) ? provider : 'FAIL';
      evidence = observed;
    } else {
      if (phase === 'background') await observeBackground();
      evidence = {
        keychainGroup: await observeStore(phase === 'vault' ? 'vault' : 'reopen', native),
      };
      verdict = 'PASS';
    }
  } catch (error) {
    console.log(marker + 'DETAIL ' + (error instanceof Error ? error.stack : 'unknown failure'));
  }
  emitResult(phase, started, verdict, evidence);
}

registerRootComponent(() => <Text>Qualification crypto iOS</Text>);
void run();
