import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import process from 'node:process';
import { URL } from 'node:url';
import { test } from 'vitest';
import { loadLocalEnv } from '../../../../scripts/local-env.mjs';
import { openTestDatabase } from '../../../support/test-database-guard.mjs';

loadLocalEnv();
test('migrates historical revoked sessions without activating tokens', async () => {
  const { client } = await openTestDatabase(process.env.TEST_DATABASE_URL);
  const schema = `test_${randomUUID().replaceAll('-', '')}`;
  let created = false;
  try {
    const version = await client.query('SHOW server_version');
    assert.match(version.rows[0].server_version, /^18\.7(?:\s|$)/);
    await client.query(`CREATE SCHEMA "${schema}"`);
    created = true;
    await client.query(`SET search_path TO "${schema}"`);
    await client.query(
      readFileSync(
        new URL(
          '../../../../prisma/migrations/20261115000000_vault_foundation/migration.sql',
          import.meta.url,
        ),
        'utf8',
      ),
    );
    const device = randomUUID();
    const session = randomUUID();
    await client.query('INSERT INTO "Account" (id) VALUES ($1)', ['historical-test']);
    await client.query('INSERT INTO "Device" (id, "accountId") VALUES ($1, $2)', [
      device,
      'historical-test',
    ]);
    await client.query(
      'INSERT INTO "Session" (id, "accountId", "deviceId", "revokedAt") VALUES ($1,$2,$3,$4)',
      [session, 'historical-test', device, '2026-01-01T00:00:00Z'],
    );
    await client.query(
      readFileSync(
        new URL(
          '../../../../prisma/migrations/20261115010000_persistent_sessions/migration.sql',
          import.meta.url,
        ),
        'utf8',
      ),
    );
    const { rows } = await client.query('SELECT * FROM "Session" WHERE id = $1', [session]);
    assert.equal(rows[0].tokenHash, null);
    assert.equal(rows[0].expiresAt.getTime(), rows[0].createdAt.getTime());
    assert.equal(rows[0].revokedAt.toISOString(), '2026-01-01T00:00:00.000Z');
    const devices = await client.query('SELECT "authorizedAt" FROM "Device"');
    assert.equal(devices.rows[0].authorizedAt, null);
  } finally {
    if (created) await client.query(`DROP SCHEMA "${schema}" CASCADE`);
    await client.end();
  }
});

test('adds rotating sessions without changing historical millisecond deadlines or proof state', async () => {
  const { client } = await openTestDatabase(process.env.TEST_DATABASE_URL);
  const schema = `test_${randomUUID().replaceAll('-', '')}`;
  let created = false;
  const migrations = '../../../../prisma/migrations/';
  const apply = (name) =>
    client.query(
      readFileSync(new URL(`${migrations}${name}/migration.sql`, import.meta.url), 'utf8'),
    );
  try {
    await client.query(`CREATE SCHEMA "${schema}"`);
    created = true;
    await client.query(`SET search_path TO "${schema}"`);
    await apply('20261115000000_vault_foundation');
    await apply('20261115010000_persistent_sessions');
    await apply('20261115020000_reauthentication_grants');
    const account = 'migration-fixture';
    const device = randomUUID();
    await client.query('INSERT INTO "Account" (id) VALUES ($1)', [account]);
    await client.query('INSERT INTO "Device" (id, "accountId") VALUES ($1, $2)', [device, account]);
    for (const [idleTimeout, hash, revoked] of [
      [1001, 'aa', null],
      [null, 'bb', null],
      [null, null, '2026-01-02T00:00:00Z'],
      [2001, 'cc', '2026-01-03T00:00:00Z'],
    ]) {
      await client.query(
        `
        INSERT INTO "Session" (id, "accountId", "deviceId", "createdAt", "lastSeenAt", "expiresAt",
          "idleTimeoutMs", "tokenHash", "revokedAt")
        VALUES ($1, $2, $3, '2026-01-01', '2026-01-01T00:00:00.123Z', '2026-01-04T00:00:00.457Z',
          $4, decode(repeat($5, 32), 'hex'), $6)
      `,
        [randomUUID(), account, device, idleTimeout, hash, revoked],
      );
    }
    const query =
      'SELECT id, "expiresAt", "lastSeenAt", "idleTimeoutMs", "tokenHash", "revokedAt" FROM "Session" ORDER BY id';
    const before = (await client.query(query)).rows;
    await apply('20261206010000_j1_session_lifecycle');
    assert.deepEqual((await client.query(query)).rows, before);
    const { rows } = await client.query(
      'SELECT count(*)::int AS count FROM "Session" WHERE "generation" IS NULL AND "refreshHash" IS NULL AND "idleTimeoutSeconds" IS NULL',
    );
    assert.equal(rows[0].count, 4);
    const rotation = randomUUID();
    const current = randomUUID();
    const missing = randomUUID();
    const missingDevice = randomUUID();
    await client.query('INSERT INTO "Device" (id, "accountId") VALUES ($1, $2)', [
      missingDevice,
      account,
    ]);
    for (const [id, deviceId, operation] of [
      [current, device, rotation],
      [missing, missingDevice, randomUUID()],
    ]) {
      await client.query(
        `
        INSERT INTO "Session" (id, "accountId", "deviceId", "createdAt", "lastSeenAt", "expiresAt",
          "tokenHash", "generation", "accessOperationId", "refreshHash", "idleTimeoutSeconds")
        VALUES ($1, $2, $3, '2026-01-01', '2026-01-01', '2026-01-02',
          decode(repeat('aa', 32), 'hex'), 1, $4, decode(repeat('bb', 32), 'hex'), 2592000)
      `,
        [id, account, deviceId, operation],
      );
    }
    await client.query(
      `
      INSERT INTO "SessionIssuance" (id, "accountId", "sessionId", "deviceId", "generation",
        "accessHash", "refreshHash", "preparedAt", "expiresAt")
      VALUES ($1, $2, $3, $4, 1, decode(repeat('aa', 32), 'hex'),
        decode(repeat('bb', 32), 'hex'), '2026-01-01T00:00:00.123Z', '2026-01-02')
    `,
      [rotation, account, current, device],
    );
    const history = (await client.query(query)).rows;
    await apply('20261206020000_current_session_receipt');
    assert.deepEqual((await client.query(query)).rows, history);
    const recovered = (
      await client.query(
        'SELECT "id", "accessPreparedAt" FROM "Session" WHERE "generation" IS NOT NULL',
      )
    ).rows;
    assert.equal(
      recovered.find((row) => row.id === current).accessPreparedAt.toISOString(),
      '2026-01-01T00:00:00.123Z',
    );
    assert.equal(recovered.find((row) => row.id === missing).accessPreparedAt, null);
    assert.equal(
      (await client.query('SELECT count(*)::int AS count FROM "SessionIssuance"')).rows[0].count,
      1,
    );
  } finally {
    if (created) await client.query(`DROP SCHEMA "${schema}" CASCADE`);
    await client.end();
  }
});
