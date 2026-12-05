import { execFile } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { lstatSync, mkdirSync, readFileSync, statfsSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, isAbsolute, join } from 'node:path';
import process from 'node:process';
import { promisify } from 'node:util';

import { localDockerEnvironment } from '../apps/api/scripts/qualification-postgres-guard.mjs';
import { developmentEnv, developmentIdentity } from './dev-startup.mjs';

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
  if (!isAbsolute(storage) || !lstatSync(storage).isDirectory())
    throw new Error('Invalid observability storage mount.');
  const filesystem = statfsSync(storage);
  if (
    lstatSync(storage).dev === lstatSync(dirname(storage)).dev ||
    filesystem.blocks * filesystem.bsize > 4 * gib ||
    filesystem.bavail * filesystem.bsize < 64 * 1024 ** 2
  )
    throw new Error('Observability needs its private bounded filesystem.');
}

export function developmentObservability(root) {
  const config =
    process.env.BUNNY_OBSERVABILITY_CONFIG_DIR ??
    join(homedir(), '.config/bunny-talks/observability');
  const mount =
    process.env.BUNNY_OBSERVABILITY_STORAGE_MOUNT ??
    join(homedir(), '.local/state/bunny-talks/observability');
  if (!isAbsolute(config) || !isAbsolute(mount)) throw new Error('Invalid observability paths.');
  const storage = join(mount, developmentIdentity(root));
  const feed = join(storage, 'feed');
  const file = join(root, 'observability/compose.yaml');
  const project = developmentIdentity(root) + '-observe';
  const dockerEnv = localDockerEnvironment(developmentEnv);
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
  let phase = 'unconfigured';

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
        return { id: ids[index], name, running: match[2] === 'true' };
      });
  }

  return {
    prepareFeed() {
      requireStorage(mount);
      privateDirectory(storage);
      privateDirectory(feed);
      return feed;
    },
    async prepare({ setup = false, databaseEnv, signal }) {
      signal.throwIfAborted();
      requireStorage(mount);
      privateDirectory(storage, false);
      for (const name of names) privateDirectory(join(storage, name));
      privateDirectory(config, setup);
      const randomPassword = () => randomBytes(32).toString('hex');
      credential(join(config, 'grafana-password'), setup && randomPassword);
      const makeDsn = () =>
        'postgresql://bunny_observer:' +
        randomPassword() +
        '@postgres:5432/postgres?sslmode=disable';
      const dsn = credential(join(config, 'postgres-dsn'), setup && makeDsn);
      const match =
        /^postgresql:\/\/bunny_observer:([a-f0-9]{64})@postgres:5432\/postgres\?sslmode=disable$/.exec(
          dsn,
        );
      if (!match) throw new Error('Unexpected observability database destination.');
      await owned(signal);
      if (setup) {
        const { provisionObserver } = await import('../apps/api/scripts/provision-observer.mjs');
        signal.throwIfAborted();
        await provisionObserver(databaseEnv, match[1], signal);
        await compose(['pull', '--ignore-buildable'], 180000, signal);
        await compose(['build', 'prometheus'], 180000, signal);
      }
    },
    async start(signal) {
      phase = 'starting';
      try {
        await compose(['up', '-d', '--no-build', '--pull', 'never'], 15000, signal);
        phase = 'running';
      } catch {
        phase = 'degraded (Compose startup)';
      }
    },
    async status() {
      if (phase !== 'running') return phase;
      const services = await owned();
      const down = names.filter(
        (name) => !services.some((service) => service.name === name && service.running),
      );
      if (down.length) return 'degraded (' + down.join(', ') + ')';
      privateDirectory(storage, false);
      requireStorage(mount);
      const timestamp = lstatSync(join(feed, 'api.prom'), { throwIfNoEntry: false })?.mtimeMs;
      if (!timestamp || Date.now() - timestamp > 60000) return 'degraded (API metrics stale)';
      const query = encodeURIComponent('count(up == 1) == 7 and on () (max(pg_up) == 1)');
      const { stdout } = await compose([
        'exec',
        '-T',
        'prometheus',
        'wget',
        '-qO-',
        'http://127.0.0.1:9090/api/v1/query?query=' + query,
      ]);
      return JSON.parse(stdout).data?.result?.[0]?.value?.[1] === '7'
        ? 'ready (http://127.0.0.1:13001)'
        : 'degraded (scrapes or PostgreSQL observer)';
    },
    async stop() {
      const ids = (await owned()).filter((service) => service.running).map((service) => service.id);
      if (ids.length) await docker(['stop', '-t', '5', ...ids], 10000);
    },
  };
}
