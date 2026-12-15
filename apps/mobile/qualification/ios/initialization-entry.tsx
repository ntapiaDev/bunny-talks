import '../../src/shared/crypto/random-provider';
import { registerRootComponent } from 'expo';
import { Settings } from 'react-native';

const phase: unknown = Settings.get('BunnyInitializationPhase');
registerRootComponent(() => null);

if (phase !== undefined) {
  void import('./initialization')
    .then(({ runInitialization }) => runInitialization(phase))
    .catch((error: unknown) => {
      console.log(
        '[BunnyInitialization] DETAIL ' +
          (error instanceof Error ? error.stack : 'initialization-import-failed'),
      );
      console.log('[BunnyInitialization] DONE ' + JSON.stringify({ phase, verdict: 'FAIL' }));
    });
}
