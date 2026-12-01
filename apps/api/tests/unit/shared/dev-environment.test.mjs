import { execFile, execFileSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { createConnection, createServer } from 'node:net';
import { join } from 'node:path';
import process from 'node:process';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath, URL } from 'node:url';
import { promisify } from 'node:util';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const exec = promisify(execFile);
const source = new URL('../../../', import.meta.url);
const canonicalSchema = `generator client {
  provider = "prisma-client"
  output   = "../generated/prisma"
}

datasource db {
  provider = "postgresql"
}

model Item {
  id Int @id
}
`;
let root;
let api;
let home;
let environment;
let metroPort;
let apiPort;
let qualificationPort;
let smtpPort;
let inboxPort;
let supervisors;
const settings = (port) => `POSTGRES_USER=bunny_admin
POSTGRES_DB=postgres
POSTGRES_PASSWORD=fixture-admin-password
BUNNY_DEV_PASSWORD=fixture-development-password
BUNNY_TEST_PASSWORD=fixture-testing-password
DATABASE_URL=postgresql://bunny_dev:fixture-development-password@127.0.0.1:${port}/bunny_talks
TEST_DATABASE_URL=postgresql://bunny_test:fixture-testing-password@127.0.0.1:${port}/bunny_talks_test
`;

function run(...args) {
  return exec(process.execPath, [join(api, 'dev-environment.mjs'), ...args], {
    env: environment,
    timeout: 10000,
  });
}

function up(...args) {
  const child = spawn(process.execPath, [join(api, 'dev-environment.mjs'), 'up', ...args], {
    env: environment,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const result = { child, output: '', exited: once(child, 'exit'), closed: once(child, 'close') };
  supervisors.push(result);
  for (const stream of [child.stdout, child.stderr])
    stream.on('data', (data) => {
      result.output += data.toString();
    });
  return result;
}

async function until(predicate, diagnostic) {
  for (let attempt = 0; attempt < 200; attempt++) {
    if (await predicate()) return;
    await delay(50);
  }
  throw new Error(diagnostic());
}

function appendFixture(name, content, mode = 0o600) {
  writeFileSync(join(root, name), content, { mode });
}

function writeGeneratedSchema(schema) {
  appendFixture(
    'apps/api/generated/prisma/internal/class.ts',
    `const config = {\n  "inlineSchema": ${JSON.stringify(schema)},\n};\n`,
  );
}

function isRunning(pid) {
  try {
    const stat = readFileSync(`/proc/${pid}/stat`, 'utf8');
    return !['Z', 'X'].includes(stat.slice(stat.lastIndexOf(')') + 2, stat.lastIndexOf(')') + 3));
  } catch (error) {
    if (error.code === 'ENOENT') return false;
    throw error;
  }
}

async function listen() {
  const socket = createServer();
  socket.listen(0, '127.0.0.1');
  await once(socket, 'listening');
  return socket;
}

function isDown(port) {
  return new Promise((resolve) => {
    const socket = createConnection({ port, host: '127.0.0.1' });
    socket.once('connect', () => {
      socket.destroy();
      resolve(false);
    });
    socket.once('error', (error) => resolve(error.code === 'ECONNREFUSED'));
  });
}

beforeEach(async () => {
  supervisors = [];
  root = mkdtempSync('/tmp/bunny-dev-test.');
  api = join(root, 'apps/api');
  home = join(root, 'home');
  const qualification = join(home, '.config/bunny-talks/qualification');
  const paths = [
    'bin',
    'apps/api/src',
    'apps/api/prisma',
    'apps/api/generated/prisma/internal',
    'apps/api/node_modules/.bin',
    'apps/api/dist/src',
    'apps/api/tests/support',
    'apps/mobile/node_modules/expo/bin',
  ];
  for (const path of paths) mkdirSync(join(root, path), { recursive: true, mode: 0o700 });
  mkdirSync(qualification, { recursive: true, mode: 0o700 });
  environment = {
    HOME: home,
    PATH: join(root, 'bin') + ':' + process.env.PATH,
    CI: '1',
    BUNNY_CRYPTO_QUALIFICATION: 'inherited-profile',
    EXPO_PUBLIC_BUNNY_INITIALIZATION_HTTPS_ORIGIN: 'inherited-origin',
    BUNNY_API_ENV_FILE: '/tmp/inherited-config',
    NODE_EXTRA_CA_CERTS: '',
  };
  const reservations = await Promise.all(Array.from({ length: 5 }, listen));
  [apiPort, metroPort, qualificationPort, smtpPort, inboxPort] = reservations.map(
    (listener) => listener.address().port,
  );
  for (const listener of reservations) listener.close();
  const orchestrator = readFileSync(new URL('dev-environment.mjs', source), 'utf8');
  const ports = { 8082: metroPort, 30443: qualificationPort, 2465: smtpPort, 8025: inboxPort };
  appendFixture(
    'apps/api/dev-environment.mjs',
    orchestrator.replace(/\b(8082|30443|2465|8025)\b/g, (value) => ports[value]),
  );
  for (const path of [
    'dev-startup.mjs',
    'local-env.mjs',
    'qualification-tls.mjs',
    'src/qualification-tls-files.ts',
  ])
    copyFileSync(new URL(path, source), join(api, path));
  appendFixture('apps/api/package.json', '{"type":"module"}');
  appendFixture('apps/api/prisma/schema.prisma', canonicalSchema.replace('output   =', 'output='));
  appendFixture('apps/api/generated/prisma/client.ts', 'export {};');
  writeGeneratedSchema(canonicalSchema);
  appendFixture(
    'apps/api/node_modules/.bin/prisma',
    `#!/usr/bin/env node
const { execFileSync } = await import('node:child_process');
execFileSync(${JSON.stringify(fileURLToPath(new URL('node_modules/.bin/prisma', source)))}, process.argv.slice(2), {stdio: 'inherit'});
`,
    0o700,
  );
  appendFixture('apps/api/.env', settings(15432) + `API_PORT=${apiPort}\n`);
  writeFileSync(
    join(qualification, 'api.env'),
    settings(15433) + `API_PORT=${qualificationPort}\nAPI_TLS_MODE=https\n`,
    { mode: 0o600 },
  );
  appendFixture(
    'apps/api/db-up.mjs',
    `import process from 'node:process';
import { execFileSync } from 'node:child_process';
import { existsSync, writeFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
export { validateConfiguration } from ${JSON.stringify(new URL('db-up.mjs', source).href)};
export function inspectLocalDatabase(profile, env) {
  assert.ok(['permanent', 'qualification'].includes(profile));
  assert.equal(env.DOCKER_HOST, 'unix:///var/run/docker.sock');
  return { running: true, healthy: true };
}
if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  assert.equal(Boolean(process.env.BUNNY_API_ENV_FILE), process.argv.includes('--qualification'));
  assert.equal(process.env.BUNNY_CRYPTO_QUALIFICATION, undefined);
  writeFileSync(process.env.HOME + '/db-started', '');
  if (existsSync(process.env.HOME + '/block-db'))
    execFileSync(process.execPath, ['-e', 'require("node:fs").writeFileSync(process.env.HOME + "/db-pids", process.ppid + " " + process.pid); setInterval(() => {}, 1000);'], { stdio: 'inherit' });
}`,
  );
  appendFixture('apps/api/dist/src/config.js', 'export function readHttpConfig() {}');
  appendFixture(
    'apps/api/server.mjs',
    `
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { createServer as https } from 'node:https';
import assert from 'node:assert/strict';
import process from 'node:process';
const port = process.env.BUNNY_API_ENV_FILE ? ${qualificationPort} : ${apiPort};
assert.equal(process.env.BUNNY_CRYPTO_QUALIFICATION, undefined);
assert.equal(process.env.EXPO_PUBLIC_BUNNY_INITIALIZATION_HTTPS_ORIGIN, undefined);
const server = process.env.BUNNY_API_ENV_FILE ? https({
  key: readFileSync(process.env.API_TLS_KEY_FILE),
  cert: readFileSync(process.env.API_TLS_CERT_FILE),
}) : createServer();
server.on('request', (_request, response) => response.end('{"status":"ok"}'));
server.listen(port, '127.0.0.1');
`,
  );
  appendFixture(
    'apps/api/tests/support/qualification-smtp-sink.mjs',
    `
import { createServer } from 'node:tls';
import { createServer as http } from 'node:http';
import { readFileSync } from 'node:fs';
import process from 'node:process';
createServer({ key: readFileSync(process.env.API_TLS_KEY_FILE), cert: readFileSync(process.env.API_TLS_CERT_FILE) },
  (socket) => socket.write('220 fixture\\r\\n')).listen(${smtpPort}, '127.0.0.1');
http((_request, reply) => reply.end('Aucun message.')).listen(${inboxPort}, '127.0.0.1');
`,
  );
  appendFixture(
    'apps/mobile/node_modules/expo/bin/cli',
    `
const assert = require('node:assert/strict');
const { createServer } = require('node:http');
const { existsSync, fstatSync, statSync } = require('node:fs');
const { Worker } = require('node:worker_threads');
if (existsSync(process.env.HOME + '/fail-metro')) process.exit(1);
assert.deepEqual(process.argv.slice(2), ['start', '--dev-client', '--port', '${metroPort}', '--localhost']);
assert.equal(process.env.EXPO_OFFLINE, '1');
assert.equal(process.env.CI, undefined);
assert.ok(!process.stdout.isTTY);
assert.ok(fstatSync(0).isCharacterDevice());
// A test runner already has no TTY. Require Metro's stdout to be separate from the supervisor's.
const supervisorOutput = statSync('/proc/' + process.ppid + '/fd/1');
const metroOutput = fstatSync(1);
assert.ok(metroOutput.dev !== supervisorOutput.dev || metroOutput.ino !== supervisorOutput.ino);
console.log('Metro fixture stdout');
if (process.env.BUNNY_API_ENV_FILE || process.env.NODE_EXTRA_CA_CERTS ||
    process.env.EXPO_PUBLIC_BUNNY_INITIALIZATION_HTTPS_ORIGIN ||
    process.env.EXPO_NO_DOTENV !== '1') process.exit(2);
const worker = new Worker("require('node:worker_threads').parentPort.postMessage('ready')", { eval: true });
worker.once('message', () => {
  createServer((_request, reply) => reply.end('packager-status:running')).listen(${metroPort}, '127.0.0.1');
});
`,
  );
  appendFixture('bin/docker', '#!/bin/sh\n[ "$1" = info ] && echo fixture\n', 0o700);
  appendFixture(
    'bin/pnpm',
    `#!/bin/sh
echo build >> "$HOME/build-count"
if [ -f "$HOME/block-build" ]; then
  (
    while [ ! -f "$HOME/allow-late-write" ]; do sleep 0.05; done
    echo stale > apps/api/dist/late-write
  ) &
  echo "$PPID $$ $!" > "$HOME/build-pids"
  wait
fi
`,
    0o700,
  );
});

afterEach(async () => {
  const fixtureRoot = root;
  const ownedSupervisors = supervisors;
  await Promise.allSettled([run('down'), run('down', '--qualification')]);
  for (const supervisor of ownedSupervisors) {
    if (supervisor.child.exitCode === null && supervisor.child.signalCode === null)
      supervisor.child.kill('SIGTERM');
    await supervisor.closed;
  }
  const checkout = createHash('sha256')
    .update(fixtureRoot + '/')
    .digest('hex')
    .slice(0, 16);
  rmSync(`/tmp/bunny-dev-${process.getuid()}-${checkout}`, { recursive: true, force: true });
  rmSync(fixtureRoot, { recursive: true, force: true });
});

describe('development supervision with disposable loopback services', () => {
  it('starts once, reports owned services, stops and rebuilds only when inputs change', async () => {
    const first = up();
    await until(
      () => first.output.includes('Standard is ready'),
      () => first.output,
    );
    expect((await run('up')).stdout).toContain('already starting or running');
    expect((await run('status')).stdout).toContain('Metro: ready');
    expect(first.output).toContain('Metro fixture stdout');
    expect((await run('down')).stdout).toContain('Supervisor stopped');
    expect(await first.closed).toEqual([0, null]);
    expect(await isDown(apiPort)).toBe(true);
    expect(await isDown(metroPort)).toBe(true);

    const second = up();
    await until(
      () => second.output.includes('Standard is ready'),
      () => second.output,
    );
    expect(readFileSync(join(home, 'build-count'), 'utf8')).toBe('build\n');
    second.child.kill('SIGINT');
    expect(await second.closed).toEqual([0, null]);

    appendFixture('apps/api/src/change.ts', 'export {};');
    const third = up();
    await until(
      () => third.output.includes('Standard is ready'),
      () => third.output,
    );
    expect(readFileSync(join(home, 'build-count'), 'utf8')).toBe('build\nbuild\n');
  }, 20000);

  it('refuses an outdated Prisma client with newer timestamps than the schema', async () => {
    writeGeneratedSchema(canonicalSchema.replace('  id Int @id', '  id String @id'));
    const newer = new Date(Date.now() + 1000);
    for (const file of ['client.ts', 'internal/class.ts'])
      utimesSync(join(api, 'generated/prisma', file), newer, newer);
    await expect(run('up')).rejects.toMatchObject({
      stderr: expect.stringContaining('Prisma client is missing or out of date'),
    });
    expect(existsSync(join(home, 'build-count'))).toBe(false);
    expect(existsSync(join(home, 'db-started'))).toBe(false);
  });

  it('keeps the startup lease until an interrupted build and its writer have stopped', async () => {
    appendFixture('home/block-build', '');
    const first = up();
    const pids = join(home, 'build-pids');
    await until(
      () => existsSync(pids),
      () => first.output,
    );
    const [guard, build, writer] = readFileSync(pids, 'utf8').trim().split(' ').map(Number);
    expect(isRunning(build)).toBe(true);
    expect(isRunning(writer)).toBe(true);

    // Keep the old guard alive across the restart, before it can process IPC closure.
    process.kill(guard, 'SIGSTOP');
    let restarted;
    try {
      first.child.kill('SIGKILL');
      await first.exited;
      rmSync(join(home, 'block-build'));
      restarted = up();
      await until(
        () => restarted.output.includes('Waiting for the previous API startup'),
        () => restarted.output,
      );
      expect(readFileSync(join(home, 'build-count'), 'utf8')).toBe('build\n');
      expect(isRunning(writer)).toBe(true);
    } finally {
      process.kill(guard, 'SIGCONT');
    }

    try {
      await until(
        () => restarted.output.includes('Standard is ready'),
        () => restarted.output,
      );
      expect(isRunning(build)).toBe(false);
      expect(isRunning(writer)).toBe(false);
      expect(readFileSync(join(home, 'build-count'), 'utf8')).toBe('build\nbuild\n');
    } finally {
      appendFixture('home/allow-late-write', '');
    }
    expect(existsSync(join(api, 'dist/late-write'))).toBe(false);
  }, 25000);

  it('stops an interrupted PostgreSQL client and its synchronous subprocess', async () => {
    appendFixture('home/block-db', '');
    const first = up();
    const pids = join(home, 'db-pids');
    await until(
      () => existsSync(pids),
      () => first.output,
    );
    const [client, subprocess] = readFileSync(pids, 'utf8').trim().split(' ').map(Number);
    expect(isRunning(client)).toBe(true);
    expect(isRunning(subprocess)).toBe(true);
    first.child.kill('SIGKILL');
    await first.exited;
    rmSync(join(home, 'block-db'));
    const restarted = up();
    await until(
      () => restarted.output.includes('Standard is ready'),
      () => restarted.output,
    );
    expect(isRunning(client)).toBe(false);
    expect(isRunning(subprocess)).toBe(false);
  }, 20000);

  it('recovers the control socket after abrupt loss of the supervisor', async () => {
    const first = up();
    await until(
      () => first.output.includes('Standard is ready'),
      () => first.output,
    );
    first.child.kill('SIGKILL');
    await first.closed;
    await until(
      async () => (await isDown(apiPort)) && (await isDown(metroPort)),
      () => first.output,
    );
    const restarted = up();
    await until(
      () => restarted.output.includes('Standard is ready'),
      () => restarted.output,
    );
  });

  it('refuses a foreign listener and leaves it running after dev:down', async () => {
    const foreign = createServer();
    foreign.listen(metroPort, '127.0.0.1');
    await once(foreign, 'listening');
    try {
      await expect(run('up')).rejects.toMatchObject({
        stderr: expect.stringContaining('outside this supervisor'),
      });
      expect((await run('down')).stdout).toContain('no active supervisor');
      expect(foreign.listening).toBe(true);
      expect(existsSync(join(home, 'build-count'))).toBe(false);
    } finally {
      foreign.close();
    }
  });

  it('rolls back after a partial startup and can restart', async () => {
    appendFixture('home/fail-metro', '');
    await expect(run('up')).rejects.toMatchObject({
      stderr: expect.stringContaining('Metro stopped unexpectedly'),
    });
    expect(await isDown(apiPort)).toBe(true);
    rmSync(join(home, 'fail-metro'));
    const recovered = up();
    await until(
      () => recovered.output.includes('Standard is ready'),
      () => recovered.output,
    );
  });

  it('runs qualification alongside standard with isolated TLS and no second Metro', async () => {
    execFileSync(
      process.execPath,
      [fileURLToPath(new URL('qualification-tls.mjs', source)), 'init'],
      { env: environment },
    );
    const standard = up();
    const qualification = up('--qualification');
    await until(
      () =>
        standard.output.includes('Standard is ready') &&
        qualification.output.includes('Qualification is ready'),
      () => standard.output + qualification.output,
    );
    const status = (await run('status', '--qualification')).stdout;
    expect(status).toContain('SMTP TLS: ready');
    expect(status).toContain('PostgreSQL 15433: healthy');
    expect(status).not.toContain('Metro:');
    await run('down', '--qualification');
    expect((await run('status')).stdout).toContain('Metro: ready');
    await expect(run('up', '--qualification', 'extra')).rejects.toMatchObject({
      stderr: expect.stringContaining('Usage:'),
    });
  }, 20000);
});
