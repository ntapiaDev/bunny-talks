import { useRef, useState } from 'react';
import { Button, View } from 'react-native';
import { DiagnosticsScreen } from '../diagnostics/DiagnosticsScreen';
import { initializationActions } from '../diagnostics/initialization-diagnostics';
import { initialDeviceQualificationHost } from './initial-device-qualification-host';
import InitialDeviceQualificationApp from './InitialDeviceQualificationApp';

export default function InitializationApp() {
  const [showBootstrap, setShowBootstrap] = useState(true);
  const [activityInProgress, setActivityInProgress] = useState(
    initialDeviceQualificationHost.operationInProgress,
  );
  const activityRef = useRef(activityInProgress);
  const onActivityChange = (active: boolean) => {
    activityRef.current = active;
    setActivityInProgress(active);
  };
  const switchPanel = () => {
    if (initialDeviceQualificationHost.operationInProgress || activityRef.current) return;
    setShowBootstrap((current) => !current);
  };
  return (
    <View style={{ flex: 1 }}>
      <Button
        disabled={activityInProgress || initialDeviceQualificationHost.operationInProgress}
        title={showBootstrap ? 'Ouvrir le banc crypto 3B' : 'Ouvrir le parcours hôte 3C1'}
        onPress={switchPanel}
      />
      {showBootstrap ? (
        <InitialDeviceQualificationApp onActivityChange={onActivityChange} />
      ) : (
        <DiagnosticsScreen
          initializationActions={initializationActions}
          onActivityChange={onActivityChange}
        />
      )}
    </View>
  );
}
