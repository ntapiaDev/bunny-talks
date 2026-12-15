import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { LoginModule } from '../../src/auth/login/login.module.js';
import { RegistrationModule } from '../../src/auth/registration/registration.module.js';
import { SessionModule } from '../../src/auth/sessions/session.module.js';
import { Database } from '../../src/shared/database/database.js';
import { DatabaseModule } from '../../src/shared/database/database.module.js';
import { VaultModule } from '../../src/vault/vault.module.js';

const apiRoot = fileURLToPath(new URL('../../', import.meta.url));
const repoRoot = resolve(apiRoot, '../..');

function files(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    return entry.isDirectory() ? files(path) : [path];
  });
}

const apiSource = join(apiRoot, 'src');
const otherApp = join(repoRoot, 'apps/mobile');
const applications = join(repoRoot, 'apps');
const packages = join(repoRoot, 'packages');
const cryptoEngine = join(packages, 'crypto/engine');
const independentEngineSources = new Set(
  ['index.ts', 'identity-key-pairs.ts'].map((file) => join(cryptoEngine, 'src', file)),
);
const clientSdk = /^(?:@open-e2ee\/signal-protocol-sdk|@bunny-talks\/open-e2ee-14-4)(?:[/@]|$)/u;
const enginePackage = /^@bunny-talks\/crypto-engine(?:[/@]|$)/u;
const bunnyUiPackage = /^@bunny-talks\/bunny-ui(?:[/@]|$)/u;
const packageRoots = [
  'contracts',
  'validation',
  'crypto/core',
  'crypto/backup',
  'crypto/engine',
].map((name) => join(packages, name));

function isInside(file: string, root: string): boolean {
  return file === root || file.startsWith(root + sep);
}

function moduleSpecifiers(file: string): string[] {
  const source = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest);
  const specifiers: string[] = [];
  function record(argument: ts.Node | undefined) {
    if (!argument || !ts.isStringLiteralLike(argument)) {
      throw new Error(`${relative(repoRoot, file)}: expected a literal module specifier`);
    }
    specifiers.push(argument.text);
  }
  function visit(node: ts.Node): void {
    if (ts.isImportDeclaration(node) || (ts.isExportDeclaration(node) && node.moduleSpecifier)) {
      record(node.moduleSpecifier);
    } else if (ts.isExternalModuleReference(node)) {
      record(node.expression);
    } else if (ts.isImportTypeNode(node)) {
      record(ts.isLiteralTypeNode(node.argument) ? node.argument.literal : undefined);
    } else if (
      ts.isCallExpression(node) &&
      (node.expression.kind === ts.SyntaxKind.ImportKeyword ||
        (ts.isIdentifier(node.expression) && node.expression.text === 'require'))
    ) {
      record(node.arguments[0]);
    }
    ts.forEachChild(node, visit);
  }
  visit(source);
  return specifiers;
}

const sources = [
  ...files(apiSource),
  ...packageRoots.flatMap((root) => files(join(root, 'src'))),
].filter((file) => /\.[cm]?[jt]sx?$/.test(file));
const graph = new Map(sources.map((file) => [file, moduleSpecifiers(file)]));
const packageEntries = new Map<string, string>();
for (const root of packageRoots) {
  const { name, exports } = readManifest(root);
  expect(exports?.['.'], name).toBeDefined();
  for (const [subpath, entry] of Object.entries(exports ?? {})) {
    const emitted = /^\.\/dist\/(.+)\.js$/u.exec(entry.import);
    expect(emitted, `${name} ${subpath}: JavaScript export`).not.toBeNull();
    expect(entry.types).toBe(`./dist/${emitted![1]}.d.ts`);
    const source = join(root, 'src', emitted![1]! + '.ts');
    expect(graph.has(source), `${name} ${subpath}: source for export`).toBe(true);
    packageEntries.set(subpath === '.' ? name : name + subpath.slice(1), source);
  }
}

function readManifest(root: string) {
  return JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as {
    name: string;
    exports?: Record<string, { import: string; types: string }>;
    dependencies?: Record<string, string>;
    devDependencies?: Record<string, string>;
    peerDependencies?: Record<string, string>;
    optionalDependencies?: Record<string, string>;
  };
}

function localTarget(file: string, specifier: string): string | undefined {
  const context = `${relative(repoRoot, file)} → ${specifier}`;
  if (specifier.startsWith('.') || isAbsolute(specifier) || specifier.startsWith('file:')) {
    const candidate = specifier.startsWith('file:')
      ? fileURLToPath(specifier)
      : resolve(dirname(file), specifier);
    expect(isInside(candidate, otherApp), context).toBe(false);
    if (isInside(file, packages)) expect(isInside(candidate, applications), context).toBe(false);
    if (isInside(candidate, packages)) {
      expect(
        packageRoots.some((root) => isInside(file, root) && isInside(candidate, root)),
        `${context}: use the public package export`,
      ).toBe(true);
    }
    const target = candidate.replace(/\.(m|c)?js$/, '.$1ts');
    if (graph.has(target)) return target;
    if (graph.has(candidate)) return candidate;
    // The Prisma client is a separately generated dependency, outside the handwritten graph.
    if (
      target === join(apiRoot, 'generated/prisma/client.ts') &&
      isInside(file, apiSource) &&
      existsSync(target)
    )
      return target;
    throw new Error(`${context}: unresolved internal module`);
  }
  if (specifier.startsWith('@bunny-talks/')) {
    const target = packageEntries.get(specifier);
    if (!target) throw new Error(`${context}: unknown or forbidden workspace export`);
    return target;
  }
  if (specifier.startsWith('#')) throw new Error(`${context}: unsupported internal alias`);
  return undefined;
}

function dependenciesOf(file: string): string[] {
  const dependencies = graph.get(file);
  if (!dependencies) throw new Error(`Missing architecture source: ${relative(repoRoot, file)}`);
  return dependencies;
}

describe('architectural dependency boundaries', () => {
  it('keeps the local source graph acyclic, including type imports and package entrypoints', () => {
    const complete = new Set<string>();
    function visit(path: string, stack: string[]): void {
      expect(stack, relative(repoRoot, path)).not.toContain(path);
      if (complete.has(path)) return;
      for (const specifier of dependenciesOf(path)) {
        const target = localTarget(path, specifier);
        if (target && graph.has(target)) visit(target, [...stack, path]);
      }
      complete.add(path);
    }
    for (const path of graph.keys()) visit(path, []);
  });

  it('keeps reusable packages independent of application frameworks and persistence', () => {
    for (const [path, dependencies] of graph) {
      if (!path.startsWith(join(repoRoot, 'packages') + '/')) continue;
      for (const dependency of dependencies) {
        expect(dependency, relative(repoRoot, path)).not.toMatch(
          /^(?:@nestjs\/|express$|@prisma\/|pg$|react(?:-native)?$|expo(?:-|$))/,
        );
        const target = localTarget(path, dependency);
        if (target) expect(isInside(target, packages), path).toBe(true);
      }
      if (isInside(path, join(packages, 'crypto/core/src')))
        expect(dependencies.every((dependency) => dependency.startsWith('.'))).toBe(true);
    }
  });

  it('keeps the backend and independent packages outside the client crypto stack', () => {
    for (const [file, dependencies] of graph) {
      const inEngine = isInside(file, cryptoEngine);
      if (inEngine && !independentEngineSources.has(file)) continue;
      for (const dependency of dependencies) {
        const context = `${relative(repoRoot, file)} → ${dependency}`;
        expect(dependency, context).not.toMatch(clientSdk);
        const target = localTarget(file, dependency);
        if (target && isInside(target, cryptoEngine)) {
          expect(inEngine && independentEngineSources.has(target), context).toBe(true);
        }
      }
    }
  });

  it('keeps pure backend rules independent of Nest, Prisma and PostgreSQL repositories', () => {
    const pureFiles = [
      'auth/password-verifier.ts',
      'auth/verified-login.ts',
      'auth/authentication-error.ts',
      'auth/registration/registration-error.ts',
      'auth/credential-v1.ts',
      'auth/reauthentication/reauthentication-intent.ts',
      'auth/sessions/session-token.ts',
      'auth/sessions/session-lifecycle.ts',
      'vault/prepared-password-change.ts',
      'vault/publication-digest.ts',
      'vault/vault-request-fingerprint.ts',
    ];
    for (const file of pureFiles) {
      for (const dependency of dependenciesOf(join(apiSource, file))) {
        expect(dependency, file).not.toMatch(
          /@nestjs|express|prisma|postgres-|\/http\/|^pg(?:\/|$)/u,
        );
      }
    }
  });

  it('keeps controllers away from database clients and privileged repositories', () => {
    for (const [path, dependencies] of graph) {
      if (!path.endsWith('.controller.ts')) continue;
      for (const dependency of dependencies) {
        expect(dependency, `${relative(apiRoot, path)} → ${dependency}`).not.toMatch(
          /prisma|postgres-|\/database[/.]|verified-login|^pg(?:\/|$)/u,
        );
      }
    }
    for (const [path, dependencies] of graph) {
      if (path.startsWith(join(apiRoot, 'src/shared/database') + '/'))
        expect(dependencies.join('\n')).not.toMatch(/\/auth\/|\/config\.js|\/http\//);
    }
  });

  it('keeps session repositories independent of login orchestration and policy', () => {
    for (const [path, dependencies] of graph) {
      if (!path.startsWith(join(apiRoot, 'src/auth/sessions') + '/')) continue;
      for (const dependency of dependencies) {
        const target = localTarget(path, dependency);
        expect(target ?? dependency).not.toContain('/auth/login/');
      }
    }
    for (const file of ['auth/verified-login.ts', 'auth/authentication-error.ts']) {
      for (const dependency of dependenciesOf(join(apiSource, file)))
        expect(localTarget(join(apiRoot, 'src', file), dependency) ?? dependency).not.toMatch(
          /\/auth\/(?:login|sessions)\//,
        );
    }
  });

  it('keeps application and mobile dependencies in their owning manifests', () => {
    const appNames = [readManifest(apiRoot).name, readManifest(otherApp).name];
    for (const root of [apiRoot, otherApp, ...packageRoots]) {
      const manifest = readManifest(root);
      const allowsClientCrypto = root === otherApp || root === cryptoEngine;
      for (const dependencies of [
        manifest.dependencies,
        manifest.devDependencies,
        manifest.peerDependencies,
        manifest.optionalDependencies,
      ]) {
        for (const [name, version] of Object.entries(dependencies ?? {})) {
          const context = `${manifest.name} → ${name}`;
          expect(appNames, context).not.toContain(name);
          const locator = /^(npm|file|link|workspace):(.*)$/u.exec(version)?.[2];
          expect(
            appNames.some((app) => locator?.startsWith(`${app}@`)),
            name,
          ).toBe(false);
          if (!allowsClientCrypto) {
            for (const dependency of [name, locator ?? '']) {
              expect(dependency, context).not.toMatch(clientSdk);
              expect(dependency, context).not.toMatch(enginePackage);
            }
          }
          if (root !== otherApp) {
            expect(name, context).not.toMatch(bunnyUiPackage);
            expect(locator ?? '', context).not.toMatch(bunnyUiPackage);
          }
          if (locator?.startsWith('.') || (locator && isAbsolute(locator))) {
            const target = resolve(root, locator);
            expect(isInside(target, applications), context).toBe(false);
            if (!allowsClientCrypto) expect(isInside(target, cryptoEngine), context).toBe(false);
            if (root !== otherApp)
              expect(isInside(target, join(packages, 'bunny-ui')), context).toBe(false);
          }
        }
      }
    }
  });

  it('keeps shared capabilities independent and limits domain dependencies to their owners', () => {
    const shared = join(apiSource, 'shared');
    const auth = join(apiSource, 'auth');
    const vault = join(apiSource, 'vault');
    const bootstrap = join(vault, 'bootstrap');
    const reauthentication = join(auth, 'reauthentication');
    const bootstrapAuthFiles = [
      'authentication-error.ts',
      'credential-v1.ts',
      'password-verifier.ts',
      'sessions/postgres-session-lock.ts',
      'sessions/postgres-session-repository.ts',
      'sessions/session-authentication.ts',
      'sessions/session-lifecycle.ts',
      'sessions/session.guard.ts',
      'sessions/session-token.ts',
    ].map((file) => join(auth, file));
    const reauthenticationVaultFiles = [
      join(vault, 'postgres-vault-repository.ts'),
      join(vault, 'prepared-password-change.ts'),
    ];
    for (const [file, dependencies] of graph) {
      const sharedSource = isInside(file, shared);
      const domain = [auth, vault].find((folder) => isInside(file, folder));
      if (!sharedSource && !domain) continue;
      for (const dependency of dependencies) {
        const target = localTarget(file, dependency);
        if (!target || !isInside(target, apiSource)) continue;
        const context = `${relative(apiRoot, file)} → ${relative(apiRoot, target)}`;
        if (sharedSource) {
          expect(isInside(target, shared), context).toBe(true);
        } else if (domain && !isInside(target, shared) && !isInside(target, domain)) {
          const bootstrapUsesAuth =
            isInside(file, bootstrap) && bootstrapAuthFiles.includes(target);
          const reauthenticationUsesVault =
            isInside(file, reauthentication) && reauthenticationVaultFiles.includes(target);
          expect(bootstrapUsesAuth || reauthenticationUsesVault, context).toBe(true);
        }
      }
    }
  });

  it('composes one explicit database module and exports only session HTTP capabilities', () => {
    const database = DatabaseModule.register('postgresql://fixture:fixture@127.0.0.1/test');
    const session = SessionModule.register(database);
    expect(session.imports).toEqual([database]);
    expect(database.exports).toEqual([Database]);
    expect(session.exports).not.toContain(Database);
    expect(session.providers).not.toContainEqual(expect.objectContaining({ provide: Database }));
    const login = LoginModule.register(database);
    expect(login.imports).toEqual([database]);
    expect(login.exports).toEqual([]);
    expect(login.providers).not.toContainEqual(expect.objectContaining({ provide: Database }));
    const registration = RegistrationModule.register(database);
    expect(registration.imports).toEqual([database]);
    expect(registration.exports).toEqual([]);
    expect(registration.providers).not.toContainEqual(
      expect.objectContaining({ provide: Database }),
    );
    const vault = VaultModule.register(database);
    expect(vault.imports).toEqual([database]);
    expect(vault.exports).toEqual([]);
    expect(vault.providers).not.toContainEqual(expect.objectContaining({ provide: Database }));
  });

  it('assigns every API test file to exactly one pnpm suite', () => {
    const { scripts } = JSON.parse(readFileSync(join(apiRoot, 'package.json'), 'utf8')) as {
      scripts: Record<string, string>;
    };
    const suites = ['test', 'test:persistence', 'test:http'].map((name) => {
      const command = scripts[name]!;
      const filters = command
        .slice(command.indexOf('vitest run ') + 'vitest run '.length)
        .split(/\s+/);
      return { name, filters };
    });
    const tests = files(join(apiRoot, 'tests')).filter((path) =>
      /\.test\.[cm]?[jt]sx?$/.test(path),
    );
    for (const path of tests) {
      const file = relative(apiRoot, path).split(sep).join('/');
      const selected = suites
        .filter(({ filters }) => filters.some((filter) => file.includes(filter)))
        .map(({ name }) => name);
      if (file.startsWith('tests/integration/http/')) expect(selected, file).toEqual(['test:http']);
      else if (file.startsWith('tests/integration/persistence/'))
        expect(selected, file).toEqual(['test:persistence']);
      else {
        expect(file).toMatch(/^tests\/(unit|architecture)\//);
        expect(selected, file).toEqual(['test']);
      }
    }
  });
});
