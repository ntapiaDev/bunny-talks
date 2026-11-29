import { requireNativeModule } from 'expo';
import { useRef, useState, useSyncExternalStore } from 'react';
import { Button, Platform, View } from 'react-native';
import { createNativeHttpsTransport } from '../../../src/infrastructure/http/native-https-transport';
import { DiagnosticsScreen } from '../diagnostics/DiagnosticsScreen';
import { initializationActions } from '../diagnostics/initialization-diagnostics';
import { createInitializationHttpsDiagnostic } from '../diagnostics/initialization-https-diagnostics';
import { initialDeviceQualificationHost } from './initial-device-qualification-host';
import InitialDeviceQualificationApp from './InitialDeviceQualificationApp';

const runInitializationHttpsDiagnostic = createInitializationHttpsDiagnostic({
  qualificationEnabled: process.env.EXPO_PUBLIC_BUNNY_CRYPTO_QUALIFICATION === 'initialization',
  development: __DEV__,
  platform: Platform.OS,
  origin: process.env.EXPO_PUBLIC_BUNNY_INITIALIZATION_HTTPS_ORIGIN,
  transport: createNativeHttpsTransport(() => requireNativeModule('ApplicationHttps')),
});
const readHostActivity = () => initialDeviceQualificationHost.operationInProgress;

export default function InitializationApp() {
  const [showBootstrap, setShowBootstrap] = useState(true);
  const bootstrapPanelRef = useRef(true);
  const hostBusy = useSyncExternalStore(
    initialDeviceQualificationHost.subscribeToActivity,
    readHostActivity,
  );
  const [legacyBusy, setLegacyBusy] = useState(false);
  const legacyBusyRef = useRef(false);
  const onLegacyActivityChange = (active: boolean) => {
    legacyBusyRef.current = active;
    setLegacyBusy(active);
  };
  const switchPanel = () => {
    if (readHostActivity() || legacyBusyRef.current) return;
    bootstrapPanelRef.current = !bootstrapPanelRef.current;
    setShowBootstrap(bootstrapPanelRef.current);
  };
  return (
    <View style={{ flex: 1 }}>
      <Button
        disabled={hostBusy || legacyBusy}
        title={showBootstrap ? 'Ouvrir le banc crypto 3B' : 'Ouvrir le parcours hôte 3C1'}
        onPress={switchPanel}
      />
      {showBootstrap ? (
        <InitialDeviceQualificationApp
          isActivePanel={() => bootstrapPanelRef.current}
          runHttpsDiagnostic={runInitializationHttpsDiagnostic}
        />
      ) : (
        <DiagnosticsScreen
          initializationActions={initializationActions}
          canStart={() =>
            !bootstrapPanelRef.current && !initialDeviceQualificationHost.operationInProgress
          }
          onActivityChange={onLegacyActivityChange}
        />
      )}
    </View>
  );
}
