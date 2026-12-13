import { execFile } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { lstatSync, mkdirSync, readFileSync, statfsSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, isAbsolute, join } from 'node:path';
import process from 'node:process';
import { fileURLToPath, pathToFileURL, URL } from 'node:url';
import { promisify } from 'node:util';

import { readDatabaseEnvironment, validateConfiguration } from '../apps/api/scripts/db-up.mjs';
import { selectedLocalEnvPath } from '../apps/api/scripts/local-env.mjs';
import { localDockerEnvironment } from '../apps/api/scripts/qualification-postgres-guard.mjs';

/* global AbortController */

const execute = promisify(execFile);
const names = ['alloy', 'grafana', 'loki', 'prometheus'];
const gib = 1024 ** 3;
const uid = process.getuid();
const gid = process.getgid();

function privateDirectory(path, create = true) {
  if (create) mkdirSync(path, { mode: 0o700, recursive: true });
  const metadata = lstatSync(path);
  if (!metadata.isDirectory() || metadata.uid !== uid || metadata.mode & 0o077)
    throw new Error('Unsafe observability directory.');
}

function credential(path, create) {
  if (create && !lstatSync(path, { throwIfNoEntry: false }))
    writeFileSync(path, create(), { mode: 0o600, flag: 'wx', flush: true });
  const stat = lstatSync(path);
  if (!stat.isFile() || stat.uid !== uid || stat.mode & 0o077 || stat.size > 256)
    throw new Error('Unsafe observability credential file.');
  return readFileSync(path, 'utf8').trim();
}

function requireStorage(storage) {
  if (!lstatSync(storage).isDirectory()) throw new Error('Invalid observability storage mount.');
  const filesystem = statfsSync(storage);
  if (
    lstatSync(storage).dev === lstatSync(dirname(storage)).dev ||
    filesystem.blocks * filesystem.bsize > 4 * gib ||
    filesystem.bavail * filesystem.bsize < 64 * 1024 ** 2
  )
    throw new Error('Observability needs its private bounded filesystem.');
}

export function observability() {
  const root = fileURLToPath(new URL('../', import.meta.url));
  const checkout = createHash('sha256').update(root).digest('hex').slice(0, 16);
  const identity = `bunny-dev-${uid}-${checkout}`;
  const config =
    process.env.BUNNY_OBSERVABILITY_CONFIG_DIR ??
    join(homedir(), '.config/bunny-talks/observability');
  const mount =
    process.env.BUNNY_OBSERVABILITY_STORAGE_MOUNT ??
    join(homedir(), '.local/state/bunny-talks/observability');
  if (!isAbsolute(config) || !isAbsolute(mount)) throw new Error('Invalid observability paths.');
  const storage = join(mount, identity);
  const feed = join(storage, 'feed');
  const file = join(root, 'observability/compose.yaml');
  const project = identity + '-observe';
  const dockerEnv = localDockerEnvironment(process.env);
  const env = {
    ...dockerEnv,
    BUNNY_OBSERVE_UID: String(uid),
    BUNNY_OBSERVE_GID: String(gid),
    BUNNY_OBSERVE_CONFIG: config,
    BUNNY_OBSERVE_STORAGE: storage,
    BUNNY_OBSERVE_FEED: feed,
  };
  const docker = (args, timeout = 1500, signal) =>
    execute('docker', args, { env, timeout, signal });
  const compose = (args, timeout, signal) =>
    docker(
      ['compose', '--env-file', '/dev/null', '-p', project, '-f', file, ...args],
      timeout,
      signal,
    );
  async function owned(signal) {
    // Match our checkout's Compose file as well as the project name and exact service set.
    const { stdout } = await docker(
      ['ps', '-aq', '--filter', 'label=com.docker.compose.project=' + project],
      undefined,
      signal,
    );
    const ids = stdout.trim().split(/\s+/).filter(Boolean);
    if (!ids.length) return [];
    if (!ids.every((id) => /^[a-f0-9]{12,64}$/.test(id)) || ids.length > names.length)
      throw new Error('Unexpected observability project resources.');
    const { stdout: records } = await docker(
      ['inspect', '--format', '{{json .Config.Labels}} {{json .State.Running}}', ...ids],
      undefined,
      signal,
    );
    const unique = new Set();
    return records
      .trim()
      .split('\n')
      .map((line, index) => {
        const match = /^(\{.*\}) (true|false)$/.exec(line);
        const labels = match && JSON.parse(match[1]);
        const name = labels?.['com.docker.compose.service'];
        if (
          labels?.['com.docker.compose.project'] !== project ||
          labels?.['com.docker.compose.project.config_files'] !== file ||
          !names.includes(name) ||
          unique.has(name)
        )
          throw new Error('Unexpected observability container ownership.');
        unique.add(name);
        return { id: ids[index], running: match[2] === 'true' };
      });
  }

  function feedDirectory() {
    requireStorage(mount);
    privateDirectory(storage);
    privateDirectory(feed);
    return feed;
  }

  return {
    feed: feedDirectory,
    async run(command, signal) {
      if (command === 'stop') {
        const ids = (await owned(signal)).filter(({ running }) => running).map(({ id }) => id);
        if (ids.length) await docker(['stop', '-t', '5', ...ids], 10000, signal);
        return;
      }
      if (command === 'ps') {
        const result = await compose(['ps'], 5000, signal);
        process.stdout.write(result.stdout);
        return;
      }
      feedDirectory();
      for (const name of names) privateDirectory(join(storage, name));
      const setup = command === 'setup';
      privateDirectory(config, setup);
      const randomPassword = () => randomBytes(32).toString('hex');
      credential(join(config, 'grafana-password'), setup && randomPassword);
      const dsn = credential(
        join(config, 'postgres-dsn'),
        setup &&
          (() =>
            `postgresql://bunny_observer:${randomPassword()}@postgres:5432/postgres?sslmode=disable`),
      );
      const match =
        /^postgresql:\/\/bunny_observer:([a-f0-9]{64})@postgres:5432\/postgres\?sslmode=disable$/.exec(
          dsn,
        );
      if (!match) throw new Error('Unexpected observability database destination.');
      await owned(signal);

      if (setup) {
        const env = readDatabaseEnvironment(selectedLocalEnvPath({}), {}, 'permanent');
        validateConfiguration(env);
        const { provisionObserver } = await import('../apps/api/scripts/provision-observer.mjs');
        await provisionObserver(env, match[1], signal);
        await compose(['pull', '--ignore-buildable'], 180000, signal);
        await compose(['build', 'prometheus'], 180000, signal);
      } else {
        const result = await compose(['up', '-d', '--no-build', '--pull', 'never'], 15000, signal);
        process.stderr.write(result.stderr);
      }
    },
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [command, ...extra] = process.argv.slice(2);
  try {
    if (extra.length || !['setup', 'up', 'ps', 'stop'].includes(command))
      throw new Error('Usage: pnpm dev:observe {setup|up|ps|stop}');
    const stop = new AbortController();
    const interrupt = () => stop.abort();
    process.once('SIGINT', interrupt);
    process.once('SIGTERM', interrupt);
    try {
      await observability().run(command, stop.signal);
    } finally {
      process.removeListener('SIGINT', interrupt);
      process.removeListener('SIGTERM', interrupt);
    }
  } catch (error) {
    // Compose errors can include the environment or configured paths.
    process.stderr.write(
      (error.code
        ? 'Observability command failed. Check Docker and local configuration.'
        : error.message) + '\n',
    );
    process.exitCode = 1;
  }
}
