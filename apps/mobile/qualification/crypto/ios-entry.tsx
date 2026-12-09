import '../../src/shared/crypto/random-provider';
import { registerRootComponent, requireNativeModule } from 'expo';
import { Platform, Settings, Text } from 'react-native';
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
import { passwordRangeLimit, passwordRangeProbes } from '../https/password-range';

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

  const fixture = createNativePasswordRangeTransport(() => ({
    reserve: native.reserve.bind(native),
    execute: native.execute.bind(native),
    cancel: native.cancel.bind(native),
    reservePasswordRange: () => native.reservePasswordRange?.() ?? null,
    executePasswordRange: native.executeFixturePasswordRange.bind(native),
  }));
  const cases: boolean[] = [];
  for (const [name, prefix, expected] of passwordRangeProbes) {
    const observed: Awaited<ReturnType<typeof fixture>>[] = [];
    const fixtureCheck = createPasswordCheck(async (actualPrefix, signal) => {
      requireCheck(actualPrefix === prefix, 'fixture-prefix');
      const result = await fixture(actualPrefix, signal);
      observed.push(result);
      return result;
    });
    const input = 'Bunny fixture J1! ' + name;
    const started = performance.now();
    const timer = name === 'cancel' ? setTimeout(fixtureCheck.cancel, 500) : undefined;
    try {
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
      cases.push(
        lifecycle &&
          !fixtureCheck.approved(input) &&
          observed.length === 1 &&
          !!result &&
          (result.ok
            ? expected === 'ok' &&
              result.status === 200 &&
              result.body.length === (name === 'exact' ? passwordRangeLimit : 1)
            : (result.kind === expected ||
                (name === 'deadline' && result.kind === 'network') ||
                (expected === 'failure' && ['network', 'response'].includes(result.kind))) &&
              (name !== 'deadline' || (duration >= 1800 && duration < 3500)) &&
              (name !== 'cancel' || (duration >= 500 && duration < 1800))),
      );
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
    (phase !== 'vault' && phase !== 'reopen' && phase !== 'hibp')
  ) {
    console.log(marker + 'UNAVAILABLE');
    return;
  }
  const started = performance.now();
  let verdict: Verdict = 'FAIL';
  let keychainGroup: string | undefined;
  let provider: Verdict | undefined;
  let explicitDecisions: boolean | undefined;
  let fixtureCases: boolean[] | undefined;
  try {
    const native = requireNativeModule<Native>('ApplicationHttps');
    if (phase === 'hibp') {
      const observed = await observePasswordRange(native);
      ({ provider, explicitDecisions, fixtureCases } = observed);
      verdict = explicitDecisions && fixtureCases.every(Boolean) ? provider : 'FAIL';
    } else {
      keychainGroup = await observeStore(phase, native);
      verdict = 'PASS';
    }
  } catch (error) {
    console.log(marker + 'DETAIL ' + (error instanceof Error ? error.stack : 'unknown failure'));
  }
  console.log(
    marker +
      'DONE ' +
      JSON.stringify({
        phase,
        verdict,
        keychainGroup,
        provider,
        explicitDecisions,
        fixtureCases,
        durationMs: Math.round(performance.now() - started),
      }),
  );
}

registerRootComponent(() => <Text>Qualification crypto iOS</Text>);
void run();
