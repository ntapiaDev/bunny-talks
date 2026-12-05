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

import { metroPorts } from '../../dev-startup.mjs';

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
let initializationMetroPort;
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
  return exec(process.execPath, [join(root, 'scripts/dev-environment.mjs'), ...args], {
    env: environment,
    timeout: 10000,
  });
}

function check() {
  return exec(process.execPath, [join(root, 'scripts/check.mjs')], {
    cwd: root,
    env: environment,
    timeout: 10000,
  });
}

function initQualificationTls() {
  execFileSync(
    process.execPath,
    [fileURLToPath(new URL('apps/api/scripts/qualification-tls.mjs', source)), 'init'],
    { env: environment },
  );
}

function launch(script, args = [], env = environment) {
  const child = spawn(process.execPath, [join(root, script), ...args], {
    env,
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

function up(...args) {
  return launch('scripts/dev-environment.mjs', ['up', ...args]);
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
    'scripts',
    'apps/api/scripts',
    'apps/api/src',
    'apps/api/prisma',
    'apps/api/generated/prisma/internal',
    'apps/api/node_modules/.bin',
    'apps/api/dist/src',
    'apps/api/tests/support',
    'apps/mobile/scripts',
    'apps/mobile/qualification/android',
    'apps/mobile/qualification/crypto',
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
  const reservations = await Promise.all(Array.from({ length: 6 }, listen));
  [apiPort, metroPort, qualificationPort, smtpPort, inboxPort, initializationMetroPort] =
    reservations.map((listener) => listener.address().port);
  for (const listener of reservations) listener.close();
  const ports = {
    8082: metroPort,
    8083: initializationMetroPort,
    30443: qualificationPort,
    2465: smtpPort,
    8025: inboxPort,
  };
  for (const path of [
    'scripts/dev-observability.mjs',
    'scripts/dev-workspace.mjs',
    'scripts/check.mjs',
    'apps/mobile/scripts/dev-metro-initialization.mjs',
    'apps/api/scripts/local-env.mjs',
    'apps/api/scripts/qualification-postgres-guard.mjs',
    'apps/api/scripts/qualification-tls.mjs',
    'apps/api/src/qualification-tls-files.ts',
    'apps/api/package.json',
    'apps/mobile/package.json',
    'apps/api/tsconfig.json',
    'package.json',
    'pnpm-workspace.yaml',
    'tsconfig.base.json',
    'tsconfig.node.json',
  ])
    copyFileSync(new URL(path, source), join(root, path));
  for (const path of [
    'scripts/dev-environment.mjs',
    'scripts/dev-startup.mjs',
    'apps/mobile/qualification/android/profiles.json',
  ])
    appendFixture(
      path,
      readFileSync(new URL(path, source), 'utf8').replace(
        /\b(8082|8083|30443|2465|8025)\b/g,
        (value) => ports[value],
      ),
    );
  appendFixture('apps/mobile/qualification/crypto/entry.tsx', '');
  for (const path of [
    'packages/contracts',
    'packages/validation',
    'packages/crypto/backup',
    'packages/crypto/core',
    'packages/crypto/engine',
  ]) {
    mkdirSync(join(root, path, 'src'), { recursive: true });
    const manifest = JSON.parse(readFileSync(new URL(`${path}/package.json`, source), 'utf8'));
    manifest.exports = { '.': { types: './dist/index.d.ts', import: './dist/index.js' } };
    appendFixture(`${path}/package.json`, JSON.stringify(manifest));
    appendFixture(`${path}/src/index.ts`, 'export const value = 1;');
    appendFixture(`${path}/tsconfig.json`, '{}');
  }
  appendFixture('apps/api/prisma/schema.prisma', canonicalSchema.replace('output   =', 'output='));
  appendFixture('apps/api/generated/prisma/client.ts', 'export {};');
  writeGeneratedSchema(canonicalSchema);
  appendFixture(
    'apps/api/node_modules/.bin/prisma',
    `#!/usr/bin/env node
const { mkdirSync, readFileSync, writeFileSync } = await import('node:fs');
if (process.argv[2] !== 'generate' || process.env.DATABASE_URL) process.exit(1);
// Reproduce canonical formatting for this fixture. Workspace checks run the real generator.
const schema = readFileSync('prisma/schema.prisma', 'utf8').replace('  output=', '  output   =');
mkdirSync('generated/prisma/internal', {recursive:true});
writeFileSync('generated/prisma/client.ts', 'export {};');
writeFileSync('generated/prisma/internal/class.ts', 'const config = {\\n  "inlineSchema": ' + JSON.stringify(schema) + ',\\n};\\n');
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
    'apps/api/scripts/db-up.mjs',
    `import process from 'node:process';
import { execFileSync } from 'node:child_process';
import { existsSync, writeFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
export { readDatabaseEnvironment, validateConfiguration } from ${JSON.stringify(new URL('apps/api/scripts/db-up.mjs', source).href)};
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
    'apps/api/scripts/server.mjs',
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
const { existsSync, fstatSync, statSync, writeFileSync } = require('node:fs');
const { Worker } = require('node:worker_threads');
if (existsSync(process.env.HOME + '/fail-metro')) process.exit(1);
const initialization = process.env.BUNNY_CRYPTO_QUALIFICATION === 'initialization';
const port = initialization ? ${initializationMetroPort} : ${metroPort};
const flags = initialization
  ? ['--localhost', '--port', String(port), '--max-workers', '1']
  : ['--port', String(port), '--localhost'];
assert.deepEqual(process.argv.slice(2), ['start', '--dev-client', ...flags]);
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
    process.env.EXPO_PUBLIC_BUNNY_INITIALIZATION_HTTPS_ORIGIN !==
      (initialization ? 'https://10.0.2.2:30443' : undefined) ||
    process.env.EXPO_NO_DOTENV !== '1') process.exit(2);
const worker = new Worker("require('node:worker_threads').parentPort.postMessage('ready')", { eval: true });
worker.once('message', () => {
  for (const workspace of ['core', 'engine'])
    assert.ok(existsSync('../../packages/crypto/' + workspace + '/dist/index.js'));
  const server = createServer((_request, reply) => reply.end('packager-status:running'));
  server.listen(port, '127.0.0.1');
  if (existsSync(process.env.HOME + '/hold-metro-shutdown')) {
    process.once(initialization ? 'SIGINT' : 'SIGTERM', () => server.close(() => {
      writeFileSync(process.env.HOME + '/metro-port-closed', '');
      const interval = setInterval(() => {
        if (existsSync(process.env.HOME + '/release-metro-shutdown')) clearInterval(interval);
      }, 25);
    }));
  }
});
`,
  );
  appendFixture(
    'bin/docker',
    '#!/bin/sh\ncase "$1" in info) echo fixture ;; ps) exit 0 ;; *) exit 1 ;; esac\n',
    0o700,
  );
  appendFixture(
    'bin/pnpm',
    `#!/bin/sh
case "$1" in
  list) PATH=\${PATH#*:} exec pnpm "$@" ;;
  typecheck|lint|format:check) echo "$1" >> "$HOME/check-count"; exit 0 ;;
esac
if [ "$2" != @bunny-talks/api ]; then
  name=\${2##*/}
  case "$name" in
    contracts|validation) src="packages/$name/src/index.ts" ;;
    *) src="packages/crypto/\${name#crypto-}/src/index.ts" ;;
  esac
  echo "$name" >> "$HOME/package-builds"
  if [ -f "$HOME/block-package" ]; then
    echo "$$" > "$HOME/package-pid"
    while [ ! -f "$HOME/finish-package" ]; do sleep 0.05; done
  fi
  cp "$src" "$6/index.js"
  cp "$src" "$6/index.d.ts"
  exit $?
fi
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
  it('refuses the reserved Initialization port for the standard API while it is free', async () => {
    const { profiles } = JSON.parse(
      readFileSync(new URL('apps/mobile/qualification/android/profiles.json', source), 'utf8'),
    );
    expect(profiles.standard.metroPort).toBe(metroPorts.standard);
    expect(profiles['initialization-https'].metroPort).toBe(metroPorts.initialization);
    expect(await isDown(initializationMetroPort)).toBe(true);
    appendFixture('apps/api/.env', settings(15432) + `API_PORT=${initializationMetroPort}\n`);
    await expect(run('up')).rejects.toMatchObject({
      stderr: expect.stringContaining('Development API requires its own loopback address and port'),
    });
    expect(existsSync(join(home, 'db-started'))).toBe(false);
  });

  it('refuses a declared workspace missing from the check plan', async () => {
    mkdirSync(join(root, 'packages/future'));
    appendFixture(
      'packages/future/package.json',
      '{"name":"@bunny-talks/future","version":"0.1.0"}',
    );
    await expect(check()).rejects.toMatchObject({
      stderr: expect.stringContaining('Unplanned: packages/future'),
    });
    expect(existsSync(join(home, 'check-count'))).toBe(false);
    expect(existsSync(join(home, 'package-builds'))).toBe(false);
  });

  it('invalidates direct and transitive consumers of a changed export with identical emissions', async () => {
    const backupPath = 'packages/crypto/backup/package.json';
    const backup = JSON.parse(readFileSync(join(root, backupPath), 'utf8'));
    backup.dependencies['@bunny-talks/crypto-engine'] = 'workspace:*';
    appendFixture(backupPath, JSON.stringify(backup));
    await check();
    const builds = join(home, 'package-builds');
    const initial = readFileSync(builds, 'utf8');
    const paths = ['core', 'engine', 'backup'].map((name) =>
      join(root, `packages/crypto/${name}/dist/index.js`),
    );
    const emissions = paths.map((path) => readFileSync(path, 'utf8'));
    const corePath = 'packages/crypto/core/package.json';
    const core = JSON.parse(readFileSync(join(root, corePath), 'utf8'));
    core.exports['./new-export'] = core.exports['.'];
    appendFixture(corePath, JSON.stringify(core));
    await check();
    expect(paths.map((path) => readFileSync(path, 'utf8'))).toEqual(emissions);
    expect(readFileSync(builds, 'utf8').slice(initial.length)).toBe(
      'crypto-core\ncrypto-engine\ncrypto-backup\n',
    );
  }, 20000);

  it('protects standalone Metro outputs after the TCP listener closes', async () => {
    appendFixture('home/hold-metro-shutdown', '');
    const metro = launch('apps/mobile/scripts/dev-metro-initialization.mjs', [], {
      HOME: home,
      PATH: environment.PATH,
    });
    try {
      await until(
        async () => !(await isDown(initializationMetroPort)),
        () => metro.output,
      );
      await check();
      const output = join(root, 'packages/crypto/engine/dist/index.js');
      const previous = readFileSync(output, 'utf8');
      appendFixture('packages/crypto/engine/src/index.ts', 'export const value = 2;');
      metro.child.kill('SIGINT');
      await until(
        () => existsSync(join(home, 'metro-port-closed')),
        () => metro.output,
      );
      expect(await isDown(initializationMetroPort)).toBe(true);
      await expect(check()).rejects.toMatchObject({
        stderr: expect.stringContaining(
          'packages/crypto/engine/dist is needed by Metro Initialization',
        ),
      });
      expect(readFileSync(output, 'utf8')).toBe(previous);
    } finally {
      appendFixture('home/release-metro-shutdown', '');
    }
    expect(await metro.closed).toEqual([0, null]);
    await check();
    expect(readFileSync(join(root, 'packages/crypto/engine/dist/index.js'), 'utf8')).toContain(
      'value = 2',
    );
  }, 20000);

  it('prepares missing Prisma output, reuses fresh packages and rebuilds dependants in order', async () => {
    rmSync(join(api, 'generated/prisma/client.ts'));
    await check();
    expect(existsSync(join(api, 'generated/prisma/client.ts'))).toBe(true);
    const builds = join(home, 'package-builds');
    const initial = readFileSync(builds, 'utf8');
    expect(initial.trim().split('\n')).toHaveLength(5);
    expect(existsSync(join(home, 'db-started'))).toBe(false);
    expect(existsSync(join(home, 'build-count'))).toBe(false);
    await check();
    expect(readFileSync(builds, 'utf8')).toBe(initial);

    const contracts = join(root, 'packages/contracts/src/index.ts');
    const date = new Date(1700000000000);
    utimesSync(contracts, date, date);
    await check();
    expect(readFileSync(builds, 'utf8')).toBe(initial);
    appendFixture('packages/contracts/src/index.ts', 'export const value = 2;');
    utimesSync(contracts, date, date);
    appendFixture('packages/contracts/dist/retired.js', 'export {};');
    rmSync(join(root, 'packages/crypto/engine/dist/index.d.ts'));
    await check();
    const subsequent = readFileSync(builds, 'utf8').slice(initial.length).trim().split('\n');
    expect(subsequent).toHaveLength(3);
    expect(subsequent).toContain('crypto-engine');
    expect(subsequent.indexOf('contracts')).toBeLessThan(subsequent.indexOf('validation'));
    expect(existsSync(join(root, 'packages/contracts/dist/retired.js'))).toBe(false);
    expect(existsSync(join(root, 'packages/crypto/engine/dist/index.d.ts'))).toBe(true);

    const beforeCoreChange = readFileSync(builds, 'utf8');
    appendFixture('packages/crypto/core/src/index.ts', 'export const value = 2;');
    await check();
    const afterCoreChange = readFileSync(builds, 'utf8');
    expect(afterCoreChange.slice(beforeCoreChange.length)).toBe('crypto-core\ncrypto-engine\n');

    const coreTypes = join(root, 'packages/crypto/core/dist/index.d.ts');
    const expectedTypes = readFileSync(coreTypes, 'utf8');
    utimesSync(coreTypes, date, date);
    writeFileSync(coreTypes, 'export const value = 3;');
    utimesSync(coreTypes, date, date);
    await check();
    expect(readFileSync(coreTypes, 'utf8')).toBe(expectedTypes);
    expect(readFileSync(builds, 'utf8').slice(afterCoreChange.length)).toBe('crypto-core\n');
    expect(readFileSync(join(home, 'check-count'), 'utf8')).toBe(
      'typecheck\nlint\nformat:check\n'.repeat(6),
    );
  }, 20000);

  it('rejects concurrent edits without publishing the staged output', async () => {
    await check();
    const output = join(root, 'packages/contracts/dist/index.js');
    const original = readFileSync(output, 'utf8');
    appendFixture('packages/contracts/src/index.ts', 'export const value = 2;');
    appendFixture('home/block-package', '');
    const attempt = check().catch((error) => error);
    try {
      await until(
        () => existsSync(join(home, 'package-pid')),
        () => 'Package build did not start',
      );
      appendFixture('packages/contracts/src/index.ts', 'export const value = 3;');
    } finally {
      appendFixture('home/finish-package', '');
    }
    expect(await attempt).toMatchObject({
      stderr: expect.stringContaining('changed during preparation'),
    });
    expect(readFileSync(output, 'utf8')).toBe(original);
    await check();
    expect(readFileSync(output, 'utf8')).toContain('value = 3');
  }, 20000);

  it('keeps the previous package output and stops the compiler on interruption', async () => {
    await check();
    const output = join(root, 'packages/contracts/dist/index.js');
    const original = readFileSync(output, 'utf8');
    appendFixture('packages/contracts/src/index.ts', 'export const value = 2;');
    appendFixture('home/block-package', '');
    const child = spawn(process.execPath, [join(root, 'scripts/check.mjs')], {
      cwd: root,
      env: environment,
    });
    const closed = once(child, 'close');
    supervisors.push({ child, closed });
    const pidFile = join(home, 'package-pid');
    await until(
      () => existsSync(pidFile),
      () => 'Package build did not start',
    );
    const compiler = Number(readFileSync(pidFile, 'utf8'));
    child.kill('SIGINT');
    expect(await closed).toEqual([1, null]);
    expect(isRunning(compiler)).toBe(false);
    expect(readFileSync(output, 'utf8')).toBe(original);
  }, 20000);

  it('checks a warm workspace with an active supervisor and protects stale outputs it reads', async () => {
    await check();
    const first = up();
    await until(
      () => first.output.includes('Standard is ready'),
      () => first.output,
    );
    await check();
    const output = join(root, 'packages/contracts/dist/index.js');
    const original = readFileSync(output, 'utf8');
    appendFixture('packages/contracts/src/index.ts', 'export const value = 2;');
    await expect(check()).rejects.toMatchObject({
      stderr: expect.stringContaining('needed by the Standard supervisor'),
    });
    expect(readFileSync(output, 'utf8')).toBe(original);
    expect((await run('status')).stdout).toContain('NestJS: ready');
    await run('down');
    await check();
    expect(readFileSync(output, 'utf8')).toContain('value = 2');
  }, 20000);

  it('prepares missing and stale mobile-only outputs before Metro starts', async () => {
    const builds = join(home, 'package-builds');
    const core = join(root, 'packages/crypto/core/dist/index.js');
    expect(existsSync(core)).toBe(false);
    const first = up();
    await until(
      () => first.output.includes('Standard is ready'),
      () => first.output,
    );
    expect(readFileSync(core, 'utf8')).toContain('value = 1');
    const initial = readFileSync(builds, 'utf8');
    await run('down');

    appendFixture('packages/crypto/core/src/index.ts', 'export const value = 2;');
    const second = up();
    await until(
      () => second.output.includes('Standard is ready'),
      () => second.output,
    );
    expect(readFileSync(core, 'utf8')).toContain('value = 2');
    expect(readFileSync(builds, 'utf8').slice(initial.length)).toBe('crypto-core\ncrypto-engine\n');
    expect(readFileSync(join(home, 'build-count'), 'utf8')).toBe('build\n');
  }, 20000);

  it('keeps mobile-only outputs protected until Metro has stopped', async () => {
    appendFixture('home/hold-metro-shutdown', '');
    const first = up();
    await until(
      () => first.output.includes('Standard is ready'),
      () => first.output,
    );
    const output = join(root, 'packages/crypto/engine/dist/index.js');
    const original = readFileSync(output, 'utf8');
    appendFixture('packages/crypto/engine/src/index.ts', 'export const value = 2;');
    const down = run('down').catch((error) => error);
    try {
      await until(
        () => existsSync(join(home, 'metro-port-closed')),
        () => 'Metro did not close its port during shutdown',
      );
      expect(await isDown(metroPort)).toBe(true);
      await expect(check()).rejects.toMatchObject({
        stderr: expect.stringContaining('packages/crypto/engine/dist is needed by the Standard'),
      });
      expect(readFileSync(output, 'utf8')).toBe(original);
    } finally {
      appendFixture('home/release-metro-shutdown', '');
    }
    expect(await down).toMatchObject({ stdout: expect.stringContaining('Supervisor stopped') });
    await check();
    expect(readFileSync(output, 'utf8')).toContain('value = 2');
  }, 20000);

  it('starts qualification alone without compiling mobile-only packages', async () => {
    initQualificationTls();
    const qualification = up('--qualification');
    await until(
      () => qualification.output.includes('Qualification is ready'),
      () => qualification.output,
    );
    expect(readFileSync(join(home, 'package-builds'), 'utf8').trim().split('\n').sort()).toEqual([
      'contracts',
      'crypto-backup',
      'validation',
    ]);
    expect(existsSync(join(root, 'packages/crypto/core/dist'))).toBe(false);
    expect(existsSync(join(root, 'packages/crypto/engine/dist'))).toBe(false);
    expect(await isDown(metroPort)).toBe(true);
  }, 20000);

  it('starts once, reports owned services, stops and rebuilds only when inputs change', async () => {
    const first = up();
    await until(
      () => first.output.includes('Standard is ready'),
      () => first.output,
    );
    expect((await run('up')).stdout).toContain('already starting or running');
    const status = (await run('status')).stdout;
    expect(status).toContain('Metro: ready');
    expect(status).toContain('Observability: degraded');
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

  it('reports an optional monitoring failure without failing the standard session', async () => {
    appendFixture(
      'scripts/dev-observability.mjs',
      `
import { appendFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
export function developmentObservability(root) {
  const write = (value) => appendFileSync(join(root, 'monitoring-lifecycle'), value + '\\n');
  return {
    prepareFeed() { return join(root, 'telemetry'); },
    async prepare({ signal }) {
      write('prepare');
      while (!existsSync(join(root, 'monitoring-release'))) await delay(25, undefined, { signal });
    },
    async start() { write('start'); },
    async status() { return 'degraded (Loki)'; },
    async stop() { write('stop'); },
  };
}
`,
    );
    const supervisor = up();
    await until(
      () => supervisor.output.includes('Standard is ready'),
      () => supervisor.output,
    );
    const starting = (await run('status')).stdout;
    expect(starting).toContain('NestJS: ready');
    expect(starting).toContain('Metro: ready');
    expect(starting).toContain('Observability: starting');
    appendFixture('monitoring-release', '');
    await until(
      async () => (await run('status')).stdout.includes('Observability: degraded (Loki)'),
      () => supervisor.output,
    );
    await run('down');
    expect(await supervisor.closed).toEqual([0, null]);
    expect(readFileSync(join(root, 'monitoring-lifecycle'), 'utf8')).toBe('prepare\nstart\nstop\n');

    const disabled = up('--no-observability');
    await until(
      () => disabled.output.includes('Standard is ready'),
      () => disabled.output,
    );
    const status = (await run('status')).stdout;
    expect(status).toContain('NestJS: ready');
    expect(status).toContain('Observability: disabled');
    await run('down');
    expect(await disabled.closed).toEqual([0, null]);
    expect(readFileSync(join(root, 'monitoring-lifecycle'), 'utf8')).toMatch(
      /^prepare\nstart\n(?:stop\n)+$/,
    );
  });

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
        () => restarted.output.includes('Waiting for the previous workspace preparation'),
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
    initQualificationTls();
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
    expect(status).toContain('Observability: disabled');
    expect(status).not.toContain('Metro:');
    await run('down', '--qualification');
    expect((await run('status')).stdout).toContain('Metro: ready');
    await expect(run('up', '--qualification', 'extra')).rejects.toMatchObject({
      stderr: expect.stringContaining('Usage:'),
    });
  }, 20000);
});
