import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { randomBytes, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import process from 'node:process';
import { URL } from 'node:url';
import { test } from 'vitest';
import { loadLocalEnv } from '../../../../scripts/local-env.mjs';
import { openTestDatabase } from '../../../support/test-database-guard.mjs';

loadLocalEnv();
test('adds bootstrap bindings without inventing history or reauthorizing historical devices', async () => {
  const { client } = await openTestDatabase(process.env.TEST_DATABASE_URL);
  const schema = `test_${randomUUID().replaceAll('-', '')}`;
  let created = false;
  try {
    assert.match(
      (await client.query('SHOW server_version')).rows[0].server_version,
      /^18\.7(?:\s|$)/,
    );
    await client.query(`CREATE SCHEMA "${schema}"`);
    created = true;
    await client.query(`SET search_path TO "${schema}"`);
    const migrate = (name) =>
      client.query(
        readFileSync(
          new URL(`../../../../prisma/migrations/${name}/migration.sql`, import.meta.url),
          'utf8',
        ),
      );
    for (const name of [
      '20261115000000_vault_foundation',
      '20261115010000_persistent_sessions',
      '20261115020000_reauthentication_grants',
      '20261115030000_email_registration',
      '20261115040000_email_casefold',
    ])
      await migrate(name);
    await client.query('INSERT INTO "Account" (id) VALUES ($1), ($2)', [
      'historical',
      'never-initialized',
    ]);
    await client.query('INSERT INTO "PasswordCredential" ("accountId", verifier) VALUES ($1, $2)', [
      'historical',
      'opaque-historical-fixture',
    ]);
    const deviceId = randomUUID();
    const publicationId = randomUUID();
    const operationId = randomUUID();
    await client.query(
      'INSERT INTO "Device" (id, "accountId", "authorizedAt", "revokedAt") VALUES ($1, $2, now() - interval \'1 day\', now()), ($3, $2, NULL, NULL)',
      [deviceId, 'historical', randomUUID()],
    );
    await client.query('INSERT INTO "Session" (id, "accountId", "deviceId") VALUES ($1, $2, $3)', [
      randomUUID(),
      'historical',
      deviceId,
    ]);
    const vaultId = randomBytes(16).toString('base64url');
    const digest = randomBytes(32);
    await client.query(
      'INSERT INTO "VaultPublication" (id, "accountId", "vaultId", "cryptographicFormatVersion", generation, "contentRevision", "passwordRevision", "recoveryRevision", "envelopeCredentialRevision", bytes, digest) VALUES ($1, $2, $3, 1, 1, 1, 1, 1, 1, $4, $5)',
      [publicationId, 'historical', vaultId, Buffer.from('opaque-migration-fixture'), digest],
    );
    await client.query(
      'INSERT INTO "VaultState" ("accountId", "vaultId", "storageRevision", "activePublicationId") VALUES ($1, $2, 1, $3)',
      ['historical', vaultId, publicationId],
    );
    await client.query(
      'INSERT INTO "VaultOperation" ("accountId", "operationId", kind, "expectedCredentialRevision", "fingerprintKeyId", fingerprint, status, "resultStorageRevision", "resultCredentialRevision", "publicationDigest") VALUES ($1, $2, \'initial-publication\', 1, \'migration-fixture\', $3, \'COMMITTED\', 1, 1, $4)',
      ['historical', operationId, randomBytes(32), digest],
    );
    const tables = [
      'Account',
      'PasswordCredential',
      'Device',
      'Session',
      'VaultPublication',
      'VaultState',
      'VaultOperation',
    ];
    const snapshot = async () => {
      const rows = [];
      for (const table of tables)
        rows.push((await client.query(`SELECT * FROM "${table}" ORDER BY 1`)).rows);
      return rows;
    };
    const before = await snapshot();
    await migrate('20261115050000_initial_device_bootstrap');
    assert.equal(
      (await client.query('SELECT count(*) FROM "InitialBootstrapOperation"')).rows[0].count,
      '0',
    );
    const after = await snapshot();
    assert.deepEqual(after, before);
    await client.query(
      'INSERT INTO "InitialBootstrapOperation" ("accountId", "operationId", "deviceId") VALUES ($1, $2, $3)',
      ['historical', operationId, deviceId],
    );
    for (const name of [
      '20261116000000_registration_http_limits',
      '20261117000000_login_http_limits',
      '20261117010000_bootstrap_http_limits',
      '20261206000000_j1_admission',
      '20261206010000_j1_session_lifecycle',
      '20261206020000_current_session_receipt',
    ])
      await migrate(name);
    const historicalReceipt = (await client.query('SELECT * FROM "VaultOperation"')).rows[0];
    await migrate('20261209000000_client_derived_authentication');
    assert.deepEqual((await client.query('SELECT * FROM "VaultOperation"')).rows, [
      { ...historicalReceipt, fingerprintVersion: 1 },
    ]);
    assert.deepEqual((await client.query('SELECT * FROM "InitialBootstrapOperation"')).rows, [
      { accountId: 'historical', operationId, deviceId, originSessionId: null },
    ]);
    assert.deepEqual((await client.query('SELECT * FROM "VaultPublication"')).rows, before[4]);
    await assert.rejects(client.query('UPDATE "VaultOperation" SET "fingerprintVersion" = 2'), {
      code: '23514',
    });

    // Populate both a login-only binding and a binding with a durable rejection under the old migration.
    const derivedRegistrations = [];
    for (const withOutcome of [false, true]) {
      const account = randomUUID();
      const device = randomUUID();
      const installation = randomUUID();
      const session = randomUUID();
      const intent = randomUUID();
      const email = `${account}@example.com`;
      const created = new Date('2026-01-01T00:00:00Z');
      const expiry = new Date('2026-01-01T00:30:00Z');
      const salt = randomBytes(16);
      const commitment = randomBytes(32);
      await client.query('INSERT INTO "Account" (id) VALUES ($1)', [account]);
      await client.query(
        'INSERT INTO "EmailIdentity" ("accountId", canonical, display, "verifiedAt") VALUES ($1, $2, $2, $3)',
        [account, email, created],
      );
      await client.query(
        `
        INSERT INTO "PasswordCredential" ("accountId", verifier, scheme, "descriptorVersion", "descriptorProfile", "descriptorSalt")
        VALUES ($1, 'synthetic-verifier', 'client-derived-v1', 1, 'argon2id-64m-t3-p4-v19', $2)
      `,
        [account, salt],
      );
      await client.query(
        `
        INSERT INTO "EmailRegistration" (id, canonical, display, "tokenHash", "intentVersion", "installationCommitment", "submissionState", "createdAt", "expiresAt")
        VALUES ($1, $2, $2, $3, 2, $4, 'submitting', $5, $6)
      `,
        [intent, email, randomBytes(32), commitment, created, expiry],
      );
      await client.query(
        'UPDATE "EmailRegistration" SET "descriptorSalt" = $2, "installationId" = $3 WHERE id = $1',
        [intent, salt, installation],
      );
      await client.query(
        'INSERT INTO "Device" (id, "accountId", "installationId", "installationHash", "pendingUntil") VALUES ($1, $2, $3, $4, $5)',
        [device, account, installation, randomBytes(32), expiry],
      );
      await client.query(
        `
        UPDATE "EmailRegistration" SET "accountId" = $2, "completedAt" = $3, "operationId" = $4, "bootstrapDeviceId" = $5
        WHERE id = $1
      `,
        [intent, account, created, randomUUID(), device],
      );
      await client.query(
        'INSERT INTO "Session" (id, "accountId", "deviceId") VALUES ($1, $2, $3)',
        [session, account, device],
      );
      await client.query('UPDATE "EmailRegistration" SET "bootstrapSessionId" = $2 WHERE id = $1', [
        intent,
        session,
      ]);
      if (withOutcome) {
        const operation = randomUUID();
        await client.query(
          `
          INSERT INTO "VaultOperation" ("accountId", "operationId", kind, "expectedCredentialRevision", "fingerprintKeyId", fingerprint, "fingerprintVersion", status, "rejectionCode")
          VALUES ($1, $2, 'initial-publication', 2, 'migration-fixture', $3, 2, 'REJECTED', 'VERSION_CONFLICT')
        `,
          [account, operation, randomBytes(32)],
        );
        await client.query(
          'INSERT INTO "InitialBootstrapOperation" ("accountId", "operationId", "deviceId", "originSessionId") VALUES ($1, $2, $3, $4)',
          [account, operation, device, session],
        );
      }
      derivedRegistrations.push({ intent, session, withOutcome });
    }
    const durableHistory = async () => {
      const receipts = await client.query('SELECT * FROM "VaultOperation" ORDER BY "accountId"');
      const bindings = await client.query(
        'SELECT * FROM "InitialBootstrapOperation" ORDER BY "accountId"',
      );
      return [receipts.rows, bindings.rows];
    };
    const beforeBindingMigration = await durableHistory();
    await migrate('20261209010000_bind_bootstrap_on_outcome');
    assert.deepEqual(await durableHistory(), beforeBindingMigration);
    for (const { intent, session, withOutcome } of derivedRegistrations) {
      const { rows } = await client.query(
        'SELECT "bootstrapSessionId" FROM "EmailRegistration" WHERE id = $1',
        [intent],
      );
      assert.equal(rows[0].bootstrapSessionId, withOutcome ? session : null);
      await assert.rejects(
        client.query('UPDATE "EmailRegistration" SET "bootstrapSessionId" = $2 WHERE id = $1', [
          intent,
          withOutcome ? null : session,
        ]),
        { code: '23514' },
      );
    }
  } finally {
    if (created) await client.query(`DROP SCHEMA "${schema}" CASCADE`);
    await client.end();
  }
});
