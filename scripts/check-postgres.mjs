import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { performance } from 'node:perf_hooks';
import process from 'node:process';
import { setTimeout as pause } from 'node:timers/promises';
import { pathToFileURL, URL } from 'node:url';
import { promisify } from 'node:util';

import { localDockerEnvironment } from '../apps/api/scripts/qualification-postgres-guard.mjs';
import {
  disposablePort,
  disposablePostgresImage as image,
  dockerId,
  validateDisposablePostgres,
} from '../apps/api/tests/support/qualify-local-postgres-guard.mjs';
/* global AbortController, AbortSignal */

const execute = promisify(execFile);
const volumeKey = 'bunny_postgres_data';
const qualifier = 'apps/api/tests/support/qualify-local-postgres.mjs';
const api = ['pnpm', '--filter', '@bunny-talks/api'];
// Keep native Vitest output in memory and forward only counts, paths and error classes.
const suiteReporter = String.raw`
  import { spawnSync } from 'node:child_process';
  import process from 'node:process';
  const [command, ...args] = process.argv.slice(1);
  const { status, stdout, stderr } = spawnSync(command, args, { encoding: 'utf8', stdio: ['inherit', 'pipe', 'pipe'] });
  const summaries = (stdout ?? '').match(/^ *(?:Test Files|Tests) +\d+ (?:failed|passed|skipped)(?: \| \d+ (?:failed|passed|skipped))* +\(\d+\) *$/gm) ?? [];
  for (const summary of summaries) process.stdout.write(summary.trim() + '\n');
  if (status !== 0) {
    const output = (stderr ?? '') + '\n' + (stdout ?? '');
    const failures = new Set([
      ...Array.from(output.matchAll(/^ *FAIL +((?:apps\/api\/)?tests\/[\w./-]+\.test\.(?:mjs|ts))(?= |$)/gm), ([, file]) => file),
      ...Array.from(output.matchAll(/^ *([A-Za-z]*Error): *(?:(ENOENT|EACCES|EADDRINUSE|ECONNREFUSED|P\d{4})\b)?/gm), ([, kind, code]) => code ? kind + ' ' + code : kind),
    ]);
    if (failures.size) process.stderr.write('Vitest failures: ' + [...failures].slice(0, 16).join(', ') + '\n');
  }
  process.exitCode = status ?? 1;
`;

export function postgresSuiteCommand(suite) {
  const projectNode = [process.execPath, '--input-type=module', '-e', suiteReporter, '--'];
  return [...projectNode, ...api, suite, '--reporter=minimal', '--silent'];
}

async function step(name, perform) {
  const start = performance.now();
  const result = await perform();
  process.stdout.write(`${name}: ${((performance.now() - start) / 1000).toFixed(2)} s\n`);
  return result;
}

function parseDocker(output) {
  try {
    return JSON.parse(output);
  } catch {
    throw new Error('Invalid JSON response from Docker.');
  }
}

function verifiedInitMount(source, expected) {
  if (source === expected) return true;
  // Docker Desktop reports its WSL bind alias instead of the original path.
  const alias =
    /^\/run\/desktop\/mnt\/host(\/wsl\/docker-desktop-bind-mounts\/[a-zA-Z0-9_.-]+\/[a-f0-9]{64})$/u.exec(
      source,
    );
  if (!alias) return false;
  const mounted = statSync(`/mnt${alias[1]}`, { bigint: true, throwIfNoEntry: false });
  const local = statSync(expected, { bigint: true });
  return mounted?.dev === local.dev && mounted.ino === local.ino;
}

function validateCompose(model, project, initPath, credentials) {
  const service = model.services?.postgres;
  const [port] = service?.ports ?? [];
  const [data, init] = service?.volumes ?? [];
  assert.ok(
    model.name === project &&
      Object.keys(model.services ?? {}).length === 1 &&
      service?.image === image &&
      service.restart === 'no' &&
      service.labels?.bunny45a === 'temporary' &&
      !service.build &&
      !service.privileged &&
      !service.network_mode &&
      service.ports.length === 1 &&
      port.target === 5432 &&
      port.protocol === 'tcp' &&
      port.host_ip === '127.0.0.1' &&
      !port.published &&
      service.volumes.length === 2 &&
      data.type === 'volume' &&
      data.source === volumeKey &&
      data.target === '/var/lib/postgresql' &&
      !data.read_only &&
      !data.volume?.subpath &&
      init.type === 'bind' &&
      init.source === initPath &&
      init.target === '/docker-entrypoint-initdb.d' &&
      init.read_only === true &&
      Object.keys(model.volumes ?? {}).length === 1 &&
      model.volumes[volumeKey]?.name === `${project}-data` &&
      !model.volumes[volumeKey].external &&
      !model.volumes[volumeKey].driver_opts &&
      Object.keys(model.networks ?? {}).length === 1 &&
      model.networks.default?.name === `${project}_default` &&
      !model.networks.default.external &&
      Object.keys(service.environment ?? {}).length === Object.keys(credentials).length &&
      Object.entries(credentials).every(([key, value]) => service.environment?.[key] === value),
    'Unexpected disposable Compose configuration',
  );
}

export async function withPostgresCampaign(campaign, signal, run, inherited = process.env) {
  const project = `bunny45a-${randomUUID().replaceAll('-', '')}`;
  const volumeName = `${project}-data`;
  const networkName = `${project}_default`;
  const initPath = join(campaign.cwd, 'apps/api/prisma/local-init');
  const credentials = {
    POSTGRES_USER: 'bunny_admin',
    POSTGRES_DB: 'postgres',
    POSTGRES_PASSWORD: randomBytes(24).toString('hex'),
    BUNNY_DEV_PASSWORD: randomBytes(24).toString('hex'),
    BUNNY_TEST_PASSWORD: randomBytes(24).toString('hex'),
  };
  const dockerEnv = localDockerEnvironment(inherited);
  const envFile = join(campaign.directory, 'postgres.env');
  writeFileSync(
    envFile,
    Object.entries({ ...credentials, BUNNY_POSTGRES_CAMPAIGN: project })
      .map(([key, value]) => `${key}=${value}\n`)
      .join(''),
    { mode: 0o600, flag: 'wx' },
  );
  const compose = [
    'compose',
    '--env-file',
    envFile,
    '-p',
    project,
    '-f',
    'compose.yaml',
    '-f',
    'apps/api/tests/support/compose.qualification.yaml',
  ];
  let unconfirmedMutation;
  let attemptedCreate = false;
  let resources;
  let failure;
  const diagnostic = join(campaign.directory, 'postgres-diagnostic.json');
  const record = (reason) =>
    writeFileSync(
      diagnostic,
      JSON.stringify(
        {
          project,
          volumeName,
          networkName,
          resources,
          reason,
          failure: failure?.message,
        },
        null,
        2,
      ) + '\n',
      { mode: 0o600 },
    );

  async function docker(args, { cleanup = false, mutation = false, timeout = 10000 } = {}) {
    if (!cleanup) signal.throwIfAborted();
    const operation = args[0] === 'compose' ? `compose ${args[compose.length]}` : args[0];
    try {
      const { stdout } = await execute('docker', args, {
        cwd: campaign.cwd,
        env: dockerEnv,
        encoding: 'utf8',
        timeout,
        signal: cleanup ? undefined : signal,
      });
      return stdout.trim();
    } catch (error) {
      const failure = new Error(
        mutation ? `Unconfirmed Docker response for ${operation}` : `Docker ${operation} failed.`,
        { cause: error },
      );
      if (mutation) unconfirmedMutation = failure;
      throw failure;
    }
  }

  async function inspect(kind, id, options) {
    const objects = parseDocker(await docker([kind, 'inspect', id], options));
    assert.ok(
      Array.isArray(objects) && objects.length === 1,
      'Expected one inspected Docker resource',
    );
    return objects[0];
  }

  const projectLabel = `label=com.docker.compose.project=${project}`;
  async function assertUnusedNames() {
    const inventories = await Promise.all([
      docker(['ps', '-aq', '--filter', projectLabel]),
      docker(['ps', '-aq', '--filter', `name=^/${project}-postgres-1$`]),
      docker(['volume', 'ls', '-q', '--filter', projectLabel]),
      docker(['volume', 'ls', '-q', '--filter', `name=^${volumeName}$`]),
      docker(['network', 'ls', '-q', '--filter', projectLabel]),
      docker(['network', 'ls', '-q', '--filter', `name=^${networkName}$`]),
    ]);
    assert.ok(
      inventories.every((list) => !list),
      'Disposable PostgreSQL resource collision',
    );
  }

  function verifyContainer(container) {
    validateDisposablePostgres(container, { campaign: project, running: false });
    const binds = container.Mounts.filter(({ Type }) => Type === 'bind');
    const hostPorts = container.HostConfig.PortBindings?.['5432/tcp'];
    assert.ok(
      container.HostConfig.RestartPolicy.Name === 'no' &&
        !container.HostConfig.Privileged &&
        Object.keys(container.HostConfig.PortBindings ?? {}).length === 1 &&
        hostPorts?.length === 1 &&
        hostPorts[0].HostIp === '127.0.0.1' &&
        ['', '0'].includes(hostPorts[0].HostPort) &&
        container.Mounts.length === 2 &&
        binds.length === 1 &&
        verifiedInitMount(binds[0].Source, initPath) &&
        binds[0].Destination === '/docker-entrypoint-initdb.d' &&
        binds[0].RW === false &&
        Object.entries(credentials).every(([key, value]) =>
          container.Config.Env?.includes(`${key}=${value}`),
        ),
      'Unexpected disposable PostgreSQL container bindings',
    );
  }

  async function identities(id, options) {
    const [container, volume, network] = await Promise.all([
      inspect('container', id, options),
      inspect('volume', volumeName, options),
      inspect('network', networkName, options),
    ]);
    verifyContainer(container);
    assert.ok(
      container.Id === id &&
        volume.Driver === 'local' &&
        volume.Name === volumeName &&
        volume.Labels?.['com.docker.compose.project'] === project &&
        volume.Labels?.['com.docker.compose.volume'] === volumeKey &&
        Object.keys(volume.Options ?? {}).length === 0 &&
        volume.CreatedAt &&
        network.Name === networkName &&
        dockerId.test(network.Id) &&
        network.Driver === 'bridge' &&
        network.Labels?.['com.docker.compose.project'] === project &&
        network.Labels?.['com.docker.compose.network'] === 'default' &&
        Object.keys(network.Containers ?? {}).every((member) => member === id),
      'Disposable PostgreSQL identity changed',
    );
    return { container, id, volumeCreated: volume.CreatedAt, networkId: network.Id };
  }

  async function verifyStillOwned(options) {
    const actual = await identities(resources.id, options);
    assert.ok(
      actual.container.Image === resources.imageId &&
        actual.volumeCreated === resources.volumeCreated &&
        actual.networkId === resources.networkId,
      'Disposable PostgreSQL resource was replaced',
    );
    return actual.container;
  }

  try {
    await assertUnusedNames();
    const imageId = await docker(['image', 'inspect', '--format', '{{.Id}}', image]);
    assert.match(imageId, /^sha256:[a-f0-9]{64}$/u);
    validateCompose(
      parseDocker(await docker([...compose, 'config', '--format', 'json'])),
      project,
      initPath,
      credentials,
    );
    await step('PostgreSQL start', async () => {
      record('Create requested');
      attemptedCreate = true;
      await docker(
        [...compose, 'create', '--no-recreate', '--no-build', '--pull', 'never', 'postgres'],
        { mutation: true, timeout: 30000 },
      );
      const id = await docker([...compose, 'ps', '-aq', 'postgres']);
      assert.match(id, dockerId);
      const created = await identities(id);
      assert.ok(
        created.container.Image === imageId && created.container.State.Status === 'created',
        'Expected a new disposable PostgreSQL container from the local image',
      );
      resources = {
        id,
        imageId,
        volumeCreated: created.volumeCreated,
        networkId: created.networkId,
      };
      record('Container identity confirmed');
      await docker(['start', id], { mutation: true, timeout: 20000 });
      const deadline = Date.now() + 60000;
      let actual;
      do {
        actual = await verifyStillOwned();
        assert.ok(
          actual.State.Running && actual.State.Health?.Status !== 'unhealthy',
          'Disposable PostgreSQL did not remain healthy',
        );
        if (actual.State.Health?.Status === 'healthy') break;
        await pause(500, undefined, { signal });
      } while (Date.now() < deadline);
      assert.equal(
        actual.State.Health?.Status,
        'healthy',
        'Disposable PostgreSQL health check expired',
      );
      resources.port = disposablePort(actual, true);
    });

    const url = (role, password, database) => {
      const result = new URL(`postgresql://127.0.0.1:${resources.port}/${database}`);
      result.username = role;
      result.password = password;
      return result.href;
    };
    await run({
      project,
      port: resources.port,
      volume: volumeName,
      urls: {
        admin: url('bunny_admin', credentials.POSTGRES_PASSWORD, 'postgres'),
        dev: url('bunny_dev', credentials.BUNNY_DEV_PASSWORD, 'bunny_talks'),
        test: url('bunny_test', credentials.BUNNY_TEST_PASSWORD, 'bunny_talks_test'),
      },
      verify: async () => {
        const actual = await verifyStillOwned();
        assert.ok(
          actual.State.Running &&
            actual.State.Health?.Status === 'healthy' &&
            disposablePort(actual, true) === resources.port,
          'Disposable PostgreSQL publication changed',
        );
      },
      id: resources.id,
    });
  } catch (error) {
    failure = error;
  }
  try {
    if (attemptedCreate) {
      if (campaign.retain) throw failure;
      if (unconfirmedMutation) throw unconfirmedMutation;
      if (!resources) throw new Error('Created Docker resource identity could not be confirmed');
      const options = { cleanup: true, mutation: true };
      const actual = await verifyStillOwned(options);
      if (actual.State.Running) await docker(['stop', '--time', '5', resources.id], options);
      assert.equal((await verifyStillOwned(options)).State.Running, false);
      await docker(['rm', resources.id], options);
      assert.equal(await docker(['ps', '-aq', '--filter', `volume=${volumeName}`], options), '');
      const volume = await inspect('volume', volumeName, options);
      assert.ok(
        volume.CreatedAt === resources.volumeCreated &&
          volume.Labels?.['com.docker.compose.project'] === project,
      );
      await docker(['volume', 'rm', volumeName], options);
      const network = await inspect('network', resources.networkId, options);
      assert.ok(
        network.Id === resources.networkId &&
          network.Labels?.['com.docker.compose.project'] === project &&
          Object.keys(network.Containers ?? {}).length === 0,
      );
      await docker(['network', 'rm', resources.networkId], options);
      process.stdout.write(`Removed disposable PostgreSQL campaign ${project}.\n`);
    }
  } catch (error) {
    campaign.retain = true;
    record(error.message);
    throw new Error(`PostgreSQL cleanup needs inspection for ${project}. See ${diagnostic}.`, {
      cause: error,
    });
  }
  if (failure) throw failure;
}

export async function checkPostgres(campaign, signal, runCommand, inherited = process.env) {
  const { HOME, PATH, LANG } = inherited;
  const base = { HOME, PATH, LANG, CI: 'true', NO_COLOR: '1' };
  await withPostgresCampaign(
    campaign,
    signal,
    async ({ urls, project, id, verify }) => {
      const sql = (mode) => [process.execPath, qualifier, id, mode, project];
      const dev = { DATABASE_URL: urls.dev };
      const test = { TEST_DATABASE_URL: urls.test };
      const checks = { ...base, ...dev, ...test, BUNNY_POSTGRES_ADMIN_URL: urls.admin };
      const phase = async (label, command, env) => {
        await verify();
        signal.throwIfAborted();
        await step(label, () => runCommand(label, command, env));
      };
      await phase('Read-only preflight', sql('preflight'), checks);
      await phase('Development migrations', [...api, 'exec', 'prisma', 'migrate', 'deploy'], {
        ...base,
        ...dev,
        CHECKPOINT_DISABLE: '1',
      });
      await phase('SQL qualifier', sql('qualify'), base);
      await phase('Permissions after qualifier', sql('ready'), checks);
      await phase('Persistence suites', postgresSuiteCommand('test:persistence'), {
        ...base,
        ...test,
      });
      await phase('HTTP suites', postgresSuiteCommand('test:http'), {
        ...base,
        ...test,
      });
      await phase('Final SQL checks', sql('final'), checks);
      signal.throwIfAborted();
    },
    inherited,
  );
}

async function runPhase(campaign, signal, label, [file, ...args], env) {
  // On Linux detached gives this phase its own process group. Its members can
  // outlive the immediate child, even when that child reports success.
  const child = spawn(file, args, { cwd: campaign.cwd, env, stdio: 'inherit', detached: true });
  const deadline = AbortSignal.any([signal, AbortSignal.timeout(240000)]);
  let code;
  try {
    [code] = await once(child, 'close', { signal: deadline });
  } catch {
    if (!deadline.aborted) throw new Error(`${label} could not start.`);
  }

  const send = (name) => {
    if (!child.pid) return false;
    try {
      return process.kill(-child.pid, name);
    } catch (error) {
      if (error.code === 'ESRCH') return false;
      throw error;
    }
  };
  let remaining;
  try {
    remaining = send(0);
    for (const termination of ['SIGTERM', 'SIGKILL']) {
      if (!send(termination)) break;
      const end = performance.now() + 2000;
      while (performance.now() < end && send(0)) await pause(50);
    }
    if (send(0)) throw new Error('Process group is still present.');
  } catch {
    campaign.retain = true;
    child.unref();
    throw new Error(`${label}: process group could not be confirmed stopped.`);
  }

  signal.throwIfAborted();
  if (deadline.aborted) throw new Error(`${label} exceeded its deadline.`);
  if (remaining) throw new Error(`${label} left processes in its group.`);
  if (code !== 0) throw new Error(`${label} failed.`);
}

async function main() {
  const stop = new AbortController();
  const interrupt = () => stop.abort();
  process.on('SIGINT', interrupt);
  process.on('SIGTERM', interrupt);
  const campaign = {
    cwd: process.cwd(),
    directory: mkdtempSync(join(tmpdir(), 'bunny-postgres-')),
  };
  try {
    await checkPostgres(campaign, stop.signal, (label, command, env) =>
      runPhase(campaign, stop.signal, label, command, env),
    );
  } finally {
    if (campaign.retain) rmSync(join(campaign.directory, 'postgres.env'), { force: true });
    else rmSync(campaign.directory, { recursive: true, force: true });
    process.removeListener('SIGINT', interrupt);
    process.removeListener('SIGTERM', interrupt);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    await main();
  } catch (error) {
    process.stderr.write(`${error.message}\n`);
    process.exitCode = 1;
  }
}
