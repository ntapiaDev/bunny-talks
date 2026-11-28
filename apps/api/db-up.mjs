import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { homedir } from 'node:os';
import { resolve } from 'node:path';
import process from 'node:process';
import { fileURLToPath, pathToFileURL, URL } from 'node:url';
import { parseEnv } from 'node:util';
import pg from 'pg';
import { loadLocalEnv } from './local-env.mjs';
import { validateLocalMigrationUrl } from './migrate-local.mjs';
import {
  validateQualificationContainer,
  validateQualificationVolume,
} from './qualification-postgres-guard.mjs';
export { validateQualificationContainer } from './qualification-postgres-guard.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const permanentEnvFile = fileURLToPath(new URL('./.env', import.meta.url));
const qualificationEnvFile = resolve(homedir(), '.config/bunny-talks/qualification/api.env');
const composeKeys = [
  'POSTGRES_USER',
  'POSTGRES_DB',
  'POSTGRES_PASSWORD',
  'BUNNY_DEV_PASSWORD',
  'BUNNY_TEST_PASSWORD',
];
function composeArgsFor(profile) {
  const args = [
    'compose',
    '--project-directory',
    root,
    '--env-file',
    profile === 'qualification' ? qualificationEnvFile : permanentEnvFile,
    '-f',
    `${root}compose.yaml`,
  ];
  if (profile === 'qualification')
    args.push('-f', `${root}apps/api/tests/support/compose.qualification-persistent.yaml`);
  args.push('-p', profile === 'qualification' ? 'bunny-talks-3c2-qualification' : 'bunny-talks');
  return args;
}

function assertPortAvailable(port) {
  return new Promise((resolve, reject) => {
    const probe = createServer();
    probe.once('error', () => reject(new Error('Qualification port is unavailable')));
    probe.listen(port, '127.0.0.1', () =>
      probe.close((error) => (error ? reject(error) : resolve())),
    );
  });
}

export function effectiveEnvironment(fileContent, shell, profile = 'permanent') {
  const file = parseEnv(fileContent);
  if (profile === 'qualification') {
    for (const key of [...composeKeys, 'DATABASE_URL', 'TEST_DATABASE_URL']) {
      if (shell[key] !== undefined && shell[key] !== file[key])
        throw new Error('Conflicting inherited qualification environment value');
    }
    return { ...shell, ...file };
  }
  return { ...file, ...shell };
}

export function validateConfiguration(env, profile = 'permanent') {
  const port = profile === 'qualification' ? '15433' : '15432';
  const fail = () => {
    throw new Error('Configuration PostgreSQL locale invalide');
  };
  if (env.POSTGRES_USER !== 'bunny_admin' || env.POSTGRES_DB !== 'postgres') fail();
  const passwords = [env.POSTGRES_PASSWORD, env.BUNNY_DEV_PASSWORD, env.BUNNY_TEST_PASSWORD];
  if (
    passwords.some(
      (value) =>
        typeof value !== 'string' || [...value].length < 16 || value.startsWith('replace_with_'),
    ) ||
    new Set(passwords).size !== 3
  )
    fail();
  let dev;
  let test;
  try {
    if (typeof env.DATABASE_URL !== 'string' || /[?#]/.test(env.DATABASE_URL)) fail();
    dev = validateLocalMigrationUrl(env.DATABASE_URL, profile);
    if (typeof env.TEST_DATABASE_URL !== 'string' || /[?#]/.test(env.TEST_DATABASE_URL)) fail();
    test = new URL(env.TEST_DATABASE_URL);
    if (
      !['postgres:', 'postgresql:'].includes(test.protocol) ||
      !['localhost', '127.0.0.1', '[::1]'].includes(test.hostname) ||
      test.port !== port ||
      test.username !== 'bunny_test' ||
      test.pathname !== '/bunny_talks_test' ||
      !test.password ||
      test.search ||
      test.hash
    )
      fail();
    if (
      decodeURIComponent(dev.password) !== env.BUNNY_DEV_PASSWORD ||
      decodeURIComponent(test.password) !== env.BUNNY_TEST_PASSWORD
    )
      fail();
  } catch {
    fail();
  }
  return { dev, test };
}

export function validateComposeConfiguration(env, config, profile = 'permanent') {
  const qualification = profile === 'qualification';
  const project = qualification ? 'bunny-talks-3c2-qualification' : 'bunny-talks';
  const volume = qualification
    ? 'bunny-talks-3c2-qualification-data'
    : 'bunny-talks_bunny_postgres_data';
  const port = qualification ? '15433' : '15432';
  const fail = () => {
    throw new Error('Configuration Docker Compose incohérente');
  };
  const service = config?.services?.postgres;
  if (
    config?.name !== project ||
    service?.image !== 'postgres:18.7' ||
    config?.volumes?.bunny_postgres_data?.name !== volume ||
    (qualification && service.labels?.['bunny-talks.profile'] !== 'qualification')
  )
    fail();
  // Compose config serializes literal dollar signs as $$ for safe re-interpolation.
  const mismatch = composeKeys.find((key) => {
    const value = service.environment?.[key];
    return typeof value !== 'string' || value.replaceAll('$$', '$') !== env[key];
  });
  if (mismatch) throw new Error(`Configuration Docker Compose incohérente : ${mismatch}`);
  const ports = service.ports;
  if (
    !Array.isArray(ports) ||
    ports.length !== 1 ||
    ports[0].host_ip !== '127.0.0.1' ||
    String(ports[0].published) !== port ||
    Number(ports[0].target) !== 5432 ||
    ports[0].protocol !== 'tcp'
  )
    fail();
  const mounts = service.volumes;
  if (
    !Array.isArray(mounts) ||
    mounts.filter((mount) => mount.target === '/var/lib/postgresql').length !== 1 ||
    !mounts.some(
      (mount) =>
        mount.type === 'volume' &&
        mount.source === 'bunny_postgres_data' &&
        mount.target === '/var/lib/postgresql' &&
        !mount.read_only,
    ) ||
    !Array.isArray(service.healthcheck?.test) ||
    service.healthcheck.test.length === 0 ||
    service.healthcheck.disable
  )
    fail();
}

export async function startLocalDatabase(
  env,
  { compose, authenticate, preflight, postflight },
  profile = 'permanent',
) {
  const qualification = profile === 'qualification';
  const urls = validateConfiguration(env, profile);
  const fixed = Object.fromEntries(composeKeys.map((key) => [key, env[key]]));
  let resolved;
  try {
    resolved = JSON.parse(compose(['config', '--format', 'json'], fixed, profile));
  } catch {
    throw new Error('Impossible de vérifier la configuration Docker Compose');
  }
  validateComposeConfiguration(env, resolved, profile);
  if (profile === 'qualification' && preflight) await preflight();
  try {
    compose(['up', '-d', '--wait', '--wait-timeout', '60', 'postgres'], fixed, profile);
  } catch {
    throw new Error('Échec du démarrage ou du healthcheck PostgreSQL');
  }
  if (qualification && postflight) await postflight();
  const endpoints = [
    {
      user: 'bunny_admin',
      database: 'postgres',
      host: '127.0.0.1',
      password: env.POSTGRES_PASSWORD,
    },
    {
      user: 'bunny_dev',
      database: 'bunny_talks',
      host: urls.dev.hostname.replace(/^\[|\]$/g, ''),
      password: env.BUNNY_DEV_PASSWORD,
    },
    {
      user: 'bunny_test',
      database: 'bunny_talks_test',
      host: urls.test.hostname.replace(/^\[|\]$/g, ''),
      password: env.BUNNY_TEST_PASSWORD,
    },
  ];
  for (const endpoint of endpoints) {
    try {
      await authenticate({ ...endpoint, port: qualification ? 15433 : 15432 });
    } catch {
      throw new Error(
        `Connexion PostgreSQL impossible pour ${endpoint.user} ; un mot de passe enregistré dans le volume existant peut différer de la configuration actuelle`,
      );
    }
  }
}

async function main() {
  const shell = { ...process.env };
  const options = process.argv.slice(2);
  if (options.some((value) => value !== '--qualification') || options.length > 1)
    throw new Error('Unsupported database profile');
  const profile = options.includes('--qualification') ? 'qualification' : 'permanent';
  if (profile === 'qualification' && !shell.BUNNY_API_ENV_FILE)
    throw new Error('Qualification requires an explicitly selected environment file');
  if (profile === 'permanent' && shell.BUNNY_API_ENV_FILE)
    throw new Error('An explicitly selected environment file requires --qualification');
  loadLocalEnv();
  const envFile = profile === 'qualification' ? qualificationEnvFile : permanentEnvFile;
  const env = effectiveEnvironment(readFileSync(envFile, 'utf8'), shell, profile);
  await startLocalDatabase(
    env,
    {
      compose(args, fixed = {}, selectedProfile = profile) {
        return execFileSync('docker', [...composeArgsFor(selectedProfile), ...args], {
          cwd: root,
          env: { ...shell, ...fixed },
          encoding: 'utf8',
          stdio: 'pipe',
          timeout: 90000,
        });
      },
      async preflight() {
        const prefix = composeArgsFor('qualification');
        const ids = execFileSync('docker', [...prefix, 'ps', '--all', '--quiet', 'postgres'], {
          cwd: root,
          env: { ...shell, ...Object.fromEntries(composeKeys.map((key) => [key, env[key]])) },
          encoding: 'utf8',
          stdio: 'pipe',
          timeout: 15000,
        })
          .trim()
          .split(/\s+/)
          .filter(Boolean);
        if (ids.length > 1) throw new Error('Qualification container identity mismatch');
        let container;
        if (ids.length === 1) {
          container = JSON.parse(
            execFileSync('docker', ['inspect', ids[0]], {
              encoding: 'utf8',
              stdio: 'pipe',
              timeout: 15000,
            }),
          )[0];
          validateQualificationContainer(container);
        }
        try {
          const volume = JSON.parse(
            execFileSync('docker', ['volume', 'inspect', 'bunny-talks-3c2-qualification-data'], {
              encoding: 'utf8',
              stdio: 'pipe',
              timeout: 15000,
            }),
          )[0];
          validateQualificationVolume(volume);
        } catch (error) {
          if (!String(error?.stderr ?? '').includes('no such volume')) throw error;
        }
        if (!container?.State?.Running) await assertPortAvailable(15433);
      },
      async postflight() {
        const prefix = composeArgsFor('qualification');
        const ids = execFileSync('docker', [...prefix, 'ps', '--quiet', 'postgres'], {
          cwd: root,
          env: { ...shell, ...Object.fromEntries(composeKeys.map((key) => [key, env[key]])) },
          encoding: 'utf8',
          stdio: 'pipe',
          timeout: 15000,
        })
          .trim()
          .split(/\s+/)
          .filter(Boolean);
        if (ids.length !== 1) throw new Error('Qualification container identity mismatch');
        const container = JSON.parse(
          execFileSync('docker', ['inspect', ids[0]], {
            encoding: 'utf8',
            stdio: 'pipe',
            timeout: 15000,
          }),
        )[0];
        validateQualificationContainer(container, { requireRunning: true });
        const volume = JSON.parse(
          execFileSync('docker', ['volume', 'inspect', 'bunny-talks-3c2-qualification-data'], {
            encoding: 'utf8',
            stdio: 'pipe',
            timeout: 15000,
          }),
        )[0];
        validateQualificationVolume(volume);
      },
      async authenticate(config) {
        const client = new pg.Client({ ...config, connectionTimeoutMillis: 3000 });
        try {
          await client.connect();
          if (profile === 'qualification') {
            const { rows } = await client.query(
              `SELECT current_user AS role, session_user AS session_role,
          current_database() AS database, current_setting('server_version') AS version,
          r.rolsuper, r.rolcreatedb, r.rolcreaterole, r.rolreplication, r.rolbypassrls,
          EXISTS (SELECT 1 FROM pg_auth_members WHERE member = r.oid) AS member,
          has_database_privilege(current_user, $1, 'CONNECT') AS other_database_access
          FROM pg_roles r WHERE r.rolname = current_user`,
              [config.user === 'bunny_dev' ? 'bunny_talks_test' : 'bunny_talks'],
            );
            const row = rows[0];
            const admin = config.user === 'bunny_admin';
            if (
              row?.role !== config.user ||
              row.session_role !== config.user ||
              row.database !== config.database ||
              !/^18\.7(?:\s|$)/.test(row.version) ||
              (admin
                ? !row.rolsuper
                : row.rolsuper ||
                  row.rolcreatedb ||
                  row.rolcreaterole ||
                  row.rolreplication ||
                  row.rolbypassrls ||
                  row.member ||
                  row.other_database_access)
            )
              throw new Error('PostgreSQL identity or ACL mismatch');
          } else {
            await client.query('SELECT 1');
          }
        } finally {
          await client.end().catch(() => {});
        }
      },
    },
    profile,
  );
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    await main();
    process.stdout.write(
      'PostgreSQL prêt : authentifications administrateur, développement et test vérifiées.\n',
    );
  } catch (error) {
    const allowed = [
      'Configuration PostgreSQL locale invalide',
      'Configuration Docker Compose incohérente',
      'Impossible de vérifier la configuration Docker Compose',
      'Échec du démarrage ou du healthcheck PostgreSQL',
    ];
    const message =
      allowed.includes(error?.message) ||
      composeKeys.some(
        (key) => error?.message === `Configuration Docker Compose incohérente : ${key}`,
      ) ||
      /^Connexion PostgreSQL impossible pour bunny_(admin|dev|test) ; un mot de passe enregistré dans le volume existant peut différer de la configuration actuelle$/.test(
        error?.message ?? '',
      )
        ? error.message
        : 'Impossible de lire la configuration PostgreSQL locale';
    process.stderr.write(`${message}\n`);
    process.exitCode = 1;
  }
}
