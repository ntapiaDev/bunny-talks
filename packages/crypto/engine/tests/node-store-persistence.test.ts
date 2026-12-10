import { timingSafeEqual } from 'node:crypto';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  generateEcOneTimePreKeys,
  generateIdentityKeyPair,
} from '@open-e2ee/signal-protocol-sdk/keys';
import { nodeStore } from '@open-e2ee/signal-protocol-sdk/local/store/node';
import type { SignalProtocolLocalSecretVault } from '@open-e2ee/signal-protocol-sdk/local/vault';
import { expect, it } from 'vitest';
import { prepareImportedIdentity } from '../src/open-e2ee.js';
import { createMemorySecretVault } from './fixtures/memory-secret-vault.js';

it('persists an identity in an independent encrypted Node store after reopening', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'bunny-crypto002-'));
  const { vault, secrets, wipe } = createMemorySecretVault();
  let source: Awaited<ReturnType<typeof nodeStore>> | undefined;
  let destination: Awaited<ReturnType<typeof nodeStore>> | undefined;
  let initialized: Awaited<ReturnType<typeof nodeStore>> | undefined;
  const cleanup = async () => {
    const results = await Promise.allSettled([
      initialized?.close(),
      destination?.close(),
      source?.close(),
    ]);
    wipe();
    const removal = await Promise.allSettled([rm(directory, { recursive: true, force: true })]);
    if ([...results, ...removal].some((result) => result.status === 'rejected')) {
      throw new Error('Failed to clean up test stores');
    }
  };
  try {
    source = await nodeStore({ directory, name: 'source.db', vault });
    expect(secrets.size).toBe(1);
    const sourceDatabaseKey = Array.from(secrets.values())[0];
    expect(sourceDatabaseKey).toBeDefined();
    destination = await nodeStore({ directory, name: 'destination.db', vault });
    expect(secrets.size).toBe(2);
    const destinationDatabaseKey = Array.from(secrets.values())[1];
    expect(destinationDatabaseKey).toBeDefined();
    expect(timingSafeEqual(sourceDatabaseKey!, destinationDatabaseKey!)).toBe(false);
    const identity = await generateIdentityKeyPair();
    await source.storeIdentityKey(identity, 'aci');
    const stored = await source.getIdentityKey('aci');
    expect(stored).not.toBeNull();
    const registrationId = identity.registrationId === 1 ? 2 : 1;
    expect(await destination.getIdentityKey('aci')).toBeNull();
    const prekeys = await generateEcOneTimePreKeys(1);
    await destination.storeEcOneTimePreKeys(prekeys, 'aci');
    const candidate = prepareImportedIdentity(stored, registrationId);
    await expect(
      destination.initializeLocalIdentityIfAbsent({ ...candidate, registrationId: 0 }),
    ).rejects.toThrow('Invalid local registration ID');
    const invalid = {
      ...candidate,
      dhKey: { ...candidate.dhKey, privateKey: 'invalid' as typeof candidate.dhKey.privateKey },
    };
    await expect(destination.initializeLocalIdentityIfAbsent(invalid)).rejects.toThrow('encoding');
    expect(await destination.inspectLocalIdentity()).toEqual({ status: 'absent' });
    initialized = await nodeStore({ directory, name: 'initialized.db', vault });
    await initialized.setLocalRegistrationId(42, 'aci');
    expect(await initialized.inspectLocalIdentity()).toEqual({ status: 'partial' });
    expect(await initialized.initializeLocalIdentityIfAbsent(candidate)).toBe('partial');
    expect(await initialized.getLocalRegistrationId('aci')).toBe(42);
    expect(await initialized.getIdentityKey('aci')).toBeNull();

    const other = prepareImportedIdentity(await generateIdentityKeyPair(), 43);
    const first = destination.initializeLocalIdentityIfAbsent(candidate);
    const second = destination.initializeLocalIdentityIfAbsent(other);
    candidate.dhKey.privateKey = other.dhKey.privateKey;
    expect(await Promise.all([first, second])).toEqual(['created', 'complete']);
    expect(await destination.initializeLocalIdentityIfAbsent(other)).toBe('complete');
    expect(await destination.inspectLocalIdentity('pni')).toEqual({ status: 'absent' });
    await initialized.storeIdentityKey(other);
    await initialized.setMetadata('registrationId:aci', '42x');
    await expect(initialized.inspectLocalIdentity()).rejects.toThrow(
      'Invalid stored local identity',
    );
    await expect(initialized.initializeLocalIdentityIfAbsent(other)).rejects.toThrow(
      'Invalid stored local identity',
    );
    expect(await initialized.getMetadata('registrationId:aci')).toBe('42x');
    await destination.close();
    await expect(destination.inspectLocalIdentity()).rejects.toThrow();
    destination = undefined;
    const bytes = await readFile(join(directory, 'destination.db'));
    expect(bytes.subarray(0, 16).toString('ascii')).not.toBe('SQLite format 3\u0000');
    const wrongVault: SignalProtocolLocalSecretVault = {
      ...vault,
      async getSecret() {
        return sourceDatabaseKey!.slice();
      },
    };
    await expect(
      nodeStore({ directory, name: 'destination.db', vault: wrongVault }),
    ).rejects.toThrow();
    destination = await nodeStore({ directory, name: 'destination.db', vault });
    const restored = await destination.getIdentityKey('aci');
    expect(restored?.dhKey.publicKey === identity.dhKey.publicKey).toBe(true);
    expect(restored?.dhKey.privateKey === identity.dhKey.privateKey).toBe(true);
    expect(restored?.signingKey.publicKey === identity.signingKey.publicKey).toBe(true);
    expect(restored?.signingKey.privateKey === identity.signingKey.privateKey).toBe(true);
    expect(restored?.registrationId).toBe(registrationId);
    expect(await destination.getLocalRegistrationId('aci')).toBe(registrationId);
    expect(await destination.getSessionCount()).toBe(0);
    const restoredPrekeys = await destination.getEcOneTimePreKeys('aci');
    expect(restoredPrekeys).toHaveLength(1);
    expect(restoredPrekeys[0]?.publicKey === prekeys[0]?.publicKey).toBe(true);
    expect(await destination.getEcSignedPreKey(undefined, 'aci')).toBeNull();
    expect(await destination.getKyberPreKey('aci')).toBeNull();
  } finally {
    await cleanup();
  }
});
