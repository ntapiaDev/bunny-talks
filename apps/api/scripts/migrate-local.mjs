import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import process from 'node:process';
import { URL, pathToFileURL } from 'node:url';
import pg from 'pg';
import { loadLocalEnv } from './local-env.mjs';
import {
  localDockerEnvironment,
  validateQualificationContainer,
  validateQualificationVolume,
} from './qualification-postgres-guard.mjs';
import { fileURLToPath } from 'node:url';

export function validateLocalMigrationUrl(value, profile = 'permanent') {
  const port = profile === 'qualification' ? '15433' : '15432';
  let url;
  try {
    url = new URL(value);
  } catch {
    assert.fail('Invalid local migration configuration');
  }
  assert.ok(
    ['postgres:', 'postgresql:'].includes(url.protocol) &&
      ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) &&
      url.port === port &&
      url.pathname === '/bunny_talks' &&
      url.username === 'bunny_dev' &&
      url.password &&
      !url.search &&
      !url.hash,
    'Invalid local migration configuration',
  );
  return url;
}

export async function verifyLocalMigrationConnection(client) {
  const { rows } = await client.query(`SELECT current_user = 'bunny_dev'
      AND session_user = 'bunny_dev' AND current_database() = 'bunny_talks'
      AND NOT rolsuper AND NOT rolcreatedb AND NOT rolcreaterole AND NOT rolreplication
      AND NOT rolbypassrls
      AND NOT EXISTS (SELECT 1 FROM pg_auth_members WHERE member = r.oid)
      AND NOT has_database_privilege(current_user, 'bunny_talks_test', 'CONNECT') AS safe, current_setting('server_version') AS version
      FROM pg_roles r WHERE rolname = current_user`);
  assert.ok(
    rows[0]?.safe && /^18\.7(?:\s|$)/.test(rows[0]?.version ?? ''),
    'Unsafe local migration identity, permissions or PostgreSQL version',
  );
}

export const verifyQualificationContainer = validateQualificationContainer;

function verifyQualificationDockerIdentity() {
  const root = fileURLToPath(new URL('../../../', import.meta.url));
  const envFile = process.env.BUNNY_API_ENV_FILE;
  const dockerOptions = {
    cwd: root,
    env: localDockerEnvironment(process.env),
    encoding: 'utf8',
    stdio: 'pipe',
  };
  const base = [
    'compose',
    '--project-directory',
    root,
    '--env-file',
    envFile,
    '-f',
    `${root}compose.yaml`,
    '-f',
    `${root}apps/api/tests/support/compose.qualification-persistent.yaml`,
    '-p',
    'bunny-talks-3c2-qualification',
  ];
  const ids = execFileSync('docker', [...base, 'ps', '--all', '--quiet', 'postgres'], dockerOptions)
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (ids.length !== 1) throw new Error('Qualification container identity mismatch');
  const container = JSON.parse(execFileSync('docker', ['inspect', ids[0]], dockerOptions))[0];
  verifyQualificationContainer(container, { requireRunning: true });
  const volume = JSON.parse(
    execFileSync(
      'docker',
      ['volume', 'inspect', 'bunny-talks-3c2-qualification-data'],
      dockerOptions,
    ),
  )[0];
  validateQualificationVolume(volume);
}

export async function migrateLocal() {
  loadLocalEnv();
  const args = process.argv.slice(2);
  if (args.some((value) => value !== '--qualification') || args.length > 1)
    throw new Error('Unsupported migration profile');
  const profile = args.includes('--qualification') ? 'qualification' : 'permanent';
  if (profile === 'qualification' && process.env.BUNNY_API_PROFILE !== 'qualification')
    throw new Error('Qualification requires an explicitly selected environment file');
  if (profile === 'permanent' && process.env.BUNNY_API_PROFILE === 'qualification')
    throw new Error('An explicitly selected environment file requires --qualification');
  if (profile === 'qualification') verifyQualificationDockerIdentity();
  const url = validateLocalMigrationUrl(process.env.DATABASE_URL, profile);
  const client = new pg.Client({ connectionString: url.toString() });
  try {
    await client.connect();
    await verifyLocalMigrationConnection(client, profile);
  } finally {
    await client.end();
  }
  // The CLI opens its own connections. Fixed credentials and server permissions remain essential.
  execFileSync('pnpm', ['exec', 'prisma', 'migrate', 'deploy'], {
    cwd: new URL('../', import.meta.url),
    env: { ...process.env, DATABASE_URL: url.toString() },
    stdio: 'pipe',
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    await migrateLocal();
    process.stdout.write('Local migrations applied\n');
  } catch {
    process.stderr.write(
      'Local migration refused or failed; inspect destination and migration status\n',
    );
    process.exitCode = 1;
  }
}
