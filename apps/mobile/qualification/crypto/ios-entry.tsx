import '../../src/shared/crypto/random-provider';
import { registerRootComponent } from 'expo';
import { Platform, Settings, Text } from 'react-native';
import { createVaultNativeProvider } from '../../src/shared/crypto/vault-native-provider';
import type { DiagnosticEntry } from './diagnostics/diagnostic-entry';
import {
  observeNativeAdmission,
  observeNativeLifecycle,
} from './diagnostics/native-argon2-diagnostics';
import { createNativeVaultDiagnostics } from './diagnostics/native-vault-diagnostics';

const marker = '[BunnyCryptoSynthetic] ';
type Verdict = 'PASS' | 'FAIL' | 'INCONCLUSIVE';

async function run() {
  if (
    Platform.OS !== 'ios' ||
    __DEV__ ||
    process.env.EXPO_PUBLIC_BUNNY_CRYPTO_QUALIFICATION !== 'synthetic' ||
    !Reflect.get(globalThis, 'HermesInternal')
  ) {
    console.log(marker + 'UNAVAILABLE');
    return;
  }
  const phase: unknown = Settings.get('BunnyCryptoPhase');
  if (phase !== 'vault' && phase !== 'reopen' && phase !== 'admission' && phase !== 'abandon') {
    console.log(marker + 'UNAVAILABLE');
    return;
  }

  const kdfs: number[] = [];
  const started = performance.now();
  let last: DiagnosticEntry['status'] | undefined;
  const failures: string[] = [];
  const report = (entry: DiagnosticEntry) => {
    last = entry.status;
    if (entry.status === 'fail') failures.push(entry.label);
    if (entry.kdfCount !== undefined) kdfs.push(entry.kdfCount);
  };
  let verdict: Verdict = 'FAIL';
  try {
    if (phase === 'vault' || phase === 'reopen') {
      const controller = createNativeVaultDiagnostics(createVaultNativeProvider());
      if (phase === 'vault') {
        if (await controller.run(report)) verdict = 'PASS';
      } else {
        await controller.reopen(report);
        if (last === 'pass') verdict = 'PASS';
      }
    } else if (phase === 'admission') {
      await observeNativeAdmission(report);
      if (last === 'pass') verdict = 'PASS';
      if (last === 'info') verdict = 'INCONCLUSIVE';
    } else {
      const attempt = new AbortController();
      // Schedule the observer once and let the native worker run freely.
      const timer = setTimeout(() => attempt.abort(), 25);
      try {
        await observeNativeLifecycle(report, attempt.signal, (outcome) => {
          if (!outcome.conforming || outcome.contender === 'failed') return;
          verdict = outcome.discarded && outcome.contender === 'busy' ? 'PASS' : 'INCONCLUSIVE';
        });
      } finally {
        clearTimeout(timer);
      }
    }
  } catch (error) {
    failures.push(error instanceof Error ? (error.stack ?? error.message) : String(error));
    verdict = 'FAIL';
  }
  const durationMs = Math.round(performance.now() - started);
  for (const failure of failures) console.log(marker + 'DETAIL ' + failure);
  console.log(marker + 'DONE ' + JSON.stringify({ phase, verdict, kdfs, durationMs }));
}

registerRootComponent(() => <Text>Qualification crypto iOS</Text>);
void run();
