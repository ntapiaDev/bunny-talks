import { type } from 'node:os';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import process from 'node:process';
import { setTimeout as delay } from 'node:timers/promises';
import { URL } from 'node:url';
import { afterEach, beforeEach, expect, it } from 'vitest';

let root;
let env;

beforeEach(() => {
  root = mkdtempSync('/tmp/bunny-workspace-');
  mkdirSync(join(root, 'scripts'));
  mkdirSync(join(root, 'bin'));
  mkdirSync(join(root, 'node_modules/.pnpm'), { recursive: true });
  for (const name of ['pnpm-lock.yaml', 'node_modules/.pnpm/lock.yaml'])
    writeFileSync(join(root, name), 'fixture lock');
  copyFileSync(new URL('../../workspace.sh', import.meta.url), join(root, 'scripts/workspace.sh'));
  env = { HOME: root, PATH: join(root, 'bin') + ':' + process.env.PATH };
});

afterEach(() => rmSync(root, { recursive: true, force: true }));

function write(name, text, mode) {
  writeFileSync(join(root, name), text, { mode });
}

function run(...args) {
  return spawnSync('bash', ['scripts/workspace.sh', ...args], { cwd: root, env, encoding: 'utf8' });
}

async function until(predicate) {
  const end = Date.now() + 5000;
  while (!predicate()) {
    if (Date.now() >= end) throw new Error('Workspace witness did not arrive.');
    await delay(20);
  }
}

it.skipIf(type() !== 'Linux')(
  'retains the lock through reader shutdown and refuses concurrent preparation',
  async () => {
    mkdirSync(join(root, 'apps/api/generated/prisma'), { recursive: true });
    write('apps/api/generated/prisma/client.ts', '');
    expect(run('read', 'true').status).toBe(1);
    write('.tmp/workspace-ready', '');
    const reader = spawn(
      'bash',
      [
        'scripts/workspace.sh',
        'read',
        'bash',
        '-c',
        `
    trap 'touch stopping; while [[ ! -e release ]]; do sleep .02; done; exit' TERM
    touch reading
    while :; do sleep .02; done
  `,
      ],
      { cwd: root, env, stdio: 'ignore' },
    );
    const closed = once(reader, 'close');
    try {
      await until(() => existsSync(join(root, 'reading')));
      expect(run('read', 'true').status).toBe(0);
      reader.kill('SIGTERM');
      await until(() => existsSync(join(root, 'stopping')));
      expect(run('prepare').stderr).toContain('Workspace outputs are in use');
    } finally {
      write('release', '');
      reader.kill('SIGTERM');
      await closed;
    }
    expect(run('read', 'true').status).toBe(0);
  },
);

it.skipIf(type() !== 'Linux')(
  'keeps an orphaned pnpm build writer locked and requires successful preparation afterward',
  async () => {
    const pnpm = process.env.PATH.split(':')
      .map((directory) => join(directory, 'pnpm'))
      .find(existsSync);
    expect(pnpm).toBeDefined();
    write('package.json', JSON.stringify({ name: 'workspace-lock-fixture', private: true }));
    write('pnpm-workspace.yaml', 'packages: [packages/*]\n');
    for (const name of ['a-writer', 'b-reader']) {
      mkdirSync(join(root, 'packages', name), { recursive: true });
      write(
        `packages/${name}/package.json`,
        JSON.stringify({
          name,
          scripts: { build: name === 'a-writer' ? 'bash ../../writer.sh' : 'true' },
        }),
      );
    }
    write(
      'writer.sh',
      `
    cd ../..
    touch writing
    while [[ ! -e release ]]; do sleep .02; done
  `,
    );
    write(
      'bin/pnpm',
      `#!/bin/bash
case "${'$'}*" in
  *' exec rm '*) exit 0 ;;
  *' build')
    if [[ ! -e release && "$2" == --filter && "$3" == './packages/**' ]]; then
      printf '%s\\n' "$$" > launcher
      exec "${pnpm}" "$@"
    fi
    ;;
  *' prisma:generate')
    mkdir -p apps/api/generated/prisma
    touch apps/api/generated/prisma/client.ts
    ;;
esac
`,
      0o700,
    );
    mkdirSync(join(root, '.tmp'), { mode: 0o700 });
    write('.tmp/workspace-ready', '');
    const builder = spawn('bash', ['scripts/workspace.sh', 'prepare'], {
      cwd: root,
      env,
      stdio: 'ignore',
    });
    const closed = once(builder, 'close');
    try {
      await until(() => existsSync(join(root, 'writing')));
      process.kill(Number(readFileSync(join(root, 'launcher'), 'utf8')), 'SIGKILL');
      expect((await closed)[0]).not.toBe(0);
      expect(run('prepare').stderr).toContain('Workspace outputs are in use');
      expect(run('read', 'true').stderr).toContain('Workspace outputs are in use');
    } finally {
      write('release', '');
      await closed;
      await until(
        () => spawnSync('flock', ['-n', '.tmp/workspace.lock', 'true'], { cwd: root }).status === 0,
      );
    }
    expect(run('read', 'true').stderr).toContain('Run pnpm workspace:prepare');
    expect(run('prepare').status).toBe(0);
    expect(run('read', 'true').status).toBe(0);
  },
);

it.skipIf(type() !== 'Linux')(
  'rejects exhaustive phases when the checkout can supply a private environment',
  () => {
    mkdirSync(join(root, 'apps/api'), { recursive: true });
    write('apps/api/.env', 'FIXTURE=private\n');
    expect(run('check', 'all').stderr).toContain('clean checkout');
    expect(run('check', 'postgres').stderr).toContain('clean checkout');
  },
);
