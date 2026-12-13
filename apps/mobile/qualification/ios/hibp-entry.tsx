import { registerRootComponent, requireNativeModule } from 'expo';
import { Platform, Settings, Text } from 'react-native';
import { createPasswordCheck } from '../../src/auth/password-check';
import type { ApplicationHttpsModule } from '../../src/shared/http/native-https-transport';
import { createNativePasswordRangeTransport } from '../../src/shared/http/native-https-transport';
import { passwordRangeInput, passwordRangeLimit, passwordRangeProbes } from './password-range';

const marker = '[BunnyCryptoSynthetic] ';
type Native = ApplicationHttpsModule & {
  executeFixturePasswordRange(id: string, prefix: string): Promise<unknown>;
};
type Verdict = 'PASS' | 'FAIL' | 'INCONCLUSIVE';

function requireCheck(value: unknown, code: string): asserts value {
  if (!value) throw new Error(code);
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
  if (
    Platform.OS !== 'ios' ||
    __DEV__ ||
    process.env.EXPO_PUBLIC_BUNNY_CRYPTO_QUALIFICATION !== 'synthetic' ||
    !Reflect.get(globalThis, 'HermesInternal') ||
    Settings.get('BunnyCryptoPhase') !== 'hibp'
  ) {
    console.log(marker + 'UNAVAILABLE');
    return;
  }
  const started = performance.now();
  let verdict: Verdict = 'FAIL';
  let evidence: Awaited<ReturnType<typeof observePasswordRange>> | undefined;
  try {
    evidence = await observePasswordRange(requireNativeModule<Native>('ApplicationHttps'));
    if (evidence.explicitDecisions && evidence.fixtureCases.every(([passed]) => passed)) {
      verdict = evidence.provider;
    }
  } catch (error) {
    console.log(marker + 'DETAIL ' + (error instanceof Error ? error.stack : 'unknown failure'));
  }
  console.log(
    marker +
      'DONE ' +
      JSON.stringify({
        phase: 'hibp',
        verdict,
        ...evidence,
        durationMs: Math.round(performance.now() - started),
      }),
  );
}

registerRootComponent(() => <Text>Qualification HIBP iOS</Text>);
void run();
