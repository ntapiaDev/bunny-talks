import { requireNativeModule } from 'expo';
import { Platform } from 'react-native';

export function excludeInstallationPathFromBackup(uri: string, createDirectory = false): void {
  if (Platform.OS === 'ios') {
    requireNativeModule<{ exclude: (uri: string, createDirectory: boolean) => void }>(
      'InstallationBackup',
    ).exclude(uri, createDirectory);
  }
}
