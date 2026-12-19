import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { createHash, createPrivateKey, createPublicKey } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import process from 'node:process';
import { URL } from 'node:url';

const source = new URL('../../../../src/', import.meta.url);
const denied = /(?:@open-e2ee(?:\/|\+|%2b)|@bunny-talks\/open-e2ee-14-4)/iu;
let blocked = 0;
function requireIndependent(value) {
  if (!denied.test(value)) return;
  blocked++;
  throw new Error('SDK unavailable in this process');
}
registerHooks({
  resolve(specifier, context, next) {
    requireIndependent(specifier);
    let resolved;
    try {
      resolved = next(specifier, context);
    } catch (error) {
      // The app uses Metro's extension resolution. Keep the fixture on the real TypeScript sources.
      if (
        error.code !== 'ERR_MODULE_NOT_FOUND' ||
        !context.parentURL?.startsWith(source.href) ||
        !/^\.{1,2}\/.*(?:\.js)?$/u.test(specifier)
      )
        throw error;
      resolved = next(specifier.replace(/\.js$/u, '') + '.ts', context);
    }
    requireIndependent(resolved.url);
    if (resolved.url.startsWith(source.href) && resolved.url.endsWith('.ts')) {
      return { ...resolved, format: 'module-typescript' };
    }
    return resolved;
  },
});

await assert.rejects(import('@open-e2ee/signal-protocol-sdk/keys'), /SDK unavailable/);
await assert.rejects(import('@bunny-talks/crypto-engine/open-e2ee'), /SDK unavailable/);
const sentinel = blocked;

const { validateIdentityKeyPairs } = await import('@bunny-talks/crypto-engine/identity-key-pairs');
const engine = await import('@bunny-talks/crypto-engine');
assert.deepEqual(Object.keys(engine), ['validateIdentityKeyPairs']);
assert.equal(engine.validateIdentityKeyPairs, validateIdentityKeyPairs);
const {
  createAccountVault,
  decodeRecoveryPayloadV1,
  deriveAuthenticationSecret,
  nobleArgon2idProvider,
  openAccountVaultForAuthentication,
  openAccountVaultWithPassword,
  openAccountVaultWithRecoveryKey,
  serializeRecoveryPayloadV1,
} = await import('@bunny-talks/crypto-backup');
const { createInitialDeviceBootstrapWorkflow } =
  await import('../../../../src/vault/bootstrap/initial-device-bootstrap-workflow.ts');
const { createBootstrapCapabilityAuthority } =
  await import('../../../../src/vault/bootstrap/local-bootstrap-capabilities.ts');
const { classifyOperationJournal } =
  await import('../../../../src/vault/bootstrap/bootstrap-operation-record.ts');
const { sessionDtoSchema } = await import('@bunny-talks/validation');

const vector = JSON.parse(
  readFileSync(
    new URL(
      '../../../../../../packages/crypto/backup/tests/fixtures/account-vault-v1.json',
      import.meta.url,
    ),
    'utf8',
  ),
);
const recoveryKey = Buffer.from(vector.recoveryKey, 'hex');
const original = Buffer.from(vector.publication);
for (const opened of [
  await openAccountVaultWithPassword(original, vector.password, vector.context),
  await openAccountVaultWithRecoveryKey(original, recoveryKey, vector.context),
]) {
  assert(opened.ok);
  try {
    assert.equal(Buffer.from(opened.plaintext).toString('hex'), vector.plaintext);
  } finally {
    opened.plaintext.fill(0);
  }
}

// Node/OpenSSL creates the public halves independently from public synthetic seeds.
const keyPair = (oid, seed) => {
  const privateKey = Buffer.alloc(32, seed);
  const der = Buffer.concat([
    Buffer.from(`302e020100300506032b65${oid}04220420`, 'hex'),
    privateKey,
  ]);
  const key = createPrivateKey({ key: der, type: 'pkcs8', format: 'der' });
  return {
    privateKey,
    publicKey: createPublicKey(key).export({ type: 'spki', format: 'der' }).subarray(-32),
  };
};
const dh = keyPair('6e', 7);
const signing = keyPair('70', 11);
const identity = {
  dhPublicKey: dh.publicKey,
  dhPrivateKey: dh.privateKey,
  signingPublicKey: signing.publicKey,
  signingPrivateKey: signing.privateKey,
};
const encoded = serializeRecoveryPayloadV1({ identity, archiveKeys: [] });
assert(encoded.ok);
let counter = 0;
const descriptor = { version: 1, profile: 'argon2id-64m-t3-p4-v19', salt: 'A'.repeat(22) };
const { verifyArchiveWitness } = await import('./archive-witness.mjs');
await verifyArchiveWitness(identity, vector, descriptor, recoveryKey);
const publication = await createAccountVault(
  vector.context,
  vector.password,
  JSON.stringify(descriptor),
  recoveryKey,
  encoded.bytes,
  {
    async fill(bytes) {
      bytes.fill(++counter);
    },
  },
);
const credentialSecret = await deriveAuthenticationSecret(
  vector.password,
  JSON.stringify(descriptor),
  nobleArgon2idProvider,
);
const expectedSecret = Buffer.from(
  credentialSecret.buffer,
  credentialSecret.byteOffset,
  32,
).toString('base64url');
credentialSecret.fill(0);
const digest = createHash('sha256').update(publication).digest('base64url');
const context = {
  ...vector.context,
  device: 'cbbbf3b9-b6e3-41a2-8c6c-bbe37186625f',
  sessionId: 'd8c49125-e0fb-4a9e-bdc2-09c57ad4382a',
};
const session = sessionDtoSchema.parse({
  accountId: context.account,
  deviceId: context.device,
  sessionId: context.sessionId,
  deviceState: 'pending',
  firstDeviceBootstrapEligible: true,
  credentialRevision: '17',
  credentialDescriptor: descriptor,
  expiresAt: '2099-12-16T12:00:00.000Z',
});
const binding = { ...vector.context, publicationDigest: digest };
function attest(opened) {
  assert(opened.ok);
  try {
    assert.deepEqual(opened.plaintext, encoded.bytes);
    const decoded = decodeRecoveryPayloadV1(opened.plaintext);
    assert(decoded.ok);
    try {
      validateIdentityKeyPairs(decoded.payload.identity);
      const wrong = decoded.payload.identity.dhPublicKey;
      wrong[0] ^= 1;
      assert.throws(() => validateIdentityKeyPairs(decoded.payload.identity), {
        code: 'INVALID_INPUT',
      });
    } finally {
      for (const key of Object.values(decoded.payload.identity)) key.fill(0);
    }
  } finally {
    opened.plaintext.fill(0);
  }
}

const authority = createBootstrapCapabilityAuthority();
let raw = null;
const metadata = {
  assertAvailable() {},
  async read() {
    return raw;
  },
  async compareAndSet(expected, next, expectedDigest) {
    assert.equal(expectedDigest, digest);
    const acquired = raw === expected;
    if (acquired) raw = next;
    return { acquired, observed: raw };
  },
};
const local = authority.issue({
  context,
  publication,
  publicationDigest: digest,
  bootstrapOperationMetadata: metadata,
  async verifyActivationPassword(input) {
    assert.deepEqual(input.publicationBytes, publication);
    const opened = await openAccountVaultForAuthentication(
      input.publicationBytes,
      input.password,
      input.credentialDescriptor,
      vector.context,
      nobleArgon2idProvider,
    );
    attest(opened);
    assert(opened.credentialSecret);
    return {
      method: 'account-vault-v1-password-open',
      ...binding,
      credentialSecret: opened.credentialSecret,
    };
  },
  async verifyRecoveryKey(input) {
    assert.deepEqual(input.publicationBytes, publication);
    attest(
      await openAccountVaultWithRecoveryKey(
        input.publicationBytes,
        input.recoveryKey,
        vector.context,
      ),
    );
    return { method: 'account-vault-v1-recovery-open', ...binding, recoveryRevision: 1 };
  },
});
let activation;
let currentSession = session;
let requests = 0;
const workflow = createInitialDeviceBootstrapWorkflow({
  recognizesLocalCapability: authority.recognizes,
  randomUuid: () => '77c612cf-753d-455a-9862-69059bab610a',
  session: {
    withValidatedSession: (callback) =>
      callback(
        {
          session: currentSession,
          sessionToken: 'fixture',
          installation: `i1.${context.sessionId}.${'A'.repeat(43)}`,
        },
        () => {},
      ),
  },
  recoveryBackupConfirmation: {
    async confirmRecoveryBackup(input) {
      return { ...input, kind: 'user-confirmed-independent-recovery-backup' };
    },
  },
  http: {
    async requestWithStatus({ path, body }) {
      requests++;
      if (path === '/v1/vault/bootstrap') {
        activation = body;
        throw new Error('fixture response lost');
      }
      assert.equal(path, '/v1/vault/bootstrap/receipt');
      assert.deepEqual(body, {
        installation: activation.installation,
        originSessionId: context.sessionId,
        request: activation.request,
        candidateDigest: digest,
      });
      return {
        status: 200,
        body: {
          transportVersion: 1,
          status: 'committed',
          publicationDigest: digest,
          identity: {
            account: context.account,
            operationId: activation.request.operationId,
            kind: 'initial-publication',
            expectedStorageRevision: null,
            expectedCredentialRevision: '17',
          },
          cas: { storageRevision: '1', credentialRevision: '17' },
        },
      };
    },
  },
});
try {
  const input = { context, local, password: vector.password, recoveryKey };
  await assert.rejects(workflow.activate({ ...input, local: { ...local } }), {
    code: 'INVALID_INPUT',
  });
  const foreign = createBootstrapCapabilityAuthority().issue({ ...local });
  await assert.rejects(workflow.activate({ ...input, local: foreign }), { code: 'INVALID_INPUT' });
  assert.equal(requests, 0);
  assert.deepEqual(await workflow.activate(input), { status: 'emission-uncertain' });
  assert.equal(activation.candidateDigest, digest);
  assert.equal(activation.credentialSecret, expectedSecret);
  assert(!Object.hasOwn(activation, 'password'));
  assert.equal(
    activation.request.publicationBase64Url,
    Buffer.from(publication).toString('base64url'),
  );
  assert.equal(
    classifyOperationJournal(context, context.sessionId, raw).status,
    'operation-prepared-or-uncertain',
  );
  assert.equal(JSON.parse(raw).status, 'emission-uncertain');
  const cold = authority.issue({
    ...metadata,
    context,
    async readAttempt() {
      return { publicationBytes: publication, operationMetadata: raw };
    },
  });
  currentSession = { ...session, sessionId: '51e09e36-3264-44b4-b07c-8e2ead46197b' };
  await assert.rejects(workflow.replayActivation(input), { code: 'INVALID_INPUT' });
  assert.deepEqual(await workflow.recoverReceipt({ context, local: cold }), {
    status: 'committed',
    source: 'server',
  });
  assert.deepEqual(await workflow.recoverReceipt({ context, local: cold }), {
    status: 'committed',
    source: 'local-journal',
  });
  assert.equal(requests, 2);
} finally {
  recoveryKey.fill(0);
  encoded.bytes.fill(0);
  for (const key of Object.values(identity)) key.fill(0);
}
assert.equal(blocked, sentinel);
process.stdout.write('OpenE2EE excluded during recovery and bootstrap workflow\n');
