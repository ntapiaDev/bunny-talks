import type { BootstrapStoreContext } from './bootstrap-store-context';
import { openExistingStore, openFreshStore } from './expo-local-store';
import type { OpenLocalBootstrap } from './local-bootstrap-capabilities';
import {
  createExistingBootstrapMetadataCapability,
  initializeLocalCrypto,
  inspectExistingLocalInitialization,
} from './local-crypto-initialization';

export { isOwnedBootstrapCapability } from './local-crypto-initialization';

export function inspectExistingBootstrap(
  context: BootstrapStoreContext,
  requireIdentity?: boolean,
) {
  return inspectExistingLocalInitialization(context, { openExistingStore }, requireIdentity);
}

export function openExistingBootstrapMetadata(context: BootstrapStoreContext) {
  return createExistingBootstrapMetadataCapability(context, { openExistingStore });
}

export async function createLocalBootstrapInitializer(): Promise<OpenLocalBootstrap> {
  const [random, { createVaultNativeProvider }] = await Promise.all([
    import('../../shared/crypto/random-provider'),
    import('../../shared/crypto/vault-native-provider'),
  ]);
  const dependencies = {
    openFreshStore,
    openExistingStore,
    random: random.expoCryptographicRandomSource,
    argon2: createVaultNativeProvider(),
  };
  return (context, request) => initializeLocalCrypto(context, request, dependencies);
}
