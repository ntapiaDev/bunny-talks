import '../../src/shared/crypto/random-provider';
import { registerRootComponent } from 'expo';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { DiagnosticsScreen } from './crypto/DiagnosticsScreen';
import { observeNativeLifecycle } from './crypto/native-argon2-diagnostics';

if (__DEV__ || process.env.EXPO_PUBLIC_BUNNY_CRYPTO_QUALIFICATION !== 'synthetic') {
  throw new Error('The synthetic Android entry requires its Release qualification profile');
}

function SyntheticApp() {
  return (
    <SafeAreaProvider>
      <SafeAreaView style={{ flex: 1 }}>
        <DiagnosticsScreen
          actions={[]}
          canStart={() => true}
          observeNativeLifecycle={observeNativeLifecycle}
        />
      </SafeAreaView>
    </SafeAreaProvider>
  );
}

registerRootComponent(SyntheticApp);
