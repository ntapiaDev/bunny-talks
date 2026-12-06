import * as fs from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { copyCheckSources, verifyCheckInstallation } from '../../check-workspace.mjs';

vi.mock(import('node:fs'), async (load) => {
  const actual = await load();
  return { ...actual, copyFileSync: vi.fn(actual.copyFileSync) };
});

const vector = 'packages/crypto/backup/tests/fixtures/account-vault-v1.json';
const included = [
  'package.json',
  'pnpm-workspace.yaml',
  'pnpm-lock.yaml',
  'patches/expo-argon2@0.1.1.patch',
  'compose.yaml',
  'observability/postgres-observer.sql',
  'tsconfig.base.json',
  'tsconfig.node.json',
  'tsconfig.bundler.json',
  'apps/api/package.json',
  'apps/mobile/package.json',
  'apps/api/src/main.ts',
  'apps/api/tests/integration/persistence/sample.test.mjs',
  'apps/api/tests/support/compose.qualification.yaml',
  'apps/api/tests/tsconfig.json',
  'apps/api/prisma/schema.prisma',
  'apps/api/scripts/build.mjs',
  'apps/api/prisma.config.ts',
  'apps/api/tsconfig.json',
  'packages/crypto/backup/src/index.ts',
  'packages/crypto/backup/tsconfig.json',
  'packages/crypto/backup/package.json',
  vector,
];
const omitted = [
  'apps/api/.env',
  'apps/api/src/private.pem',
  'apps/api/dist/index.js',
  'apps/api/generated/prisma/client.ts',
  'apps/api/tests/unit/shared/sample.test.mjs',
  'apps/mobile/src/index.ts',
  'packages/crypto/backup/dist/index.js',
  'packages/crypto/backup/tests/fixtures/unneeded.json',
];
let directory, root, copy, workspaces;

function write(path, content) {
  fs.mkdirSync(dirname(path), { recursive: true });
  fs.writeFileSync(path, content);
}

beforeEach(() => {
  directory = fs.mkdtempSync(join(tmpdir(), 'bunny-postgres-copy-'));
  root = join(directory, 'repo');
  copy = join(directory, 'copy');
  workspaces = [
    root,
    join(root, 'apps/api'),
    join(root, 'apps/mobile'),
    join(root, 'packages/crypto/backup'),
  ].map((path) => ({ path }));
  for (const path of [...included, ...omitted]) write(join(root, path), path);
  write(join(root, '.npmrc'), 'engine-strict=true\n');
});

afterEach(() => fs.rmSync(directory, { recursive: true, force: true }));

it('copies the required sources and shared vector without local secrets or mutable outputs', () => {
  copyCheckSources(root, copy, workspaces, 'postgres');
  for (const path of included) expect(fs.readFileSync(join(copy, path), 'utf8')).toBe(path);
  for (const path of omitted) expect(fs.existsSync(join(copy, path))).toBe(false);
  expect(fs.readFileSync(join(copy, '.npmrc'), 'utf8')).toBe('engine-strict=true\n');
  write(join(copy, vector), 'different fixture');
  expect(fs.readFileSync(join(root, vector), 'utf8')).toBe(vector);
});

it('adds the full validation inputs while excluding generated projects, caches and evidence', () => {
  const required = [
    '.github/workflows/ios-standard-runtime.yml',
    '.gitignore',
    '.prettierignore',
    '.prettierrc.json',
    'eslint.config.mjs',
    'AGENTS.md',
    'ChatGPT.md',
    'README.md',
    'docs/README.md',
    'observability/compose.yaml',
    'scripts/tests/unit/example.test.mjs',
    'apps/api/tests/unit/shared/sample.test.mjs',
    'apps/mobile/src/index.ts',
    'apps/mobile/modules/application-https/android/build.gradle',
    'packages/crypto/backup/tests/fixtures/unneeded.json',
  ];
  const excluded = [
    'apps/api/generated/prisma/client.ts',
    'apps/mobile/android/app/build.gradle',
    'apps/mobile/ios/native.m',
    'apps/mobile/modules/application-https/ios/vendor/cache.bin',
    'apps/mobile/qualification/ios-results/log.json',
    'docs/development/evidence/proof.json',
    'observability/.env',
    'apps/api/.env',
    'apps/mobile/assets/signing.p12',
    'apps/mobile/node_modules/example/index.js',
    'packages/crypto/backup/dist/index.js',
  ];
  for (const path of [...required, ...excluded]) write(join(root, path), path);
  copyCheckSources(root, copy, workspaces, 'all');
  for (const path of [...included, ...required])
    expect(fs.readFileSync(join(copy, path), 'utf8')).toBe(path);
  for (const path of excluded) expect(fs.existsSync(join(copy, path))).toBe(false);
});

it('refuses private npm configuration before copying it', () => {
  write(join(root, '.npmrc'), '//example.invalid/:_authToken=fixture-secret\n');
  expect(() => copyCheckSources(root, copy, workspaces, 'postgres')).toThrow(
    'Unrecognised settings',
  );
  expect(fs.existsSync(copy)).toBe(false);
});

it('rejects a selected fixture reached through a symbolic link', () => {
  const fixtures = dirname(join(root, vector));
  const external = join(directory, 'external');
  fs.renameSync(fixtures, external);
  fs.symlinkSync(external, fixtures);
  expect(() => copyCheckSources(root, copy, workspaces, 'postgres')).toThrow('symbolic link');
});

it('refuses inputs that change while they are being copied', () => {
  vi.mocked(fs.copyFileSync).mockImplementationOnce((source, target) => {
    write(target, fs.readFileSync(source));
    write(source, 'changed during copy');
  });
  expect(() => copyCheckSources(root, copy, workspaces, 'postgres')).toThrow('sources changed');
});

it('accepts local workspace links and rejects an outgoing link or a changed lockfile', () => {
  copyCheckSources(root, copy, workspaces, 'postgres');
  const lock = join(copy, 'pnpm-lock.yaml');
  const expected = fs.readFileSync(lock);
  const link = join(copy, 'resolved-workspace');
  fs.symlinkSync(join(copy, 'packages/crypto/backup'), link);
  expect(() => verifyCheckInstallation(copy, expected)).not.toThrow();
  fs.unlinkSync(link);
  fs.symlinkSync(join(root, 'packages/crypto/backup'), link);
  expect(() => verifyCheckInstallation(copy, expected)).toThrow('dependency link leaves');
  fs.unlinkSync(link);
  write(lock, 'changed by install');
  expect(() => verifyCheckInstallation(copy, expected)).toThrow('private lockfile changed');
});
