import { reloadAppAsync, requireNativeModule } from 'expo';
import { useRef, useState, useSyncExternalStore } from 'react';
import { Button, Platform } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { createNativeHttpsTransport } from '../../../src/shared/http/native-https-transport';
import { initialDeviceQualificationHost } from '../../initialization/initial-device-qualification-host';
import { DiagnosticsScreen } from '../crypto/DiagnosticsScreen';
import {
  observeAbandonment,
  observeNativeAdmission,
  observeNativeLifecycle,
} from '../crypto/native-argon2-diagnostics';
import InitialDeviceQualificationApp from './InitialDeviceQualificationApp';
import { createInitializationHttpsDiagnostic } from './initialization-https-diagnostics';

const runInitializationHttpsDiagnostic = createInitializationHttpsDiagnostic({
  qualificationEnabled: process.env.EXPO_PUBLIC_BUNNY_CRYPTO_QUALIFICATION === 'initialization',
  development: __DEV__,
  platform: Platform.OS,
  origin: process.env.EXPO_PUBLIC_BUNNY_INITIALIZATION_HTTPS_ORIGIN,
  transport: createNativeHttpsTransport(() => requireNativeModule('ApplicationHttps')),
});
const readHostActivity = () => initialDeviceQualificationHost.operationInProgress;
const actions = [
  { label: 'Sonder l’admission Argon2id native', run: observeNativeAdmission },
  { label: 'Vérifier l’abandon et la réadmission Argon2id', run: observeAbandonment },
];

export default function InitializationApp() {
  const [showBootstrap, setShowBootstrap] = useState(true);
  const bootstrapPanelRef = useRef(true);
  const hostBusy = useSyncExternalStore(
    initialDeviceQualificationHost.subscribeToActivity,
    readHostActivity,
  );
  const [diagnosticsBusy, setDiagnosticsBusy] = useState(false);
  const diagnosticsBusyRef = useRef(false);
  const onDiagnosticsActivityChange = (active: boolean) => {
    diagnosticsBusyRef.current = active;
    setDiagnosticsBusy(active);
  };
  const switchPanel = () => {
    if (readHostActivity() || diagnosticsBusyRef.current) return;
    bootstrapPanelRef.current = !bootstrapPanelRef.current;
    setShowBootstrap(bootstrapPanelRef.current);
  };
  return (
    <SafeAreaProvider>
      <SafeAreaView style={{ flex: 1 }}>
        <Button
          disabled={hostBusy || diagnosticsBusy}
          title={showBootstrap ? 'Observer Argon2id' : 'Revenir à l’initialisation'}
          onPress={switchPanel}
        />
        {showBootstrap ? (
          <InitialDeviceQualificationApp
            isActivePanel={() => bootstrapPanelRef.current}
            runHttpsDiagnostic={runInitializationHttpsDiagnostic}
          />
        ) : (
          <DiagnosticsScreen
            actions={actions}
            observeNativeLifecycle={observeNativeLifecycle}
            reloadNativeLifecycle={reloadAppAsync}
            canStart={() =>
              !bootstrapPanelRef.current && !initialDeviceQualificationHost.operationInProgress
            }
            onActivityChange={onDiagnosticsActivityChange}
          />
        )}
      </SafeAreaView>
    </SafeAreaProvider>
  );
}
