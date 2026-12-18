import { argon2, createHash, randomBytes, randomUUID } from 'node:crypto';
import type { Argon2idProvider } from '@bunny-talks/crypto-backup';
import { deriveAuthenticationSecret } from '@bunny-talks/crypto-backup';
import type { CredentialDescriptor } from '@bunny-talks/validation';
import type { PrismaClient } from '../../generated/prisma/client.js';
import { createHttpApplication } from '../../src/application.js';
import { credentialFields } from '../../src/auth/credential-v1.js';
import type { LoginConfig } from '../../src/auth/login/login-config.js';
import { readLoginConfig } from '../../src/auth/login/login-config.js';
import { createCredentialVerifier } from '../../src/auth/password-verifier.js';
import { PostgresEmailRegistration } from '../../src/auth/registration/postgres-email-registration.js';
import {
  CapturingRegistrationEmail,
  registrationDetails,
  registrationInstallation,
  registrationRequest,
} from './registration-fixture.js';

export const loginPassword = '  exact login e\u0301 😀 Password  ';
export function loginTestConfig(): LoginConfig {
  return readLoginConfig({ LOGIN_ENABLED: 'true', LOGIN_HMAC_KEY: 'c'.repeat(64) })!;
}

export const testClientArgon2: Argon2idProvider = {
  derive: (message, nonce, profile) =>
    new Promise((resolve, reject) => {
      argon2(
        'argon2id',
        {
          message,
          nonce,
          memory: profile.memoryKiB,
          passes: profile.passes,
          parallelism: profile.parallelism,
          tagLength: profile.outputBytes,
        },
        (error, result) => (error ? reject(error) : resolve(result)),
      );
    }),
};

const fixtureDescriptors = new Map<string, CredentialDescriptor>();
export const fixtureDescriptor = {
  version: 1,
  profile: 'argon2id-64m-t3-p4-v19',
  salt: 'A'.repeat(22),
} as const;

export function fixtureCredential(
  value: string,
  descriptor: CredentialDescriptor = fixtureDescriptor,
) {
  return createHash('sha256').update(descriptor.salt).update(value).digest('base64url');
}

export function loginBody<T>(input: T) {
  if (
    !input ||
    typeof input !== 'object' ||
    !('password' in input) ||
    !('email' in input) ||
    typeof input.email !== 'string' ||
    typeof input.password !== 'string' ||
    /[\uD800-\uDFFF]/u.test(input.password) ||
    Buffer.byteLength(input.password, 'utf8') > 1024
  )
    return input;
  const { email, password, ...rest } = input;
  const descriptor = fixtureDescriptors.get(email.toLowerCase()) ?? fixtureDescriptor;
  return { ...rest, email, descriptor, credentialSecret: fixtureCredential(password, descriptor) };
}

/** Session fixtures model post-verification accounts. Bootstrap exercises actual registration. */
export async function registeredLoginAccount(
  client: PrismaClient,
  designate = false,
  now = new Date(),
) {
  const accountId = randomUUID();
  const email = `${accountId}@Example.com`;
  const { installation, installationCommitment } = registrationInstallation();
  if (designate) {
    const transport = new CapturingRegistrationEmail();
    const registration = new PostgresEmailRegistration(client, transport, () => now);
    await registration.requestVerification(
      registrationRequest(email, { installation, installationCommitment }),
    );
    const proof = { email, token: transport.messages[0]!.token, installation };
    const descriptor = await registration.prepare(proof);
    const secret = await deriveAuthenticationSecret(
      loginPassword,
      JSON.stringify(descriptor),
      testClientArgon2,
    );
    const credentialSecret = Buffer.from(
      secret.buffer,
      secret.byteOffset,
      secret.byteLength,
    ).toString('base64url');
    secret.fill(0);
    await registration.finalize({
      ...proof,
      ...registrationDetails,
      descriptor,
      operationId: randomUUID(),
      credentialSecret,
    });
    const row = await client.emailIdentity.findUniqueOrThrow({
      where: { canonical: email.toLowerCase() },
    });
    fixtureDescriptors.set(email.toLowerCase(), descriptor);
    return {
      email,
      accountId: row.accountId,
      password: loginPassword,
      descriptor,
      credentialSecret,
      installation,
    };
  }
  const descriptor = { ...fixtureDescriptor, salt: randomBytes(16).toString('base64url') };
  const credentialSecret = fixtureCredential(loginPassword, descriptor);
  const verifier = await createCredentialVerifier(credentialSecret);
  await client.account.create({
    data: {
      id: accountId,
      credential: { create: { verifier, ...credentialFields(descriptor) } },
      emailIdentity: {
        create: { canonical: email.toLowerCase(), display: email, verifiedAt: now },
      },
    },
  });
  fixtureDescriptors.set(email.toLowerCase(), descriptor);
  return { email, accountId, password: loginPassword, descriptor, credentialSecret, installation };
}

export async function loginApplication(url: string, config = loginTestConfig()) {
  const app = await createHttpApplication({
    databaseUrl: url,
    host: '127.0.0.1',
    port: 0,
    mode: 'test',
    login: config,
  });
  try {
    await app.listen(0, '127.0.0.1');
    return app;
  } catch (error) {
    await app.close();
    throw error;
  }
}

export function installationCandidates() {
  const operation = randomUUID();
  const token = (version: string, id: string) =>
    `${version}.${id}.${randomBytes(32).toString('base64url')}`;
  return {
    installation: token('i1', randomUUID()),
    candidates: {
      access: token('a1', operation),
      refresh: token('f1', operation),
      preparedAt: Date.now(),
    },
  };
}
