import { readFile } from 'node:fs/promises';
import { URL } from 'node:url';
import pg from 'pg';

import { inspectLocalDatabase } from './db-up.mjs';

export async function provisionObserver(env, password, signal) {
  if (!inspectLocalDatabase('permanent').healthy)
    throw new Error('Standard PostgreSQL is unavailable for observer setup.');
  const address = {
    host: '127.0.0.1',
    port: 15432,
    database: 'postgres',
    connectionTimeoutMillis: 2500,
  };
  const admin = new pg.Client({
    ...address,
    user: 'bunny_admin',
    password: env.POSTGRES_PASSWORD,
    options: '-c statement_timeout=5000 -c lock_timeout=1500',
  });
  try {
    await admin.connect();
    await installObserver(admin, password, signal);
  } finally {
    await admin.end();
  }
  const observer = new pg.Client({ ...address, user: 'bunny_observer', password });
  try {
    signal.throwIfAborted();
    await observer.connect();
    const status = await observer.query('SHOW transaction_read_only');
    if (status.rows[0]?.transaction_read_only !== 'on')
      throw new Error('Observer transactions require read-only defaults.');
    await observer.query('SELECT * FROM bunny_observability.database_metrics()');
  } finally {
    await observer.end();
  }
}

export async function installObserver(admin, password, signal) {
  if (!/^[a-f0-9]{64}$/.test(password)) throw new Error('Invalid observer credential.');
  const sql = await readFile(
    new URL('../../../observability/postgres-observer.sql', import.meta.url),
    'utf8',
  );
  signal?.throwIfAborted();
  await admin.query('BEGIN');
  try {
    // Match the local provisioning policy. Suppress statement text in this session only.
    await admin.query(`
      SET LOCAL log_statement = none;
      SET LOCAL log_min_error_statement = panic;
      SET LOCAL log_min_duration_statement = -1;
      SET LOCAL log_min_duration_sample = -1;
      SET LOCAL log_duration = off;
    `);
    const {
      rows: [target],
    } = await admin.query(`
      SELECT current_user = 'bunny_admin' AND session_user = current_user
        AND current_database() = 'postgres'
        AND current_setting('server_version_num') = '180007'
        AND (SELECT count(*) = 2 FROM pg_database WHERE (datname, pg_get_userbyid(datdba)) IN
          (('bunny_talks', 'bunny_dev'), ('bunny_talks_test', 'bunny_test'))) AS safe,
        pg_try_advisory_xact_lock(4545002) AS locked,
        EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'bunny_observer') AS existing
    `);
    if (!target?.safe || !target.locked) throw new Error('Observer setup target not confirmed.');
    if (!target.existing) {
      // The provisioning credential is generated hexadecimal and validated above.
      await admin.query(`
        CREATE ROLE bunny_observer LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE
          NOREPLICATION NOBYPASSRLS CONNECTION LIMIT 2 PASSWORD '${password}';
        ALTER ROLE bunny_observer SET default_transaction_read_only TO on;
        ALTER ROLE bunny_observer SET statement_timeout TO '2s';
      `);
      await admin.query(sql);
    }
    // has_*_privilege checks effective ACLs, including grants to PUBLIC. The only
    // writable system view allowed is pg_settings, which updates session settings.
    const {
      rows: [role],
    } = await admin.query(`
      SELECT rolcanlogin AND NOT (rolsuper OR rolcreatedb OR rolcreaterole OR rolreplication OR rolbypassrls)
        AND rolconnlimit = 2 AND rolconfig @> ARRAY['statement_timeout=2s']
        AND rolconfig && ARRAY['default_transaction_read_only=on', 'default_transaction_read_only=true']
        AND NOT EXISTS (SELECT 1 FROM pg_auth_members WHERE member = r.oid OR roleid = r.oid)
        AND NOT EXISTS (SELECT 1 FROM pg_shdepend WHERE refclassid = 'pg_authid'::regclass
          AND refobjid = r.oid AND deptype = 'o')
        AND NOT EXISTS (SELECT 1 FROM pg_database d WHERE d.datallowconn AND (
          has_database_privilege(r.oid, d.oid, 'CREATE') OR
          (d.datname NOT IN ('postgres', 'template1') AND has_database_privilege(r.oid, d.oid, 'CONNECT'))))
        AND has_database_privilege(r.oid, 'postgres', 'CONNECT')
        AND NOT EXISTS (SELECT 1 FROM pg_namespace n WHERE has_schema_privilege(r.oid, n.oid, 'CREATE'))
        AND NOT EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
          WHERE c.relpersistence <> 't' AND CASE
            WHEN c.relkind = 'S' THEN has_sequence_privilege(r.oid, c.oid, 'USAGE,UPDATE')
            WHEN c.relkind IN ('r','p','v','m','f') AND c.oid <> 'pg_catalog.pg_settings'::regclass THEN
              has_table_privilege(r.oid, c.oid, 'INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN')
              OR has_any_column_privilege(r.oid, c.oid, 'INSERT,UPDATE,REFERENCES')
              OR (n.nspname NOT IN ('pg_catalog', 'information_schema') AND
                has_schema_privilege(r.oid, n.oid, 'USAGE') AND has_any_column_privilege(r.oid, c.oid, 'SELECT'))
            ELSE false END)
        AND NOT EXISTS (SELECT 1 FROM pg_largeobject_metadata lo
          WHERE has_largeobject_privilege(r.oid, lo.oid, 'SELECT,UPDATE'))
        AND NOT EXISTS (SELECT 1 FROM pg_foreign_server s WHERE has_server_privilege(r.oid, s.oid, 'USAGE'))
        AND NOT EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
          WHERE p.prosecdef AND n.nspname NOT IN ('pg_catalog', 'information_schema')
            AND p.oid <> to_regprocedure('bunny_observability.database_metrics()')
            AND has_schema_privilege(r.oid, n.oid, 'USAGE') AND has_function_privilege(r.oid, p.oid, 'EXECUTE'))
        AND EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = to_regprocedure('bunny_observability.database_metrics()')
          AND pg_get_userbyid(p.proowner) = 'bunny_admin' AND p.prosecdef AND p.provolatile = 's'
          AND p.proconfig = ARRAY['search_path=pg_catalog, pg_temp']
          AND has_schema_privilege(r.oid, p.pronamespace, 'USAGE')
          AND has_function_privilege(r.oid, p.oid, 'EXECUTE')
          AND NOT has_function_privilege('public', p.oid, 'EXECUTE')) AS safe
      FROM pg_roles r WHERE rolname = 'bunny_observer'
    `);
    if (!role?.safe) throw new Error('Observer role has unexpected permissions.');
    signal?.throwIfAborted();
    await admin.query('COMMIT');
  } catch (error) {
    await admin.query('ROLLBACK');
    throw error;
  }
}
