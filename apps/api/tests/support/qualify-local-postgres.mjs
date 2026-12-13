import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { readdirSync } from 'node:fs';
import process from 'node:process';
import { URL } from 'node:url';
import pg from 'pg';
import { verifyLocalMigrationConnection } from '../../scripts/migrate-local.mjs';
import { installObserver } from '../../scripts/provision-observer.mjs';
import { localDockerEnvironment } from '../../scripts/qualification-postgres-guard.mjs';
import {
  campaignPattern,
  disposablePort,
  dockerId,
  validateDisposablePostgres,
} from './qualify-local-postgres-guard.mjs';
import { validateTestDatabaseUrl, verifyTestDatabase } from './test-database-guard.mjs';

// Only explicitly labelled disposable containers are accepted. No lifecycle operations here.
const [name, mode = 'qualify', campaign, ...extra] = process.argv.slice(2);
assert.equal(extra.length, 0);
assert.ok(['preflight', 'qualify', 'ready', 'final'].includes(mode));
assert.match(name ?? '', campaign ? dockerId : /^bunny45a-[a-z0-9-]+$/);
if (campaign) assert.match(campaign, campaignPattern);
else assert.equal(mode, 'qualify');
const dockerEnv = localDockerEnvironment(process.env);
function docker(args, input) {
  const result = spawnSync('docker', args, {
    input,
    encoding: 'utf8',
    env: dockerEnv,
    timeout: 15000,
  });
  assert.ok(!result.error, 'Disposable PostgreSQL Docker call failed');
  return result;
}
const inspection = docker(['inspect', name]);
assert.equal(inspection.status, 0, 'Disposable container is required');
const [container] = JSON.parse(inspection.stdout);
validateDisposablePostgres(container, { campaign });
assert.match(container.Id, dockerId);
if (campaign) assert.equal(container.Id, name);
const id = container.Id;

async function verifyConnections() {
  const port = disposablePort(container, true);
  assert.equal(container.State.Health?.Status, 'healthy');
  const urls = {
    bunny_dev: new URL(process.env.DATABASE_URL),
    bunny_test: validateTestDatabaseUrl(process.env.TEST_DATABASE_URL),
    bunny_admin: new URL(process.env.BUNNY_POSTGRES_ADMIN_URL),
  };
  const checks = [
    [
      'bunny_admin',
      '/postgres',
      async (client) => {
        const { rows } = await client.query(`SELECT current_database() = 'postgres'
        AND current_user = 'bunny_admin' AND session_user = current_user
        AND current_setting('server_version') ~ '^18\\.7( |$)'
        AND (SELECT rolsuper FROM pg_roles WHERE rolname = current_user)
        AND (SELECT count(*) = 2 FROM pg_database d
             WHERE (d.datname, pg_get_userbyid(d.datdba)) IN
             (('bunny_talks', 'bunny_dev'), ('bunny_talks_test', 'bunny_test'))
             AND has_database_privilege(d.datdba, d.oid, 'CREATE')
             AND NOT EXISTS (SELECT 1 FROM aclexplode(coalesce(d.datacl, acldefault('d', d.datdba)))
                             WHERE grantee = 0)) AS safe`);
        assert.equal(rows[0]?.safe, true);
      },
    ],
    [
      'bunny_dev',
      '/bunny_talks',
      async (client) => {
        await verifyLocalMigrationConnection(client);
        if (mode === 'preflight') {
          const { rows } = await client.query(`SELECT NOT EXISTS (
          SELECT 1 FROM pg_namespace WHERE nspname !~ '^pg_' AND nspname NOT IN ('public', 'information_schema'))
          AND NOT EXISTS (SELECT 1 FROM pg_class WHERE relnamespace = 'public'::regnamespace)
          AND NOT EXISTS (SELECT 1 FROM pg_proc WHERE pronamespace = 'public'::regnamespace)
          AND NOT EXISTS (SELECT 1 FROM pg_type WHERE typnamespace = 'public'::regnamespace) AS empty`);
          assert.equal(rows[0]?.empty, true, 'Disposable development database is not empty');
        }
        if (mode === 'final') {
          const witness = await client.query('SELECT id FROM qualification_witness ORDER BY id');
          assert.deepEqual(witness.rows, [{ id: 45 }]);
          const migrations = readdirSync(new URL('../../prisma/migrations/', import.meta.url), {
            withFileTypes: true,
          })
            .filter((entry) => entry.isDirectory())
            .map((entry) => entry.name)
            .sort();
          const { rows } = await client.query(
            'SELECT migration_name, finished_at, rolled_back_at FROM _prisma_migrations ORDER BY migration_name',
          );
          assert.deepEqual(
            rows.map(({ migration_name }) => migration_name),
            migrations,
          );
          assert.ok(
            rows.every(({ finished_at, rolled_back_at }) => finished_at && !rolled_back_at),
          );
        }
      },
    ],
    [
      'bunny_test',
      '/bunny_talks_test',
      async (client) => {
        await verifyTestDatabase(client);
        const { rows } = await client.query(`SELECT NOT EXISTS (SELECT 1 FROM pg_namespace
        WHERE nspname ~ '^test_[a-f0-9]{32}$') AS clean`);
        assert.equal(rows[0]?.clean, true);
      },
    ],
  ];
  for (const [role, database, check] of checks) {
    const url = urls[role];
    assert.ok(
      ['postgres:', 'postgresql:'].includes(url.protocol) &&
        url.hostname === '127.0.0.1' &&
        Number(url.port) === port &&
        url.username === role &&
        url.password &&
        url.pathname === database &&
        !url.search &&
        !url.hash,
      'Disposable SQL destination does not match the verified publication',
    );
    const client = new pg.Client({
      connectionString: url.toString(),
      connectionTimeoutMillis: 3000,
      statement_timeout: 5000,
    });
    try {
      await client.connect();
      await client.query('BEGIN READ ONLY');
      await check(client);
    } finally {
      await client.end();
    }
  }
}

function sql(statement, role = 'bunny_admin', database = 'postgres', success = true) {
  const result = docker(
    [
      'exec',
      '-i',
      id,
      'sh',
      '-c',
      'export PGPASSWORD="$' +
        (role === 'bunny_dev'
          ? 'BUNNY_DEV_PASSWORD'
          : role === 'bunny_test'
            ? 'BUNNY_TEST_PASSWORD'
            : 'POSTGRES_PASSWORD') +
        '"; exec psql -X -h 127.0.0.1 -U "$1" -d "$2" -v ON_ERROR_STOP=1 -At',
      'sh',
      role,
      database,
    ],
    statement,
  );
  if (success) assert.equal(result.status, 0, 'SQL qualification failed (details suppressed)');
  else {
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /permission denied for database/);
  }
  return result.stdout.trim();
}
function qualify() {
  assert.match(sql('SHOW server_version'), /^18\.7(?:\s|$)/u);
  assert.equal(
    sql(
      "SELECT count(*) FROM pg_roles WHERE rolname IN ('bunny_dev','bunny_test') AND NOT rolsuper AND NOT rolcreatedb AND NOT rolcreaterole AND NOT rolreplication AND NOT rolbypassrls",
    ),
    '2',
  );
  sql('SELECT 1', 'bunny_test', 'bunny_talks', false);
  sql('SELECT 1', 'bunny_dev', 'bunny_talks_test', false);
  assert.equal(
    sql(
      "SELECT count(*) FROM pg_auth_members WHERE member IN (SELECT oid FROM pg_roles WHERE rolname IN ('bunny_dev','bunny_test'))",
    ),
    '0',
  );
  sql(
    'CREATE SCHEMA qualification_temporary; DROP SCHEMA qualification_temporary;',
    'bunny_test',
    'bunny_talks_test',
  );
  sql(
    'CREATE TABLE IF NOT EXISTS qualification_witness (id integer PRIMARY KEY); INSERT INTO qualification_witness VALUES (45) ON CONFLICT DO NOTHING;',
    'bunny_dev',
    'bunny_talks',
  );
  function provision(success) {
    const result = docker(['exec', id, '/docker-entrypoint-initdb.d/01-provision.sh']);
    assert.equal(result.status === 0, success, 'Unexpected provisioning outcome');
    assert.ok(!result.stdout.includes('PASSWORD'));
  }
  provision(true);
  assert.equal(sql('SELECT id FROM qualification_witness', 'bunny_dev', 'bunny_talks'), '45');
  // Simulated interrupted provisioning: a database exists but its ACL is incompatible.
  sql('GRANT CONNECT ON DATABASE bunny_talks TO PUBLIC;');
  provision(false);
  assert.equal(sql("SELECT has_database_privilege('bunny_test','bunny_talks','CONNECT')"), 't');
  sql('REVOKE CONNECT ON DATABASE bunny_talks FROM PUBLIC;');
  // Conflicting privileges must be refused, never silently repaired.
  sql('ALTER ROLE bunny_test CREATEDB;');
  provision(false);
  assert.equal(sql("SELECT rolcreatedb FROM pg_roles WHERE rolname='bunny_test'"), 't');
  sql('ALTER ROLE bunny_test NOCREATEDB;');
  provision(true);
  // Existing credentials must not be replaced by new environment values.
  assert.equal(
    docker([
      'exec',
      '-e',
      'BUNNY_TEST_PASSWORD=unused_replacement_password',
      id,
      '/docker-entrypoint-initdb.d/01-provision.sh',
    ]).status,
    0,
  );
  sql('SELECT 1', 'bunny_test', 'bunny_talks_test');
  assert.notEqual(
    docker([
      'exec',
      '-e',
      'POSTGRES_USER=bunny_dev',
      id,
      '/docker-entrypoint-initdb.d/01-provision.sh',
    ]).status,
    0,
  );
  assert.notEqual(
    docker([
      'exec',
      '-e',
      'BUNNY_TEST_PASSWORD=short',
      id,
      '/docker-entrypoint-initdb.d/01-provision.sh',
    ]).status,
    0,
  );
  const logs = docker(['logs', id]);
  assert.equal(logs.status, 0, 'Disposable container logs unavailable');
  for (const entry of container.Config.Env) {
    if (/^(POSTGRES_PASSWORD|BUNNY_DEV_PASSWORD|BUNNY_TEST_PASSWORD)=/.test(entry)) {
      const secret = entry.slice(entry.indexOf('=') + 1);
      assert.ok(
        !(logs.stdout + logs.stderr).includes(secret),
        'Credential found in container logs',
      );
    }
  }
  process.stdout.write(
    'SQL qualification passed: cross-connections refused, roles bounded, schemas usable, witness preserved, provisioning idempotent, conflicts and partial state refused\n',
  );
}

async function qualifyObserver() {
  const port = disposablePort(container, true);
  const adminPassword = container.Config.Env.find((entry) =>
    entry.startsWith('POSTGRES_PASSWORD='),
  )?.slice('POSTGRES_PASSWORD='.length);
  assert.ok(adminPassword, 'Disposable PostgreSQL administrator configuration is missing');
  const password = randomBytes(32).toString('hex');
  const clients = [];
  function client(user, password, database = 'postgres') {
    const connection = new pg.Client({
      host: '127.0.0.1',
      port,
      user,
      password,
      database,
      connectionTimeoutMillis: 2500,
      statement_timeout: 5000,
    });
    clients.push(connection);
    return connection;
  }
  const admin = client('bunny_admin', adminPassword);
  try {
    await admin.connect();
    await admin.query(`
      CREATE TABLE public.observer_protected (id integer PRIMARY KEY);
      CREATE SEQUENCE public.observer_protected_seq;
      GRANT INSERT (id) ON public.observer_protected TO PUBLIC;
    `);
    await assert.rejects(
      installObserver(admin, password),
      /Observer role has unexpected permissions/,
    );
    const { rows } = await admin.query(`SELECT NOT EXISTS (
      SELECT 1 FROM pg_roles WHERE rolname = 'bunny_observer')
      AND to_regnamespace('bunny_observability') IS NULL AS rolled_back`);
    assert.equal(rows[0]?.rolled_back, true);
    await admin.query('REVOKE INSERT (id) ON public.observer_protected FROM PUBLIC');
    await installObserver(admin, password);
    await installObserver(admin, password);

    const observer = client('bunny_observer', password);
    await observer.connect();
    assert.equal(
      (await observer.query('SHOW transaction_read_only')).rows[0].transaction_read_only,
      'on',
    );
    assert.equal(
      (await observer.query('SELECT * FROM bunny_observability.database_metrics()')).rowCount,
      1,
    );
    await observer.query('SET default_transaction_read_only = off');
    assert.equal(
      (await observer.query('SHOW transaction_read_only')).rows[0].transaction_read_only,
      'off',
    );
    for (const statement of [
      'SELECT id FROM public.observer_protected',
      'INSERT INTO public.observer_protected VALUES (1)',
      'CREATE TABLE public.observer_unexpected (id integer)',
      "SELECT nextval('public.observer_protected_seq')",
    ])
      await assert.rejects(observer.query(statement), { code: '42501' });
    for (const database of ['bunny_talks', 'bunny_talks_test'])
      await assert.rejects(client('bunny_observer', password, database).connect(), {
        code: '42501',
      });

    await client('bunny_observer', password).connect();
    await assert.rejects(client('bunny_observer', password).connect(), { code: '53300' });
    const witness = await admin.query(
      'SELECT count(*)::integer AS rows FROM public.observer_protected',
    );
    assert.equal(witness.rows[0].rows, 0);
    const logs = docker(['logs', id]);
    assert.equal(logs.status, 0);
    assert.ok(!(logs.stdout + logs.stderr).includes(password), 'Observer credential found in logs');
    process.stdout.write(
      'Observer qualification passed: PUBLIC grants rejected, protected objects and databases denied, two connections admitted.\n',
    );
  } finally {
    await Promise.all(clients.map((connection) => connection.end()));
  }
}

if (mode === 'qualify') {
  qualify();
  if (campaign) {
    try {
      await qualifyObserver();
    } catch (error) {
      process.stderr.write(
        `Observer qualification failed (${error.code ?? 'permission or provisioning assertion'}).\n`,
      );
      process.exitCode = 1;
    }
  }
} else {
  try {
    await verifyConnections();
    process.stdout.write(`Read-only PostgreSQL ${mode} passed\n`);
  } catch {
    process.stderr.write(
      `Read-only PostgreSQL ${mode} rejected the destination, permissions or database state.\n`,
    );
    process.exitCode = 1;
  }
}
