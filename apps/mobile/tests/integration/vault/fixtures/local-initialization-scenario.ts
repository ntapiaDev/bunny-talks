import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { generateRecoveryKey } from '@bunny-talks/crypto-backup';
import { readLocalIdentity } from '@bunny-talks/crypto-engine/open-e2ee';
import { initializationMetadataKey } from '../../../../src/vault/bootstrap/bootstrap-metadata-keys';
import { nodeInitializationFixture } from './node-local-initialization';

export async function createNodeInitializationScenario() {
  const directory = await mkdtemp(join(tmpdir(), 'bunny-local-initialization-'));
  const fixture = nodeInitializationFixture(directory);
  const close: (() => Promise<void>)[] = [];
  let recoveryKey: Uint8Array;
  try {
    recoveryKey = await generateRecoveryKey(fixture.random);
  } catch (error) {
    await rm(directory, { recursive: true, force: true });
    throw error;
  }

  return {
    directory,
    fixture,
    recoveryKey,
    close,
    async inspect() {
      const store = await fixture.openExistingStore();
      try {
        return {
          raw: await store.getMetadata(initializationMetadataKey),
          local: await readLocalIdentity(store),
        };
      } finally {
        await store.close();
      }
    },
    async dispose() {
      try {
        // Cases with injected close failures still release the other tracked resources.
        await Promise.allSettled(close.splice(0).map((cleanup) => cleanup()));
      } finally {
        recoveryKey.fill(0);
        await rm(directory, { recursive: true, force: true });
      }
    },
  };
}

export function readInitializationFields(raw: string | null) {
  return JSON.parse(raw ?? '{}') as {
    publication?: string;
    status?: string;
    registrationId?: number;
    device?: string;
  };
}
