import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import process from 'node:process';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { disposablePostgresImage } from '../../../apps/api/tests/support/qualify-local-postgres-guard.mjs';
import {
  checkPostgres,
  postgresSuiteCommand,
  withPostgresCampaign,
} from '../../check-postgres.mjs';
import { prepareCheckWorkspace } from '../../check-workspace.mjs';

/* global AbortController */

vi.mock(import('../../check-workspace.mjs'), () => ({ prepareCheckWorkspace: vi.fn() }));

const fakeDocker = `#!/usr/bin/env node
const fs = require('node:fs');
const { join } = require('node:path');
const { parseEnv } = require('node:util');
const args = process.argv.slice(2);
const statePath = join(process.env.HOME, 'docker.json');
const trace = join(process.env.HOME, 'calls');
const fault = fs.readFileSync(join(process.env.HOME, 'fault'), 'utf8');
const out = value => process.stdout.write(value + '\\n');
const json = value => out(JSON.stringify(value));
const id = 'a'.repeat(64);
const network = 'b'.repeat(64);
const image = 'sha256:' + 'c'.repeat(64);
const key = 'bunny_postgres_data';
const init = join(process.cwd(), 'apps/api/prisma/local-init');
const cmd = args[0] === 'compose' ? args[9] : args.slice(0,2).join(' ');
fs.appendFileSync(trace, cmd + '\\n');
if (process.env.DOCKER_HOST !== 'unix:///var/run/docker.sock' || process.env.DOCKER_CONTEXT) process.exit(20);
if (args[0] === 'compose') {
  const project = args[args.indexOf('-p')+1];
  const { BUNNY_POSTGRES_CAMPAIGN, ...environment } = parseEnv(fs.readFileSync(args[args.indexOf('--env-file')+1], 'utf8'));
  if (BUNNY_POSTGRES_CAMPAIGN !== project) process.exit(21);
  const volume = project+'-data';
  if (cmd === 'config') json({name:project, services:{postgres:{image:'${disposablePostgresImage}', restart:'no', labels:{bunny45a:'temporary'}, environment,
    ports:[{host_ip:'127.0.0.1', target:5432, protocol:'tcp', ...(fault==='configured-port'?{published:'15432'}:{})}],
    volumes:[{type:'volume',source:key,target:'/var/lib/postgresql'}, {type:'bind',source:init,target:'/docker-entrypoint-initdb.d',read_only:true}]}},
    volumes:{[key]:{name:volume}}, networks:{default:{name:project+'_default'}}});
  if (cmd === 'create') {
    fs.writeFileSync(statePath, JSON.stringify({project,volume,environment,status:'created'}));
    if (fault === 'partial') process.exit(1);
  }
  if (cmd === 'ps') out(id);
  process.exit(0);
}
if (cmd === 'image inspect') { out(image); process.exit(0); }
if (['ps -aq','volume ls','network ls'].includes(cmd)) {
  if (fault === 'collision') out(id);
  process.exit(0);
}
const state = JSON.parse(fs.readFileSync(statePath, 'utf8'));
const { project, volume, environment } = state;
const labels = {'com.docker.compose.project':project};
const running = state.status === 'running';
if (cmd === 'container inspect') json([{
  Id:id, Image:image, Config:{Image:'${disposablePostgresImage}', Labels:{...labels, 'com.docker.compose.service':'postgres', bunny45a:'temporary'}, Env:Object.entries(environment).map(pair=>pair.join('='))},
  State:{Status:state.status, Running:running, Health:{Status:'healthy'}},
  HostConfig:{RestartPolicy:{Name:'no'},PortBindings:{'5432/tcp':[{HostIp:'127.0.0.1',HostPort:''}]}},
  Mounts:[{Type:'volume', Name:volume, Destination:'/var/lib/postgresql', RW:true},
    {Type:'bind', Source:fault==='mount'?'/wrong':init, Destination:'/docker-entrypoint-initdb.d', RW:false}],
  NetworkSettings:{ Ports:running?{'5432/tcp':[{HostIp:'127.0.0.1', HostPort:fault==='published-port'?'15433':'49152'}]}:{} }
}]);
if (cmd === 'volume inspect') json([{Name:volume, Driver:'local', CreatedAt:fault==='replaced'?'replacement':'original',Labels:{...labels,'com.docker.compose.volume':key}}]);
if (cmd === 'network inspect') json([{Name:project+'_default', Id:network, Driver:'bridge', Labels:{...labels,'com.docker.compose.network':'default'}, Containers:running?{[id]:{}}:{}}]);
if (args[0] === 'start' || args[0] === 'stop') {
  if (args.at(-1) !== id) process.exit(22);
  state.status = args[0] === 'start' ? 'running' : 'exited';
  fs.writeFileSync(statePath, JSON.stringify(state));
  if (args[0] === 'start' && fault === 'lost-start') process.exit(1);
}
`;

let directory;
let workspace;
let environment;
let abort;
let calls;
const fault = (name) => writeFileSync(join(directory, 'fault'), name);
const trace = () => readFileSync(calls, 'utf8').trim().split('\n');
const diagnostic = () =>
  JSON.parse(readFileSync(join(directory, 'postgres-diagnostic.json'), 'utf8'));

beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), 'bunny-postgres-test-'));
  calls = join(directory, 'calls');
  writeFileSync(calls, '');
  const cwd = join(directory, 'source');
  mkdirSync(cwd);
  writeFileSync(join(directory, 'docker'), fakeDocker, { mode: 0o700 });
  fault('');
  environment = { HOME: directory, PATH: `${directory}:${process.env.PATH}` };
  workspace = {
    directory,
    cwd,
    env: {},
    run: vi.fn(),
    stop: vi.fn(() => {
      writeFileSync(calls, 'stop workspace\n', { flag: 'a' });
    }),
    remove: vi.fn(),
  };
  abort = new AbortController();
});

afterEach(() => {
  vi.unstubAllEnvs();
  rmSync(directory, { recursive: true, force: true });
});

it('qualifies only the inspected loopback publication and cleans by owned ID after stopping jobs', async () => {
  await withPostgresCampaign(
    workspace,
    abort.signal,
    async ({ urls, port, verify }) => {
      expect(port).toBe(49152);
      expect(urls.test).toMatch(
        /^postgresql:\/\/bunny_test:[a-f0-9]+@127\.0\.0\.1:49152\/bunny_talks_test$/,
      );
      await verify();
    },
    environment,
  );
  const events = trace();
  expect(events.indexOf('container inspect')).toBeLessThan(
    events.indexOf('start ' + 'a'.repeat(64)),
  );
  expect(events.indexOf('stop workspace')).toBeLessThan(events.indexOf('stop --time'));
  expect(events).toContain('rm ' + 'a'.repeat(64));
  expect(events).toContain('volume rm');
  expect(events.at(-1)).toBe('network rm');
});

it.each([
  ['collision', 'resource collision'],
  ['configured-port', 'Unexpected disposable Compose'],
])('refuses %s before creating anything', async (scenario, reason) => {
  fault(scenario);
  await expect(withPostgresCampaign(workspace, abort.signal, vi.fn(), environment)).rejects.toThrow(
    reason,
  );
  expect(trace()).not.toContain('create');
});

it('rejects a foreign Docker context before calling Docker', async () => {
  await expect(
    withPostgresCampaign(workspace, abort.signal, vi.fn(), {
      ...environment,
      DOCKER_CONTEXT: 'remote',
    }),
  ).rejects.toThrow('local Docker socket');
  expect(readFileSync(calls, 'utf8')).toBe('');
});

it.each(['partial', 'mount'])(
  'retains the diagnostic for unconfirmed %s resources',
  async (scenario) => {
    fault(scenario);
    const run = vi.fn();
    await expect(withPostgresCampaign(workspace, abort.signal, run, environment)).rejects.toThrow(
      'cleanup needs inspection',
    );
    expect(run).not.toHaveBeenCalled();
    expect(trace().some((event) => event.startsWith('start ') || event.startsWith('rm '))).toBe(
      false,
    );
    expect(workspace.retain).toBe(true);
    expect(diagnostic().project).toMatch(/^bunny45a-[a-f0-9]{32}$/);
  },
);

it('rejects the permanent port before invoking the SQL steps', async () => {
  fault('published-port');
  const run = vi.fn();
  await expect(withPostgresCampaign(workspace, abort.signal, run, environment)).rejects.toThrow(
    'Unsafe disposable PostgreSQL publication',
  );
  expect(run).not.toHaveBeenCalled();
  expect(trace()).toContain('volume rm');
});

it('does not remove a replacement volume after interruption', async () => {
  await expect(
    withPostgresCampaign(
      workspace,
      abort.signal,
      () => {
        fault('replaced');
        abort.abort();
        abort.signal.throwIfAborted();
      },
      environment,
    ),
  ).rejects.toThrow('cleanup needs inspection');
  expect(workspace.stop).toHaveBeenCalled();
  expect(trace()).not.toContain('stop --time');
  expect(trace()).not.toContain('volume rm');
  expect(diagnostic().resources.id).toBe('a'.repeat(64));
  expect(diagnostic().reason).toContain('resource was replaced');
});

it('cleans the confirmed resources after an ordinary interruption', async () => {
  await expect(
    withPostgresCampaign(
      workspace,
      abort.signal,
      () => {
        abort.abort();
        abort.signal.throwIfAborted();
      },
      environment,
    ),
  ).rejects.toMatchObject({ name: 'AbortError' });
  expect(trace()).toContain('volume rm');
  expect(trace().at(-1)).toBe('network rm');
  expect(workspace.retain).toBeUndefined();
});

it('retains the confirmed identity when Docker does not confirm startup', async () => {
  fault('lost-start');
  const run = vi.fn();
  await expect(withPostgresCampaign(workspace, abort.signal, run, environment)).rejects.toThrow(
    'cleanup needs inspection',
  );
  expect(run).not.toHaveBeenCalled();
  expect(trace()).not.toContain('stop --time');
  expect(trace()).not.toContain('volume rm');
  expect(diagnostic()).toMatchObject({
    reason: 'Unconfirmed Docker response for start',
    resources: { id: 'a'.repeat(64) },
  });
});

it('owns the filtered copy and gives each command only its required database URLs', async () => {
  vi.stubEnv('HOME', environment.HOME);
  vi.stubEnv('PATH', environment.PATH);
  vi.stubEnv('DOCKER_HOST', undefined);
  vi.stubEnv('DOCKER_CONTEXT', undefined);
  workspace.env = {
    ...environment,
    BUNNY_POSTGRES_ADMIN_URL: 'inherited',
    DATABASE_URL: 'inherited',
    EXTRA_SECRET: 'inherited',
  };
  vi.mocked(prepareCheckWorkspace).mockResolvedValueOnce(workspace);
  await checkPostgres(workspace.cwd, abort.signal);
  expect(prepareCheckWorkspace).toHaveBeenCalledExactlyOnceWith(
    workspace.cwd,
    abort.signal,
    'postgres',
  );
  expect(trace().indexOf('stop workspace')).toBeLessThan(trace().indexOf('stop --time'));
  expect(workspace.remove).toHaveBeenCalledOnce();
  expect(
    workspace.run.mock.calls.map(([name, , env]) => [
      name,
      Object.keys(env)
        .filter((key) => key.endsWith('_URL'))
        .sort(),
    ]),
  ).toEqual([
    ['API package compilation', []],
    ['Prisma generation', []],
    ['Read-only preflight', ['BUNNY_POSTGRES_ADMIN_URL', 'DATABASE_URL', 'TEST_DATABASE_URL']],
    ['Development migrations', ['DATABASE_URL']],
    ['SQL qualifier', []],
    [
      'Permissions after qualifier',
      ['BUNNY_POSTGRES_ADMIN_URL', 'DATABASE_URL', 'TEST_DATABASE_URL'],
    ],
    ['Persistence suites', ['TEST_DATABASE_URL']],
    ['HTTP suites and API compilation', ['TEST_DATABASE_URL']],
    ['Final SQL checks', ['BUNNY_POSTGRES_ADMIN_URL', 'DATABASE_URL', 'TEST_DATABASE_URL']],
  ]);
  expect(
    workspace.run.mock.calls.every(
      ([, , env, options]) =>
        !options?.quiet &&
        !Object.hasOwn(env, 'EXTRA_SECRET') &&
        !Object.values(env).includes('inherited'),
    ),
  ).toBe(true);

  fault('lost-start');
  workspace.remove.mockClear();
  vi.mocked(prepareCheckWorkspace).mockResolvedValueOnce({
    ...workspace,
    directory: join(directory, 'second'),
  });
  mkdirSync(join(directory, 'second'));
  await expect(checkPostgres(workspace.cwd, abort.signal)).rejects.toThrow(
    'cleanup needs inspection',
  );
  expect(workspace.remove).not.toHaveBeenCalled();
});

it('keeps actionable .test.mjs failures and omits assertion values', () => {
  writeFileSync(
    join(directory, 'pnpm'),
    `#!/bin/sh
echo ' Tests  1 failed | 1 passed (2)'
echo ' FAIL  tests/integration/persistence/sample.test.mjs > arbitrary value' >&2
echo 'TypeError: postgresql://synthetic:dummy-secret@127.0.0.1/test' >&2
exit 1
`,
    { mode: 0o700 },
  );
  const [node, ...args] = postgresSuiteCommand('test:persistence');
  const result = spawnSync(node, args, { env: environment, encoding: 'utf8' });
  expect(result.status).toBe(1);
  expect(result.stdout.trim()).toBe('Tests  1 failed | 1 passed (2)');
  expect(result.stderr.trim()).toBe(
    'Vitest failures: tests/integration/persistence/sample.test.mjs, TypeError',
  );
});
