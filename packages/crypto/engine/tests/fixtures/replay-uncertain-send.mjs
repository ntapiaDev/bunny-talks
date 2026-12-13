import assert from 'node:assert/strict';
import { once } from 'node:events';
import process from 'node:process';
import { createSignalProtocolClient } from '@open-e2ee/signal-protocol-sdk/client';
import { nodeStore } from '@open-e2ee/signal-protocol-sdk/local/store/node';

const [{ directory, secrets, clientMessageId }] = await once(process, 'message');
const pending = new Map();
let next = 0;
const call = (method, ...args) => {
  const id = next++;
  const response = Promise.withResolvers();
  pending.set(id, response);
  process.send({ id, method, args });
  return response.promise;
};
process.on('message', ({ id, result, error }) => {
  const response = pending.get(id);
  pending.delete(id);
  if (error) response.reject(new Error(error));
  else response.resolve(result);
});

let store;
let client;
try {
  store = await nodeStore({
    directory,
    name: 'b.db',
    vault: {
      async getSecret(slot) {
        return secrets.get(slot)?.slice() ?? null;
      },
      async setSecret() {
        throw new Error('Replay must not provision the store');
      },
      async deleteSecret() {
        throw new Error('Replay must not reset the store');
      },
    },
  });
  const relay = {
    relayConnectionState: { state: 'connected', since: Date.now() },
    subscribeRelayConnectionState: () => () => {},
    subscribe: () => () => {},
    getDevices: (...args) => call('getDevices', ...args),
    getActiveDevices: (...args) => call('getActiveDevices', ...args),
    send: (...args) => call('send', ...args),
  };
  client = await createSignalProtocolClient({
    identity: { userId: 'bob', deviceId: 1 },
    adapters: { storage: store, relay },
  });
  const result = await client.send('alice', 'response lost', { clientMessageId });
  assert.equal(result.clientMessageId, clientMessageId);
  assert.equal(result.recipientDeviceCount, 2);
} finally {
  try {
    await client?.stop();
  } finally {
    try {
      await store?.close();
    } finally {
      for (const secret of secrets.values()) secret.fill(0);
      process.disconnect();
    }
  }
}
