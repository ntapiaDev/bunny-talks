import { once } from 'node:events';
import process from 'node:process';

import { generateRecoveryKey } from '@bunny-talks/crypto-backup';

import { initializeLocalCrypto } from '../../../../src/vault/bootstrap/local-crypto-initialization.ts';
import {
  context,
  credentialDescriptor,
  nodeInitializationFixture,
  password,
} from './node-local-initialization.ts';

const [root, phase] = process.argv.slice(2);
const dependencies = nodeInitializationFixture(root);
if (phase === 'busy') {
  try {
    const unexpected = await dependencies.openExistingStore();
    await unexpected.close();
    process.exit(2);
  } catch (error) {
    process.exit(error.name === 'SqliteStoreInUseError' ? 0 : 3);
  }
}
if (phase === 'competing-open') {
  const start = once(process, 'message');
  process.send('ready');
  const [candidate] = await start;
  let store;
  try {
    store = await dependencies.openExistingStore();
  } catch (error) {
    if (error.name !== 'SqliteStoreInUseError') throw error;
  }
  if (store) {
    try {
      const status = await store.initializeLocalIdentityIfAbsent(candidate);
      const release = once(process, 'message');
      process.send(status);
      await release;
    } finally {
      await store.close();
    }
  } else {
    process.send('busy');
  }
  process.disconnect();
  process.exitCode = 0;
} else {
  const open = dependencies.openFreshStore;
  dependencies.openFreshStore = async () => {
    const store = await open();
    const compare = store.compareAndSetMetadata.bind(store);
    store.compareAndSetMetadata = async (key, previous, next) => {
      const written = await compare(key, previous, next);
      if (written && phase === (previous === null ? 'reservation' : 'ready')) {
        process.kill(process.pid, 'SIGKILL');
      }
      return written;
    };
    const write = store.initializeLocalIdentityIfAbsent.bind(store);
    store.initializeLocalIdentityIfAbsent = async (...args) => {
      const written = await write(...args);
      if (written === 'created' && phase === 'identity') process.kill(process.pid, 'SIGKILL');
      return written;
    };
    if (phase === 'identity-uncommitted') {
      // Fault seam on the synthetic SQLite store, after the savepoint and before the root commit.
      const transaction = store.inTransaction.bind(store);
      store.inTransaction = (operation) =>
        transaction(async (...args) => {
          if ((await operation(...args)) === 'created') process.kill(process.pid, 'SIGKILL');
        });
    }
    return store;
  };
  const recoveryKey = await generateRecoveryKey(dependencies.random);
  try {
    const unexpected = await initializeLocalCrypto(
      context,
      { mode: 'create', credentialDescriptor, password, recoveryKey },
      dependencies,
    );
    await unexpected.close();
    process.exitCode = 2;
  } finally {
    recoveryKey.fill(0);
  }
}
