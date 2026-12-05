import { execFileSync } from 'node:child_process';
import {
  constants,
  copyFileSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  realpathSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { createRequire } from 'node:module';
import { homedir } from 'node:os';
import { dirname, isAbsolute, join, relative } from 'node:path';
import { performance } from 'node:perf_hooks';
import process from 'node:process';

import { developmentEnv, developmentIdentity, startStartupGuard } from './dev-startup.mjs';

const rootFiles = [
  '.npmrc',
  'package.json',
  'pnpm-workspace.yaml',
  'pnpm-lock.yaml',
  'compose.yaml',
  'tsconfig.base.json',
  'tsconfig.node.json',
  'tsconfig.bundler.json',
];
const apiFiles = [
  'src',
  'tests/integration',
  'tests/support',
  'tests/tsconfig.json',
  'prisma',
  'scripts',
  'prisma.config.ts',
  'tsconfig.json',
];
const api = '@bunny-talks/api';
const allFiles = [
  '.github/workflows',
  '.gitignore',
  '.prettierignore',
  '.prettierrc.json',
  'eslint.config.mjs',
  'AGENTS.md',
  'ChatGPT.md',
  'README.md',
  'docs',
  'observability',
  'scripts',
];
const localTrees = new Set([
  'apps/api/generated',
  'apps/mobile/android',
  'apps/mobile/ios',
  'apps/mobile/modules/application-https/ios/vendor',
  'apps/mobile/qualification/ios-results',
  'docs/development/evidence',
]);

function inside(root, target) {
  const path = relative(root, target);
  return path !== '..' && !path.startsWith('../') && !isAbsolute(path);
}

function files(root, paths) {
  return paths.flatMap((path) => {
    const info = lstatSync(join(root, path));
    if (info.isFile()) return [path];
    if (!info.isDirectory()) throw new Error('Unsupported file in validation workspace sources.');
    return files(
      root,
      readdirSync(join(root, path))
        .sort()
        .filter(
          (name) =>
            !name.startsWith('.') &&
            !['node_modules', 'dist', 'build', 'coverage', '__pycache__'].includes(name),
        )
        .filter(
          (name) =>
            !/\.(?:apk|aab|ipa|key|pem|p12|pfx|pkcs12|pk8|jks|keystore|log|tsbuildinfo)$/i.test(
              name,
            ),
        )
        .map((name) => join(path, name))
        .filter((child) => !localTrees.has(child)),
    );
  });
}

function readNpmrc(root) {
  const file = join(root, '.npmrc');
  if (!lstatSync(file).isFile()) throw new Error('Unsupported repository .npmrc.');
  const contents = readFileSync(file, 'utf8');
  if (
    contents
      .split(/\r?\n/)
      .some((line) => !/^(?:\s*|(?:save-exact|engine-strict)=(?:true|false))$/u.test(line))
  )
    throw new Error('Unrecognised settings in the repository .npmrc.');
  return contents;
}

export function copyCheckSources(root, copy, list, scope) {
  const workspaces = list.map(({ path }) => relative(root, path)).filter(Boolean);
  if (workspaces.some((path) => !/^(?:apps\/[^/]+|packages\/(?:crypto\/)?[^/]+)$/u.test(path)))
    throw new Error('Unexpected workspace location.');

  const postgresFiles = [
    ...workspaces.map((path) => `${path}/package.json`),
    ...apiFiles.map((path) => `apps/api/${path}`),
    'observability/postgres-observer.sql',
    'packages/crypto/backup/tests/fixtures/account-vault-v1.json',
    ...workspaces
      .filter((path) => path.startsWith('packages/'))
      .flatMap((path) => [`${path}/src`, `${path}/tsconfig.json`]),
  ];
  const selected = [
    ...rootFiles,
    ...(scope === 'all' ? [...allFiles, ...workspaces] : postgresFiles),
  ];
  if (selected.some((path) => realpathSync(join(root, path)) !== join(root, path)))
    throw new Error('A selected validation workspace source traverses a symbolic link.');
  const inputs = files(root, selected);
  const npmrc = readNpmrc(root);
  for (const path of inputs) {
    const destination = join(copy, path);
    mkdirSync(dirname(destination), { recursive: true });
    if (path === '.npmrc') writeFileSync(destination, npmrc);
    else copyFileSync(join(root, path), destination);
  }
  if (
    inputs.join('\n') !== files(root, selected).join('\n') ||
    inputs.some((path) => !readFileSync(join(root, path)).equals(readFileSync(join(copy, path))))
  )
    throw new Error('Workspace sources changed while copying.');
}

function assertLocalLinks(root, directory) {
  for (const item of readdirSync(directory, { withFileTypes: true })) {
    const path = join(directory, item.name);
    if (item.isSymbolicLink() && !inside(root, realpathSync(path)))
      throw new Error('A dependency link leaves the validation workspace.');
    if (item.isDirectory()) assertLocalLinks(root, path);
  }
}

export function verifyCheckInstallation(cwd, lockfile) {
  if (!lockfile.equals(readFileSync(join(cwd, 'pnpm-lock.yaml'))))
    throw new Error('The private lockfile changed.');
  assertLocalLinks(cwd, cwd);
}

function prismaEngines(root) {
  const apiRequire = createRequire(join(root, 'apps/api/package.json'));
  const prismaRequire = createRequire(apiRequire.resolve('prisma/package.json'));
  const manifest = prismaRequire.resolve('@prisma/engines/package.json');
  const require = createRequire(manifest);
  return {
    directory: dirname(manifest),
    version: require('@prisma/engines-version').enginesVersion,
    require,
  };
}

async function copySchemaEngine(root, copy, env) {
  const installed = prismaEngines(root);
  const expected = prismaEngines(copy);
  if (expected.version !== installed.version)
    throw new Error('The active installation has a different Prisma schema engine version.');
  const platform = await expected
    .require('@prisma/get-platform')
    .getBinaryTargetForCurrentPlatform();
  const origin = join(installed.directory, `schema-engine-${platform}`);
  const destination = join(expected.directory, `schema-engine-${platform}`);
  if (!inside(copy, expected.directory) || !lstatSync(origin, { throwIfNoEntry: false })?.isFile())
    throw new Error('The locked Prisma schema engine is unavailable locally.');
  copyFileSync(origin, destination, constants.COPYFILE_EXCL);
  const version = execFileSync(destination, ['--version'], {
    env,
    encoding: 'utf8',
    timeout: 5000,
  });
  if (!version.trim().endsWith(` ${expected.version}`))
    throw new Error('The copied Prisma schema engine does not match the lockfile.');
  return destination;
}

export async function prepareCheckWorkspace(root, signal, scope) {
  const begin = performance.now();
  readNpmrc(root);
  const readPnpm = (args, env = developmentEnv) =>
    execFileSync('pnpm', args, {
      cwd: root,
      env,
      encoding: 'utf8',
      timeout: 15000,
    });
  // Resolve the store in the environment that prepared it. The offline install has its own HOME.
  const store = realpathSync(readPnpm(['store', 'path'], process.env).trim());
  const parent = realpathSync(homedir());
  if (inside(root, parent) || inside(root, store) || statSync(parent).dev !== statSync(store).dev)
    throw new Error('A private workspace on the Linux filesystem of the pnpm store is required.');
  const directory = mkdtempSync(join(parent, '.bunny-check-'));
  const cwd = join(directory, 'source');
  const home = join(directory, 'home');
  mkdirSync(cwd);
  mkdirSync(home);
  const env = { HOME: home, PATH: developmentEnv.PATH, LANG: developmentEnv.LANG, CI: 'true' };
  let guard;
  try {
    copyCheckSources(
      root,
      cwd,
      JSON.parse(readPnpm(['list', '--recursive', '--depth', '-1', '--json'])),
      scope,
    );
    const lockfile = readFileSync(join(cwd, 'pnpm-lock.yaml'));
    guard = startStartupGuard(developmentIdentity(cwd), { cwd, env, signal });
    await guard.ready;
    const start = performance.now();
    await guard.run('Offline pnpm install', [
      'pnpm',
      ...(scope === 'all' ? [] : ['--filter', 'bunny-talks', '--filter', `${api}...`]),
      'install',
      '--offline',
      '--frozen-lockfile',
      '--ignore-scripts',
      '--package-import-method=copy',
      '--store-dir',
      store,
    ]);
    const installation = (performance.now() - start) / 1000;
    verifyCheckInstallation(cwd, lockfile);
    const engine = await copySchemaEngine(root, cwd, env);
    // The guard still owns the group, including child processes of pnpm and Prisma.
    const workspaceEnv = { ...env, PRISMA_SCHEMA_ENGINE_BINARY: engine };
    const space = execFileSync('du', ['-sk', directory], {
      encoding: 'utf8',
      timeout: 10000,
    }).split(/\s/)[0];
    process.stdout.write(
      `Private workspace prepared in ${((performance.now() - begin) / 1000).toFixed(2)} s (offline install ${installation.toFixed(2)} s, ${space} KiB).\n`,
    );
    return {
      cwd,
      directory,
      env: workspaceEnv,
      run: guard.run,
      stop: guard.close,
      remove: () => rmSync(directory, { recursive: true, force: true }),
    };
  } catch (error) {
    await guard?.close();
    rmSync(directory, { recursive: true, force: true });
    throw error;
  }
}
