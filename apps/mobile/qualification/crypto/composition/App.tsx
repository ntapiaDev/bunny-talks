import { Platform } from 'react-native';
import { createVaultNativeProvider } from '../../../src/shared/crypto/vault-native-provider';
import { createApiDiagnostic } from '../diagnostics/api-diagnostics';
import { runDiagnostics } from '../diagnostics/diagnostics';
import { DiagnosticsScreen } from '../diagnostics/DiagnosticsScreen';
import { createLocalApiHealthCheck } from '../diagnostics/local-api-health';
import { observeNativeAdmission } from '../diagnostics/native-argon2-diagnostics';
import { createNativeVaultDiagnostics } from '../diagnostics/native-vault-diagnostics';
import { runVaultDiagnostics } from '../diagnostics/vault-diagnostics';

const runApiDiagnostic = createApiDiagnostic(
  createLocalApiHealthCheck({
    development: __DEV__,
    platform: Platform.OS,
    fingerprint: Platform.OS === 'android' ? Platform.constants.Fingerprint : '',
    transport: fetch,
  }),
);

const createNativeDiagnostic = () => createNativeVaultDiagnostics(createVaultNativeProvider());

export default function App() {
  return (
    <DiagnosticsScreen
      createNativeVaultDiagnostics={createNativeDiagnostic}
      runApiDiagnostic={runApiDiagnostic}
      runDiagnostics={runDiagnostics}
      observeNativeAdmission={observeNativeAdmission}
      runVaultDiagnostics={runVaultDiagnostics}
    />
  );
}
