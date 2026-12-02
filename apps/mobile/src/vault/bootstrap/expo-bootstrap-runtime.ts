import type { BootstrapStoreContext } from './bootstrap-store-context.js';
import { openExistingStore, openFreshStore } from './expo-local-store.js';
import type { OpenLocalBootstrap } from './local-bootstrap-capabilities.js';
import {
  createExistingBootstrapMetadataCapability,
  initializeLocalCrypto,
  inspectExistingLocalInitialization,
} from './local-crypto-initialization.js';

export { isOwnedBootstrapCapability } from './local-crypto-initialization.js';

export function inspectExistingBootstrap(context: BootstrapStoreContext) {
  return inspectExistingLocalInitialization(context, { openExistingStore });
}

export function openExistingBootstrapMetadata(context: BootstrapStoreContext) {
  return createExistingBootstrapMetadataCapability(context, { openExistingStore });
}

export async function createLocalBootstrapInitializer(): Promise<OpenLocalBootstrap> {
  const [random, { createArgon2Coordinator }, { createVaultNativeProvider }] = await Promise.all([
    import('../../shared/crypto/random-provider.js'),
    import('../../shared/crypto/argon2-coordinator.js'),
    import('../vault-native-provider.js'),
  ]);
  const dependencies = {
    openFreshStore,
    openExistingStore,
    random: random.expoCryptographicRandomSource,
    argon2: createVaultNativeProvider(createArgon2Coordinator()),
  };
  return (context, request) => initializeLocalCrypto(context, request, dependencies);
}
