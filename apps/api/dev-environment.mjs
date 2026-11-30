import { execFile, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { request as httpRequest } from 'node:http';
import { request as httpsRequest } from 'node:https';
import { createConnection, createServer } from 'node:net';
import { join, relative } from 'node:path';
import process from 'node:process';
import { setTimeout as delay } from 'node:timers/promises';
import { connect as connectTls } from 'node:tls';
import { fileURLToPath, pathToFileURL, URL } from 'node:url';

/* global AbortController, AbortSignal */
import { parseEnv, promisify } from 'node:util';
import { inspectLocalDatabase, validateConfiguration } from './db-up.mjs';
import { startStartupGuard } from './dev-startup.mjs';
import { readQualificationEnvironment } from './local-env.mjs';
import { checkQualificationTls, qualificationEnvFile } from './qualification-tls.mjs';

const execute = promisify(execFile);
const root = fileURLToPath(new URL('../..', import.meta.url));
const api = join(root, 'apps/api');
const mobile = join(root, 'apps/mobile');
const host = '127.0.0.1';
const uid = process.getuid();
const checkout = createHash('sha256').update(root).digest('hex').slice(0, 16);
const identity = `bunny-dev-${uid}-${checkout}`;
const directory = join('/tmp', identity);
const inherited = Object.fromEntries(
  ['HOME', 'PATH', 'USER', 'LOGNAME', 'LANG']
    .filter((key) => process.env[key] !== undefined)
    .map((key) => [key, process.env[key]]),
);
const dockerEnv = { ...inherited, DOCKER_HOST: 'unix:///var/run/docker.sock' };
const metroPort = 8082;
const smtpPort = 2465;
const inboxPort = 8025;
const protectedPorts = new Set([15432, 15433, 30443, metroPort, smtpPort, inboxPort]);
// The detached service's IPC pipe closes if its supervisor dies unexpectedly.
const watchSupervisor =
  'data:text/javascript,' +
  encodeURIComponent(
    `import process from 'node:process';
  if (process.env.BUNNY_DEV_SUPERVISED === '1' && process.channel) {
    delete process.env.BUNNY_DEV_SUPERVISED;
    process.on('disconnect', () => process.kill(-process.pid, 'SIGKILL'));
    process.channel.unref();
  }`,
  );

function parseCommand(args) {
  const [command, profile, ...extra] = args;
  if (
    !['up', 'status', 'down'].includes(command) ||
    (profile !== undefined && profile !== '--qualification') ||
    extra.length
  )
    throw new Error('Usage: pnpm dev:{up|status|down} [--qualification]');
  return { command, qualification: profile === '--qualification' };
}

function configuration(qualification) {
  const env = qualification
    ? readQualificationEnvironment(qualificationEnvFile, {})
    : parseEnv(readFileSync(join(api, '.env'), 'utf8'));
  const profile = qualification ? 'qualification' : 'permanent';
  validateConfiguration(env, profile);
  if (
    !qualification &&
    Object.keys(env).some((name) =>
      /^(?:API_TLS_|BUNNY_API_|NODE_EXTRA_CA_CERTS$|NODE_TLS_REJECT_UNAUTHORIZED$)/.test(name),
    )
  )
    throw new Error('Standard API configuration includes experimental transport settings.');
  if (env.NODE_TLS_REJECT_UNAUTHORIZED !== undefined)
    throw new Error('Qualification requires normal certificate verification.');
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

async function listeners(port) {
  const { stdout } = await execute('ss', ['-H', '-ltnp', 'sport', '=', `:${port}`], {
    env: inherited,
    timeout: 3000,
  });
  return stdout.trim().split('\n').filter(Boolean);
}

async function hasOwnedListener(port, child) {
  const rows = await listeners(port);
  return (
    rows.length === 1 &&
    rows[0].trim().split(/\s+/)[3] === `${host}:${port}` &&
    child.exitCode === null &&
    child.signalCode === null &&
    new RegExp(`\\bpid=${child.pid},`).test(rows[0])
  );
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

async function assertPrismaClientCurrent(run, work) {
  const stale = () =>
    new Error(
      'Prisma client is missing or out of date. Run pnpm --filter @bunny-talks/api prisma:generate for this profile.',
    );
  const generated = join(api, 'generated/prisma');
  const implementation = join(generated, 'internal/class.ts');
  if (!existsSync(join(generated, 'client.ts')) || !existsSync(implementation)) throw stale();
  // Prisma 7 emits the formatted schema as a JSON string in the generated client.
  const embedded = /^\s*"inlineSchema": ("(?:[^"\\]|\\.)*"),?\s*$/m.exec(
    readFileSync(implementation, 'utf8'),
  )?.[1];
  if (!embedded) throw stale();

  const source = readFileSync(join(api, 'prisma/schema.prisma'));
  const schema = join(work, 'schema.prisma');
  const config = join(work, 'prisma.config.mjs');
  writeFileSync(schema, source);
  writeFileSync(config, "export default { schema: './schema.prisma' };\n");
  await run(
    'Prisma schema formatting',
    [join(api, 'node_modules/.bin/prisma'), 'format', '--config', config],
    undefined,
    { quiet: true },
  );
  if (JSON.parse(embedded) !== readFileSync(schema, 'utf8')) throw stale();
}

function buildFingerprint({ outputs = true } = {}) {
  const paths = [
    'pnpm-lock.yaml',
    'pnpm-workspace.yaml',
    'package.json',
    'tsconfig.base.json',
    'tsconfig.node.json',
    'apps/api/build.mjs',
    'apps/api/package.json',
    'apps/api/tsconfig.json',
    'apps/api/src',
    'apps/api/prisma/schema.prisma',
    'apps/api/generated/prisma',
  ];
  if (outputs) paths.push('apps/api/dist');
  for (const path of ['packages/contracts', 'packages/validation', 'packages/crypto/backup']) {
    for (const entry of ['package.json', 'tsconfig.json', 'src']) paths.push(join(path, entry));
    if (outputs) paths.push(join(path, 'dist'));
  }
  const hash = createHash('sha256').update(process.version);
  function include(path) {
    const entry = lstatSync(path, { throwIfNoEntry: false });
    hash.update(relative(root, path) + '\0');
    if (entry?.isDirectory()) {
      for (const name of readdirSync(path).sort())
        if (name !== '.dev-build') include(join(path, name));
    } else if (entry?.isFile()) hash.update(readFileSync(path));
    hash.update('\0');
  }
  for (const path of paths) include(join(root, path));
  return hash.digest('hex');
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

function openControl(path, command) {
  return new Promise((resolve, reject) => {
    const socket = createConnection(path);
    let response = '';
    socket.setTimeout(command === 'down' ? 15000 : 6000, () =>
      socket.destroy(new Error('Supervisor response timed out.')),
    );
    socket.on('error', (error) => {
      if (['ENOENT', 'ECONNREFUSED'].includes(error.code)) resolve(undefined);
      else reject(error);
    });
    socket.on('connect', () => socket.write(command + '\n'));
    socket.on('data', (chunk) => {
      response += chunk.toString();
      if (response.length > 2048) socket.destroy(new Error('Invalid supervisor response.'));
    });
    socket.on('end', () => {
      try {
        resolve(JSON.parse(response || '{}'));
      } catch {
        reject(new Error('Invalid supervisor response.'));
      }
    });
  });
}

function closeGroup(child, signal) {
  if (!child.pid) return;
  try {
    process.kill(-child.pid, signal);
  } catch (error) {
    if (error.code !== 'ESRCH') throw error;
  }
}

async function supervise(profileName, qualification, controlPath) {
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
        if (command === 'down\n') {
          state = 'stopping';
          shutdown();
          await finished;
          respond('Supervisor stopped. PostgreSQL containers remain managed by Docker.', !failure);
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
          respond(
            checks
              .map(({ name, healthy }) => `${name}: ${healthy ? 'ready' : 'unavailable'}`)
              .join('\n'),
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

    startup = startStartupGuard(identity + '-api-build', {
      cwd: root,
      env: inherited,
      signal: stop.signal,
    });
    const work = await startup.ready;
    const inputs = buildFingerprint({ outputs: false });
    await assertPrismaClientCurrent(startup.run, work);
    const stamp = join(api, 'dist/.dev-build');
    const before = buildFingerprint();
    const needsBuild = !existsSync(stamp) || readFileSync(stamp, 'utf8') !== before;
    if (needsBuild) {
      process.stdout.write('Building the API and its workspace dependencies.\n');
      await startup.run('API build', [
        'pnpm',
        '--filter',
        '@bunny-talks/api...',
        '-r',
        '--if-present',
        'build',
      ]);
    }
    if (inputs !== buildFingerprint({ outputs: false }))
      throw new Error('API inputs changed during startup. Run dev:up again.');
    if (needsBuild) writeFileSync(stamp, buildFingerprint());

    const { readHttpConfig } = await import('./dist/src/config.js');
    readHttpConfig(qualification ? { ...env, BUNNY_API_PROFILE: 'qualification' } : env);
    const target = qualification ? { BUNNY_API_ENV_FILE: qualificationEnvFile } : {};
    await startup.run(
      'PostgreSQL',
      [process.execPath, join(api, 'db-up.mjs'), ...(qualification ? ['--qualification'] : [])],
      { ...dockerEnv, ...target },
    );

    const ca = qualification ? readFileSync(env.NODE_EXTRA_CA_CERTS) : undefined;
    const serviceEnv = { ...inherited, ...target };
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
    await startService('NestJS', join(api, 'server.mjs'), [], api, serviceEnv, [port], () =>
      probeHttp(port, '/health/live', ca, (body) => {
        try {
          return JSON.parse(body).status === 'ok';
        } catch {
          return false;
        }
      }),
    );
    await startup.close();
    startup = undefined;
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

    stop.signal.throwIfAborted();
    state = 'ready';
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
    await startup?.close();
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
}

async function main() {
  process.umask(0o077);
  const { command, qualification } = parseCommand(process.argv.slice(2));
  const profile = qualification ? 'qualification' : 'permanent';
  const profileName = qualification ? 'Qualification' : 'Standard';
  mkdirSync(directory, { recursive: true });
  const metadata = lstatSync(directory);
  if (!metadata.isDirectory() || metadata.uid !== uid || metadata.mode & 0o077)
    throw new Error('Unsafe supervisor directory.');
  const controlPath = join(directory, profile + '.sock');
  if (command === 'up') return supervise(profileName, qualification, controlPath);
  const response = await openControl(controlPath, command);
  if (response?.status) {
    process.stdout.write(response.status + '\n');
    if (!response.ok) process.exitCode = 1;
  } else {
    process.stdout.write(`${profileName}: no active supervisor.\n`);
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
