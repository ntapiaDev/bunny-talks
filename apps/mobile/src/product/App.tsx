import { Text } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';

/** Minimal product root; features are added when their requirements are defined. */
export default function App() {
  return (
    <SafeAreaProvider>
      <SafeAreaView>
        <Text>Bunny Talks</Text>
      </SafeAreaView>
    </SafeAreaProvider>
  );
}
