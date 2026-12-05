import { execFile, spawn } from 'node:child_process';
import { once } from 'node:events';
import { lstatSync, readFileSync, rmSync } from 'node:fs';
import { request as httpRequest } from 'node:http';
import { request as httpsRequest } from 'node:https';
import { createServer } from 'node:net';
import { join } from 'node:path';
import process from 'node:process';
import { setTimeout as delay } from 'node:timers/promises';
import { connect as connectTls } from 'node:tls';
import { fileURLToPath, pathToFileURL, URL } from 'node:url';

/* global AbortController, AbortSignal */
import { promisify } from 'node:util';
import {
  inspectLocalDatabase,
  readDatabaseEnvironment,
  validateConfiguration,
} from '../apps/api/scripts/db-up.mjs';
import { developmentObservability } from './dev-observability.mjs';
import { openDevelopmentWorkspace } from './dev-workspace.mjs';
import {
  closeGroup,
  controlDirectory,
  developmentEnv as inherited,
  developmentIdentity,
  hasOwnedListener,
  listeners,
  metroPorts,
  openControl,
  watchSupervisor,
} from './dev-startup.mjs';
import { qualificationEnvFile, selectedLocalEnvPath } from '../apps/api/scripts/local-env.mjs';
import { localDockerEnvironment } from '../apps/api/scripts/qualification-postgres-guard.mjs';
import { checkQualificationTls } from '../apps/api/scripts/qualification-tls.mjs';

const execute = promisify(execFile);
const root = fileURLToPath(new URL('../', import.meta.url));
const api = join(root, 'apps/api');
const mobile = join(root, 'apps/mobile');
const host = '127.0.0.1';
const uid = process.getuid();
const identity = developmentIdentity(root);
const dockerEnv = localDockerEnvironment(inherited);
const metroPort = metroPorts.standard;
const smtpPort = 2465;
const inboxPort = 8025;
const protectedPorts = new Set([
  15432,
  15433,
  30443,
  ...Object.values(metroPorts),
  smtpPort,
  inboxPort,
]);
function parseCommand([command, option, ...extra]) {
  const valid =
    option === undefined ||
    option === '--qualification' ||
    (command === 'up' && ['--no-observability', '--setup-observability'].includes(option));
  if (!['up', 'status', 'down'].includes(command) || !valid || extra.length)
    throw new Error(
      'Usage: pnpm dev:{up|status|down} [--qualification], dev:up [--no-observability|--setup-observability]',
    );
  return { command, option, qualification: option === '--qualification' };
}

function configuration(qualification) {
  const profile = qualification ? 'qualification' : 'permanent';
  const file = qualification ? qualificationEnvFile : selectedLocalEnvPath({});
  const env = readDatabaseEnvironment(file, {}, profile);
  validateConfiguration(env, profile);
  if (
    !qualification &&
    Object.keys(env).some((name) =>
      /^(?:API_TLS_|BUNNY_API_|BUNNY_DEV_TELEMETRY_DIR$|NODE_EXTRA_CA_CERTS$|NODE_TLS_REJECT_UNAUTHORIZED$)/.test(
        name,
      ),
    )
  )
    throw new Error('Standard API configuration includes experimental transport settings.');
  const port = Number(env.API_PORT ?? '3000');
  if (
    (env.API_HOST ?? host) !== host ||
    (env.NODE_ENV ?? 'development') !== 'development' ||
    !/^\d+$/.test(env.API_PORT ?? '3000') ||
    (qualification ? port !== 30443 : port < 1024 || port > 65535 || protectedPorts.has(port))
  )
    throw new Error('Development API requires its own loopback address and port.');
  if (qualification) checkQualificationTls(env);
  return { env, port };
}

function probeHttp(port, route, ca, valid) {
  return new Promise((resolve) => {
    const send = ca ? httpsRequest : httpRequest;
    const request = send(
      {
        host,
        port,
        path: route,
        ca,
        rejectUnauthorized: true,
        agent: false,
        signal: AbortSignal.timeout(1500),
      },
      (response) => {
        let body = '';
        response.on('error', () => resolve(false));
        response.on('data', (chunk) => {
          if (!valid) return;
          body += chunk.toString();
          if (body.length > 1024) request.destroy();
        });
        response.on('end', () => resolve(response.statusCode === 200 && (!valid || valid(body))));
      },
    );
    request.on('error', () => resolve(false));
    request.end();
  });
}

function probeSmtp(ca) {
  return new Promise((resolve) => {
    const socket = connectTls({
      host,
      port: smtpPort,
      ca,
      minVersion: 'TLSv1.2',
      rejectUnauthorized: true,
    });
    const finish = (result) => {
      socket.destroy();
      resolve(result);
    };
    let greeting = '';
    socket.setTimeout(1000, () => finish(false));
    socket.on('error', () => finish(false));
    socket.on('end', () => finish(false));
    socket.on('data', (chunk) => {
      greeting += chunk.toString();
      if (greeting.length > 512 || greeting.includes('\n')) finish(/^220[ -]/.test(greeting));
    });
  });
}

function listen(server, address) {
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(address, () => {
      server.removeListener('error', reject);
      resolve();
    });
  });
}

function close(server) {
  return new Promise((resolve) => server.close(resolve));
}

async function supervise(profileName, qualification, controlPath, option) {
  const lock = createServer((socket) => socket.destroy());
  try {
    await listen(lock, '\0' + identity + '-' + profileName);
  } catch (error) {
    if (error.code !== 'EADDRINUSE') throw error;
    process.stdout.write('A supervisor for this profile is already starting or running.\n');
    return;
  }

  const children = [];
  const services = [];
  let startup;
  const sockets = new Set();
  const stop = new AbortController();
  let failure;
  let state = 'starting';
  let observability;
  let monitoringStartup;
  let monitoring = qualification || option === '--no-observability' ? 'disabled' : 'unconfigured';
  let monitoringStop;
  let readsOutputs = false;
  let finish;
  const finished = new Promise((resolve) => {
    finish = resolve;
  });
  const shutdown = () => stop.abort();
  const fail = (message) => {
    if (!stop.signal.aborted) {
      failure = message;
      shutdown();
    }
  };
  const control = createServer((socket) => {
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket));
    socket.on('error', () => {});
    socket.setTimeout(12000, () => socket.destroy());
    let command = '';
    socket.on('data', async (chunk) => {
      command += chunk.toString();
      if (command.length > 16) return socket.destroy();
      if (!command.endsWith('\n')) return;
      socket.pause();
      const respond = (status, ok = true) => socket.end(JSON.stringify({ status, ok }));
      try {
        if (command === 'outputs\n') {
          socket.end(JSON.stringify({ readsOutputs }));
        } else if (command === 'down\n') {
          state = 'stopping';
          shutdown();
          await finished;
          respond(
            `Supervisor stopped. PostgreSQL containers remain managed by Docker.${monitoringStop ? '\nObservability stop is unconfirmed.' : ''}`,
            !failure && !monitoringStop,
          );
        } else if (command === 'status\n') {
          if (state !== 'ready') return respond(`${profileName} supervisor: ${state}.`, false);
          const checks = await Promise.all(
            services.map(({ name, check }) =>
              check().then(
                (healthy) => ({ name, healthy }),
                () => ({ name, healthy: false }),
              ),
            ),
          );
          const observation =
            monitoring ??
            (await observability.status().catch(() => 'degraded (status unavailable)'));
          respond(
            [
              ...checks.map(({ name, healthy }) => `${name}: ${healthy ? 'ready' : 'unavailable'}`),
              `Observability: ${observation}`,
            ].join('\n'),
            checks.every(({ healthy }) => healthy),
          );
        } else socket.destroy();
      } catch {
        socket.destroy();
      }
    });
  });
  async function startService(
    name,
    path,
    args,
    cwd,
    env,
    ports,
    health,
    { pipeOutput = false } = {},
  ) {
    stop.signal.throwIfAborted();
    const child = spawn(process.execPath, ['--import', watchSupervisor, path, ...args], {
      env: { ...env, BUNNY_DEV_SUPERVISED: '1' },
      cwd,
      detached: true,
      stdio: ['ignore', pipeOutput ? 'pipe' : 'inherit', 'inherit', 'ipc'],
    });
    child.stdout?.pipe(process.stdout, { end: false });
    const done = new Promise((resolve) => {
      child.once('error', resolve);
      child.once('exit', resolve);
    });
    children.push({ child, done });
    void done.then(() => fail(`${name} stopped unexpectedly.`));
    const check = async () =>
      (await Promise.all(ports.map((port) => hasOwnedListener(port, child)))).every(Boolean) &&
      (await health());
    services.push({ name, check });
    const deadline = Date.now() + 30000;
    do {
      stop.signal.throwIfAborted();
      if (await check()) return;
      await delay(250, undefined, { signal: stop.signal });
    } while (Date.now() < deadline);
    throw new Error(`${name} did not open its owned ports and pass its health check.`);
  }
  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);
  process.once('SIGHUP', shutdown);
  try {
    const socket = lstatSync(controlPath, { throwIfNoEntry: false });
    if (socket) {
      if (!socket.isSocket() || socket.uid !== uid) throw new Error('Unsafe supervisor socket.');
      // The abstract lock serializes recovery of a stale on-disk socket.
      rmSync(controlPath);
    }
    await listen(control, controlPath);

    const { env, port } = configuration(qualification);
    for (const applicationPort of [port, ...(qualification ? [smtpPort, inboxPort] : [metroPort])])
      if ((await listeners(applicationPort)).length)
        throw new Error(`Port ${applicationPort} is in use by a process outside this supervisor.`);
    try {
      await execute('docker', ['info', '--format', '{{.ServerVersion}}'], {
        env: dockerEnv,
        timeout: 6000,
      });
    } catch {
      throw new Error(
        'Docker Desktop is not reachable on its local socket. Start it manually and check socket access.',
      );
    }

    startup = await openDevelopmentWorkspace(root, stop.signal);
    await startup.prepare(qualification ? 'api' : 'standard');
    startup.verify();

    const { readHttpConfig } = await import(
      new URL('../apps/api/dist/src/config.js', import.meta.url).href
    );
    readHttpConfig(qualification ? { ...env, BUNNY_API_PROFILE: 'qualification' } : env);
    const target = qualification ? { BUNNY_API_ENV_FILE: qualificationEnvFile } : {};
    await startup.run(
      'PostgreSQL',
      [
        process.execPath,
        join(api, 'scripts/db-up.mjs'),
        ...(qualification ? ['--qualification'] : []),
      ],
      { ...dockerEnv, ...target },
    );

    startup.verify();
    readsOutputs = true;
    const ca = qualification ? readFileSync(env.NODE_EXTRA_CA_CERTS) : undefined;
    const serviceEnv = { ...inherited, ...target };
    if (!qualification) {
      try {
        observability = developmentObservability(root);
        if (option !== '--no-observability')
          serviceEnv.BUNNY_DEV_TELEMETRY_DIR = observability.prepareFeed();
      } catch {
        monitoring =
          option === '--no-observability'
            ? 'disabled (stop unconfirmed)'
            : 'degraded (check observability setup and storage)';
      }
    }
    if (qualification) {
      // Pin these references across both starts, including Node's startup trust store.
      for (const name of ['NODE_EXTRA_CA_CERTS', 'API_TLS_KEY_FILE', 'API_TLS_CERT_FILE'])
        serviceEnv[name] = env[name];
      await startService(
        'SMTP TLS',
        join(api, 'tests/support/qualification-smtp-sink.mjs'),
        [],
        api,
        serviceEnv,
        [smtpPort, inboxPort],
        async () => (await probeSmtp(ca)) && (await probeHttp(inboxPort, '/messages')),
      );
    }
    await startService('NestJS', join(api, 'scripts/server.mjs'), [], api, serviceEnv, [port], () =>
      probeHttp(port, '/health/live', ca, (body) => {
        try {
          return JSON.parse(body).status === 'ok';
        } catch {
          return false;
        }
      }),
    );
    if (!qualification) {
      await startService(
        'Metro',
        join(mobile, 'node_modules/expo/bin/cli'),
        ['start', '--dev-client', '--port', String(metroPort), '--localhost'],
        mobile,
        { ...inherited, EXPO_OFFLINE: '1', EXPO_NO_DOTENV: '1', EXPO_NO_GIT_STATUS: '1' },
        [metroPort],
        () =>
          probeHttp(
            metroPort,
            '/status',
            undefined,
            (body) => body.trim() === 'packager-status:running',
          ),
        // Expo enables its terminal UI on a TTY, independently of Metro watch mode.
        { pipeOutput: true },
      );
    }

    startup.verify();
    await startup.close();
    startup = undefined;
    stop.signal.throwIfAborted();
    state = 'ready';
    if (serviceEnv.BUNNY_DEV_TELEMETRY_DIR) {
      monitoring = 'starting';
      monitoringStartup = observability
        .prepare({
          setup: option === '--setup-observability',
          databaseEnv: env,
          signal: stop.signal,
        })
        .then(() => observability.start(stop.signal))
        .then(() => {
          monitoring = undefined;
        })
        .catch(() => {
          monitoring = 'degraded (check observability setup and storage)';
          if (!stop.signal.aborted) process.stdout.write(`Observability: ${monitoring}.\n`);
        });
    } else if (option === '--no-observability' && observability) {
      monitoringStartup = observability.stop().catch(() => {
        monitoring = 'disabled (stop unconfirmed)';
      });
    }
    process.stdout.write(
      `${profileName} is ready. Keep this terminal open or use pnpm dev:down${qualification ? ' --qualification' : ''}.\n`,
    );
    await once(stop.signal, 'abort');
  } catch (error) {
    if (error.name !== 'AbortError' && !stop.signal.aborted)
      failure = error.code
        ? 'Development environment startup failed. Check prerequisites and file access.'
        : error.message;
  } finally {
    state = 'stopping';
    shutdown();
    for (const { child } of children) closeGroup(child, 'SIGTERM');
    await Promise.race([
      Promise.all(children.map(({ done }) => done)),
      delay(3500, undefined, { ref: false }),
    ]);
    for (const { child } of children) closeGroup(child, 'SIGKILL');
    await Promise.all(children.map(({ done }) => done));
    readsOutputs = false;
    await startup?.close();
    try {
      await monitoringStartup;
      await observability?.stop();
    } catch {
      monitoringStop = true;
      process.stderr.write('Observability stop is unconfirmed.\n');
    }
    finish();
    // Flush responses to pending dev:down requests before closing the socket.
    for (const socket of sockets) socket.setTimeout(500, () => socket.destroy());
    if (control.listening) await close(control);
    await close(lock);
    process.removeListener('SIGINT', shutdown);
    process.removeListener('SIGTERM', shutdown);
    process.removeListener('SIGHUP', shutdown);
  }
  if (failure) throw new Error(failure);
  if (monitoringStop) process.exitCode = 1;
}

async function main() {
  process.umask(0o077);
  const { command, qualification, option } = parseCommand(process.argv.slice(2));
  const profile = qualification ? 'qualification' : 'permanent';
  const profileName = qualification ? 'Qualification' : 'Standard';
  const controlPath = join(controlDirectory(root), profile + '.sock');
  if (command === 'up') return supervise(profileName, qualification, controlPath, option);
  const response = await openControl(controlPath, command);
  if (response?.status) {
    process.stdout.write(response.status + '\n');
    if (!response.ok) process.exitCode = 1;
  } else {
    process.stdout.write(`${profileName}: no active supervisor.\n`);
    if (command === 'down' && !qualification) {
      // Recover our detached Compose resources only while no supervisor can start.
      const lock = createServer((socket) => socket.destroy());
      try {
        await listen(lock, '\0' + identity + '-' + profileName);
        await developmentObservability(root).stop();
      } catch {
        process.stderr.write('Observability stop is unconfirmed.\n');
        process.exitCode = 1;
      } finally {
        if (lock.listening) await close(lock);
      }
    }
  }
  if (command === 'status') {
    try {
      const database = inspectLocalDatabase(profile, dockerEnv);
      process.stdout.write(
        `PostgreSQL ${qualification ? 15433 : 15432}: ${database.healthy && database.running ? 'healthy' : database.running ? 'unhealthy' : 'stopped or absent'}.\n`,
      );
      if (!database.healthy || !database.running) process.exitCode = 1;
    } catch {
      process.stderr.write(
        'PostgreSQL status unavailable. Check local Docker access and container identity.\n',
      );
      process.exitCode = 1;
    }
    if (!response?.status) process.exitCode = 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    await main();
  } catch (error) {
    process.stderr.write(
      (error.code
        ? 'Development command failed. Check supervisor and prerequisites.'
        : error.message) + '\n',
    );
    process.exitCode = 1;
  }
}
