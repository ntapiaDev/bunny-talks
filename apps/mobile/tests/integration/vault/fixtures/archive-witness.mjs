import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { randomBytes, randomFillSync, subtle } from 'node:crypto';
import {
  createAccountVault,
  decodeRecoveryPayloadV1,
  openAccountVaultWithPassword,
  openAccountVaultWithRecoveryKey,
  serializeRecoveryPayloadV1,
} from '@bunny-talks/crypto-backup';

// Test-only hierarchy. Web Crypto owns wrapping and authenticated encryption.
export async function verifyArchiveWitness(identity, vector, descriptor, recoveryKey) {
  const roots = [1, 2].map((version) => ({ version, key: randomBytes(32) }));
  const payload = serializeRecoveryPayloadV1({ identity, archiveKeys: roots });
  assert(payload.ok);
  const publication = await createAccountVault(
    vector.context,
    vector.password,
    JSON.stringify(descriptor),
    recoveryKey,
    payload.bytes,
    {
      async fill(bytes) {
        randomFillSync(bytes);
      },
    },
  );
  payload.bytes.fill(0);
  const wrappingKey = (raw) =>
    subtle.importKey('raw', raw, 'AES-KW', false, ['wrapKey', 'unwrapKey']);
  const contextKey = await subtle.generateKey({ name: 'AES-KW', length: 256 }, true, [
    'wrapKey',
    'unwrapKey',
  ]);
  const objectKey = await subtle.generateKey({ name: 'AES-GCM', length: 256 }, true, [
    'encrypt',
    'decrypt',
  ]);
  // One old object stays readable after a second independent epoch appears.
  const contextEnvelope = await subtle.wrapKey(
    'raw',
    contextKey,
    await wrappingKey(roots[0].key),
    'AES-KW',
  );
  const objectEnvelope = await subtle.wrapKey('raw', objectKey, contextKey, 'AES-KW');
  const aad = Buffer.from(
    JSON.stringify([vector.context.account, 'letters', 'fixture-letter', 1, 1]),
  );
  const params = { name: 'AES-GCM', iv: randomBytes(12), additionalData: aad };
  const expected = Buffer.from('retained letter');
  const ciphertext = await subtle.encrypt(params, objectKey, expected);
  for (const open of [
    () => openAccountVaultWithPassword(publication, vector.password, vector.context),
    () => openAccountVaultWithRecoveryKey(publication, recoveryKey, vector.context),
  ]) {
    const opened = await open();
    assert(opened.ok);
    const decoded = decodeRecoveryPayloadV1(opened.plaintext);
    opened.plaintext.fill(0);
    assert(decoded.ok);
    const keys = decoded.payload.archiveKeys;
    try {
      assert.deepEqual(
        keys.map(({ version }) => version),
        [1, 2],
      );
      for (const [i, entry] of keys.entries())
        assert.deepEqual(Buffer.from(entry.key), roots[i].key);
      const unwrapContext = async (entry) =>
        subtle.unwrapKey(
          'raw',
          contextEnvelope,
          await wrappingKey(entry.key),
          'AES-KW',
          'AES-KW',
          false,
          ['unwrapKey'],
        );
      await assert.rejects(unwrapContext(keys[1]), { name: 'OperationError' });
      const restored = await subtle.unwrapKey(
        'raw',
        objectEnvelope,
        await unwrapContext(keys[0]),
        'AES-KW',
        'AES-GCM',
        false,
        ['decrypt'],
      );
      assert.deepEqual(Buffer.from(await subtle.decrypt(params, restored, ciphertext)), expected);
      await assert.rejects(
        subtle.decrypt(
          { ...params, additionalData: Buffer.from('other context') },
          restored,
          ciphertext,
        ),
        { name: 'OperationError' },
      );
    } finally {
      for (const entry of keys) entry.key.fill(0);
      for (const key of Object.values(decoded.payload.identity)) key.fill(0);
    }
  }
  for (const entry of roots) entry.key.fill(0);
}
