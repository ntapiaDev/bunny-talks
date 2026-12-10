# Private report — `archiveSession` deletes the SQLCipher session needed for delayed messages

**Affected versions verified in the earlier SQLCipher harness.** `@open-e2ee/signal-protocol-sdk` 14.5.0 and 15.1.0, Node 24.22.2, `better-sqlite3-multiple-ciphers` 13.0.3. The harness archived the session on separate copies and reopened each copy in a new Node process. It verified the record loss and failed delayed decryption in both versions.

**Expected.** Archiving a session without supplying a replacement should move the active state to the archive and preserve previously archived states. A delayed message encrypted under that session should still decrypt.

**Observed.** `archiveSession(address)` resolves successfully, but `getSessionRecord(address)` returns `null`. The record stays absent after closing and reopening the database, and the delayed message fails with `SESSION_NOT_FOUND`. The same message decrypts if the archive call is omitted. The SQLite implementation calls `deleteSession` when the replacement is absent.

**Automatic path confirmed in 15.1.0.** With an established session and an incoming message in flight, the relay adapter returns `STALE_DEVICE` for an outbound send to that peer and returns no bundle on refresh. The SDK archives the existing session in that branch. The record disappears and the in-flight message fails to decrypt. The reproduction requires no access to a hosted relay.

**Impact.** Loss of local ratchet state can make already encrypted, delayed messages unavailable. The verified behavior concerns availability. The explicit deletion and revocation semantics should remain distinct from archiving.

## Standalone direct reproduction

The standalone script below was executed with 14.5.0 and reopens the store in the same Node process. The separate-process evidence for both versions comes from the earlier harness.

In a disposable directory, install `npm install --save-exact @open-e2ee/signal-protocol-sdk@14.5.0 better-sqlite3-multiple-ciphers@13.0.3`. Save as `reproduce.mjs` and run `node reproduce.mjs`, then `node reproduce.mjs control` for a fresh run without archiving.

```js
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createSignalProtocolClient } from '@open-e2ee/signal-protocol-sdk/client';
import {
  generateEcSignedPreKey,
  generateIdentityKeyPair,
  generateKyberLastResortPreKey,
} from '@open-e2ee/signal-protocol-sdk/keys';
import { nodeStore } from '@open-e2ee/signal-protocol-sdk/local/store/node';

const directory = await mkdtemp(join(tmpdir(), 'session-archive-repro-'));
const secrets = new Map();
const vault = {
  async getSecret(slot) {
    return secrets.get(slot)?.slice() ?? null;
  },
  async setSecret(slot, key) {
    assert(!secrets.has(slot), 'unexpected key replacement');
    secrets.set(slot, key.slice());
  },
  async deleteSecret() {
    throw new Error('unexpected key deletion');
  },
};
const open = (name) => nodeStore({ directory, name: `${name}.db`, vault });
const start = (userId, storage) =>
  createSignalProtocolClient({
    identity: { userId, enablePniKeys: false },
    adapters: { storage },
  });
const publicPreKey = ({ keyId, publicKey, signature }) => ({ keyId, publicKey, signature });
let aliceStore, bobStore, alice, bob;
try {
  aliceStore = await open('alice');
  bobStore = await open('bob');
  await aliceStore.storeIdentityKey({ ...(await generateIdentityKeyPair()), registrationId: 41 });
  const identity = { ...(await generateIdentityKeyPair()), registrationId: 42 };
  await bobStore.storeIdentityKey(identity);
  const signed = await generateEcSignedPreKey(identity);
  const kem = await generateKyberLastResortPreKey(identity);
  await bobStore.storeEcSignedPreKey(signed);
  await bobStore.storeKyberPreKey(kem);
  alice = await start('alice', aliceStore);
  bob = await start('bob', bobStore);
  const aliceAddress = alice.address();
  const bobAddress = bob.address();
  await alice.establishSession(bobAddress, {
    registrationId: 42,
    deviceId: bobAddress.deviceId,
    identity: {
      version: 1,
      x25519PublicKey: identity.dhKey.publicKey,
      ed25519PublicKey: identity.signingKey.publicKey,
    },
    ecSignedPreKey: publicPreKey(signed),
    kemLastResortPreKey: publicPreKey(kem),
  });
  assert.equal(
    await bob.decryptMessage(aliceAddress, await alice.encryptMessage(bobAddress, 'first')),
    'first',
  );
  assert.equal(
    await alice.decryptMessage(bobAddress, await bob.encryptMessage(aliceAddress, 'reply')),
    'reply',
  );
  const pending = await alice.encryptMessage(bobAddress, 'delayed');
  assert(await bobStore.getSessionRecord(aliceAddress));
  const control = process.argv[2] === 'control';
  if (!control) await bob.archiveSession(aliceAddress);
  await bob.stop();
  bob = undefined;
  await bobStore.close();
  bobStore = undefined;
  bobStore = await open('bob');
  console.log(
    'Session record present after reopen:',
    Boolean(await bobStore.getSessionRecord(aliceAddress)),
  );
  bob = await start('bob', bobStore);
  assert.equal(await bob.decryptMessage(aliceAddress, pending), 'delayed');
  console.log('Delayed message decrypted');
} finally {
  await bob?.stop();
  await alice?.stop();
  await bobStore?.close();
  await aliceStore?.close();
  for (const secret of secrets.values()) secret.fill(0);
  await rm(directory, { recursive: true, force: true });
}
```
