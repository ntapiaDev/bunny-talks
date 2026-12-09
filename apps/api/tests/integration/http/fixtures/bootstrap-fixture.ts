import { Buffer } from 'node:buffer';
import { randomBytes, randomFillSync, randomUUID } from 'node:crypto';
import type { InitialVaultPublication } from '@bunny-talks/contracts';
import { createAccountVaultWithCredential } from '@bunny-talks/crypto-backup/experimental';
import type { CredentialDescriptor } from '@bunny-talks/validation';
import { readBootstrapConfig } from '../../../../src/vault/bootstrap/bootstrap-config.js';
import { publicationDigest } from '../../../../src/vault/publication-digest.js';
import { testClientArgon2 } from '../../../support/login-fixture.js';

export const bootstrapEnvironment = {
  VAULT_BOOTSTRAP_ENABLED: 'true',
  VAULT_BOOTSTRAP_QUOTA_KEY: 'd'.repeat(64),
  VAULT_RECEIPT_ACTIVE_KEY_ID: 'http-test',
  VAULT_RECEIPT_KEYS: JSON.stringify([{ id: 'http-test', key: 'e'.repeat(64) }]),
};
export const bootstrapTestConfig = () => readBootstrapConfig(bootstrapEnvironment)!;

/** Real client V1 encryption; native Argon2id uses the exact public client profile. */
export async function clientBootstrapInput(
  account: string,
  password: string,
  descriptor: CredentialDescriptor,
  installation: string,
  originSessionId: string,
  size = 32,
) {
  const vaultId = randomBytes(16).toString('base64url');
  const recovery = randomBytes(32);
  try {
    const { publication, credentialSecret } = await createAccountVaultWithCredential(
      { account, vaultId },
      password,
      JSON.stringify(descriptor),
      recovery,
      new Uint8Array(size),
      {
        async fill(buffer) {
          randomFillSync(buffer);
        },
      },
      testClientArgon2,
    );
    const request: InitialVaultPublication = {
      transportVersion: 1,
      operationId: randomUUID(),
      account,
      vaultId,
      expectedCredentialRevision: '1',
      expectedStorageRevision: null,
      publicationBase64Url: Buffer.from(publication).toString('base64url'),
    };
    try {
      return {
        descriptor,
        installation,
        originSessionId,
        request,
        credentialSecret: Buffer.from(
          credentialSecret.buffer,
          credentialSecret.byteOffset,
          32,
        ).toString('base64url'),
        candidateDigest: publicationDigest(publication),
      };
    } finally {
      credentialSecret.fill(0);
    }
  } finally {
    recovery.fill(0);
  }
}
