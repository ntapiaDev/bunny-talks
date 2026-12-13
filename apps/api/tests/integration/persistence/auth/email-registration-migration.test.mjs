import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import process from 'node:process';
import { URL } from 'node:url';
import { test } from 'vitest';
import { loadLocalEnv } from '../../../../scripts/local-env.mjs';
import { openTestDatabase } from '../../../support/test-database-guard.mjs';

loadLocalEnv();
test('preserves historical accounts and unknown verifier dates when migrating to 4.4A', async () => {
  const { client } = await openTestDatabase(process.env.TEST_DATABASE_URL);
  const schema = `test_${randomUUID().replaceAll('-', '')}`;
  let created = false;
  try {
    const version = await client.query('SHOW server_version');
    assert.match(version.rows[0].server_version, /^18\.7(?:\s|$)/);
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
    await migrate('20261115000000_vault_foundation');
    await migrate('20261115010000_persistent_sessions');
    await migrate('20261115020000_reauthentication_grants');
    await client.query('INSERT INTO "Account" (id) VALUES ($1)', ['historical-account']);
    await client.query(
      'INSERT INTO "PasswordCredential" ("accountId", verifier, revision) VALUES ($1, $2, 7)',
      ['historical-account', 'historical-opaque-verifier'],
    );
    await migrate('20261115030000_email_registration');
    let row = (await client.query('SELECT * FROM "PasswordCredential"')).rows[0];
    assert.equal(row.accountId, 'historical-account');
    assert.equal(row.verifier, 'historical-opaque-verifier');
    assert.equal(row.revision, '7');
    assert.equal(row.verifierUpdatedAt, null);
    assert.equal((await client.query('SELECT count(*) FROM "EmailIdentity"')).rows[0].count, '0');
    assert.equal(
      (await client.query('SELECT count(*) FROM "EmailRegistration"')).rows[0].count,
      '0',
    );
    await client.query(
      'UPDATE "PasswordCredential" SET verifier = verifier, "verifierUpdatedAt" = now()',
    );
    assert.equal(
      (await client.query('SELECT "verifierUpdatedAt" FROM "PasswordCredential"')).rows[0]
        .verifierUpdatedAt,
      null,
    );
    await client.query('BEGIN');
    await client.query('UPDATE "PasswordCredential" SET verifier = $1', ['replacement-fixture']);
    assert.ok(
      (await client.query('SELECT "verifierUpdatedAt" FROM "PasswordCredential"')).rows[0]
        .verifierUpdatedAt instanceof Date,
    );
    await client.query('ROLLBACK');
    row = (await client.query('SELECT * FROM "PasswordCredential"')).rows[0];
    assert.equal(row.verifierUpdatedAt, null);
    assert.equal(row.verifier, 'historical-opaque-verifier');
    await client.query('UPDATE "PasswordCredential" SET verifier = $1', ['replacement-fixture']);
    assert.ok(
      (await client.query('SELECT "verifierUpdatedAt" FROM "PasswordCredential"')).rows[0]
        .verifierUpdatedAt instanceof Date,
    );
    await client.query('INSERT INTO "Account" (id) VALUES ($1), ($2)', ['case-one', 'case-two']);
    await client.query(
      'INSERT INTO "EmailIdentity" ("accountId", canonical, display, "verifiedAt") VALUES ($1, $2, $3, now()), ($4, $5, $6, now())',
      [
        'case-one',
        'Alice@example.com',
        'Alice@Example.com',
        'case-two',
        'alice@example.com',
        'alice@example.com',
      ],
    );
    await assert.rejects(migrate('20261115040000_email_casefold'));
    await client.query('ROLLBACK');
    assert.equal((await client.query('SELECT count(*) FROM "EmailIdentity"')).rows[0].count, '2');
    await client.query('DELETE FROM "EmailIdentity" WHERE "accountId" = $1', ['case-two']);
    await migrate('20261115040000_email_casefold');
    const identity = (
      await client.query('SELECT canonical, display FROM "EmailIdentity" WHERE "accountId" = $1', [
        'case-one',
      ])
    ).rows[0];
    assert.equal(identity.canonical, 'alice@example.com');
    assert.equal(identity.display, 'Alice@Example.com');
    for (const migration of [
      '20261115050000_initial_device_bootstrap',
      '20261116000000_registration_http_limits',
      '20261117000000_login_http_limits',
      '20261117010000_bootstrap_http_limits',
      '20261206000000_j1_admission',
      '20261206010000_j1_session_lifecycle',
      '20261206020000_current_session_receipt',
    ])
      await migrate(migration);
    const historical = (
      await client.query(
        'SELECT verifier, revision, "verifierUpdatedAt" FROM "PasswordCredential" WHERE "accountId" = $1',
        ['historical-account'],
      )
    ).rows[0];
    const intent = randomUUID();
    await client.query(
      `
      INSERT INTO "EmailRegistration" (id, canonical, display, "tokenHash", "createdAt", "expiresAt")
      VALUES ($1, 'legacy@example.com', 'legacy@example.com', decode(repeat('00', 32), 'hex'),
        statement_timestamp(), statement_timestamp() + interval '30 minutes')
    `,
      [intent],
    );
    await migrate('20261209000000_client_derived_authentication');
    assert.deepEqual(
      (
        await client.query(
          'SELECT verifier, revision, "verifierUpdatedAt" FROM "PasswordCredential" WHERE "accountId" = $1',
          ['historical-account'],
        )
      ).rows[0],
      historical,
    );
    assert.deepEqual(
      (
        await client.query(
          'SELECT scheme, "descriptorSalt" FROM "PasswordCredential" WHERE "accountId" = $1',
          ['historical-account'],
        )
      ).rows[0],
      { scheme: 'legacy-password', descriptorSalt: null },
    );
    assert.deepEqual(
      (
        await client.query(
          'SELECT "intentVersion", "bootstrapDeviceId", "bootstrapSessionId" FROM "EmailRegistration" WHERE id = $1',
          [intent],
        )
      ).rows[0],
      { intentVersion: 1, bootstrapDeviceId: null, bootstrapSessionId: null },
    );
    await assert.rejects(
      client.query(
        `UPDATE "PasswordCredential" SET scheme = 'client-derived-v1' WHERE "accountId" = 'historical-account'`,
      ),
      { code: '23514' },
    );
  } finally {
    if (created) await client.query(`DROP SCHEMA "${schema}" CASCADE`);
    await client.end();
  }
});
