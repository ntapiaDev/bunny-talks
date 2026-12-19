import { readdirSync, readFileSync, realpathSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
const mobile = path.resolve(import.meta.dirname, '../..');
const repository = path.resolve(mobile, '../..');
const qualification = path.join(mobile, 'qualification');
const packages = path.join(repository, 'packages');
const entry = path.join(mobile, 'index.ts');
const expoConfig = path.join(mobile, 'app.config.ts');
const hostConfigurations = [expoConfig, path.join(mobile, 'metro.config.js')];
const androidProfileCatalog = path.join(qualification, 'android/profiles.json');
const api = path.join(repository, 'apps/api');
const sourceRoot = path.join(mobile, 'src');
const routeRoot = path.join(sourceRoot, 'app');
const bootstrapDirectory = path.join(sourceRoot, 'vault', 'bootstrap');
const productBootstrap = path.join(bootstrapDirectory, 'product-bootstrap.ts');
const bootstrapFacade = path.join(bootstrapDirectory, 'initial-device-application.ts');
const bootstrapRuntime = path.join(bootstrapDirectory, 'expo-bootstrap-runtime.ts');
const localInitializer = path.join(bootstrapDirectory, 'local-crypto-initialization.ts');
const signalStore = path.join(bootstrapDirectory, 'expo-local-store.ts');
const mobileSdkAdapters = [
  signalStore,
  localInitializer,
  path.join(bootstrapDirectory, 'restricted-signal-store.ts'),
];
const vaultNativeProvider = path.join(sourceRoot, 'shared/crypto/vault-native-provider.ts');
const nativeAdmissionProbe = path.join(
  qualification,
  'android/crypto/native-argon2-diagnostics.ts',
);
const engineSource = path.join(packages, 'crypto', 'engine', 'src');
const bunnyUi = path.join(packages, 'bunny-ui', 'src');
const bunnyUiTests = path.join(packages, 'bunny-ui', 'tests');
const independentEngineSources = ['index.ts', 'identity-key-pairs.ts'].map((name) =>
  path.join(engineSource, name),
);
const packageRoots = [
  'bunny-ui',
  'contracts',
  'validation',
  'crypto/core',
  'crypto/backup',
  'crypto/engine',
].map((name) => path.join(packages, name));

function isInside(file, root) {
  return file === root || file.startsWith(root + path.sep);
}

function files(directory) {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    if (entry.name === 'node_modules' || entry.name === 'dist') return [];
    const name = path.join(directory, entry.name);
    return entry.isDirectory() ? files(name) : /\.[cm]?[jt]sx?$/.test(name) ? [name] : [];
  });
}

function imports(file, includeTypes = true, requireLiteral = true, inspect) {
  const source = ts.createSourceFile(
    file,
    readFileSync(file, 'utf8'),
    ts.ScriptTarget.Latest,
    true,
  );
  const result = [];
  function record(argument, typeOnly = false) {
    if (!includeTypes && typeOnly) return;
    if (argument && ts.isStringLiteralLike(argument)) {
      result.push(argument.text);
      inspect?.(argument.text, argument.parent, typeOnly);
    } else if (requireLiteral)
      throw new Error(`${path.relative(repository, file)}: expected a literal module specifier`);
  }
  function visit(node) {
    if (ts.isImportDeclaration(node)) {
      record(node.moduleSpecifier, node.importClause?.isTypeOnly);
    } else if (ts.isExportDeclaration(node) && node.moduleSpecifier) {
      record(node.moduleSpecifier, node.isTypeOnly);
    } else if (ts.isExternalModuleReference(node)) {
      record(node.expression, node.parent.isTypeOnly);
    } else if (ts.isImportTypeNode(node)) {
      record(ts.isLiteralTypeNode(node.argument) ? node.argument.literal : undefined, true);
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
  return result;
}

const sourceFiles = [entry, ...hostConfigurations, ...files(sourceRoot)];
const packageFiles = packageRoots.flatMap((root) => files(path.join(root, 'src')));
const workspaceFiles = new Set([...sourceFiles, ...packageFiles]);
const qualificationFiles = new Set(files(qualification));
const packageEntries = new Map();
for (const root of packageRoots) {
  const { name, exports } = readManifest(root);
  expect(exports?.['.'], name).toBeDefined();
  for (const [subpath, entry] of Object.entries(exports ?? {})) {
    const sourceDirectory = path.join(root, 'src');
    let source;
    if (typeof entry === 'string') {
      expect(entry, `${name} ${subpath}: TypeScript export`).toMatch(/^\.\/src\/.+\.tsx?$/u);
      source = path.resolve(root, entry);
    } else {
      const emitted = /^\.\/dist\/(.+)\.js$/u.exec(entry.import);
      expect(emitted, `${name} ${subpath}: JavaScript export`).not.toBeNull();
      expect(entry.types).toBe(`./dist/${emitted[1]}.d.ts`);
      source = path.join(sourceDirectory, emitted[1] + '.ts');
    }
    expect(isInside(source, sourceDirectory), `${name} ${subpath}: owning source`).toBe(true);
    expect(workspaceFiles.has(source), `${name} ${subpath}: source for export`).toBe(true);
    expect(isInside(realpathSync(source), realpathSync(sourceDirectory)), name).toBe(true);
    packageEntries.set(subpath === '.' ? name : name + subpath.slice(1), source);
  }
}

function readManifest(root) {
  return JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'));
}

function internalPath(file, specifier) {
  if (specifier.startsWith('file:')) return fileURLToPath(specifier);
  if (specifier.startsWith('.') || path.isAbsolute(specifier))
    return path.resolve(path.dirname(file), specifier);
}

function localTarget(file, specifier) {
  const context = `${path.relative(repository, file)} → ${specifier}`;
  const candidate = internalPath(file, specifier);
  if (candidate) {
    expect(isInside(candidate, api), context).toBe(false);
    expect(isInside(candidate, bunnyUiTests), context).toBe(false);
    if (isInside(file, packages)) expect(isInside(candidate, mobile), context).toBe(false);
    const inQualification = isInside(file, qualification);
    if (!inQualification) {
      // Expo reads the Android profile data on the host when resolving the config.
      const readsProfileCatalog = file === expoConfig && candidate === androidProfileCatalog;
      expect(!isInside(candidate, qualification) || readsProfileCatalog, context).toBe(true);
      expect(isInside(candidate, path.join(mobile, 'tests')), context).toBe(false);
    }
    if (isInside(candidate, packages)) {
      const qualificationVector =
        inQualification &&
        candidate.endsWith('.json') &&
        packageRoots.some((root) => isInside(candidate, path.join(root, 'tests/fixtures')));
      expect(
        qualificationVector ||
          packageRoots.some((root) => isInside(file, root) && isInside(candidate, root)),
        `${context}: use the public package export`,
      ).toBe(true);
    }
    const stem = candidate.replace(/\.js$/, '');
    const target = [candidate, stem + '.ts', stem + '.tsx', path.join(candidate, 'index.ts')].find(
      (module) => workspaceFiles.has(module) || (inQualification && qualificationFiles.has(module)),
    );
    if (target) return target;
    // Metro consumes these files as assets, without module imports to follow.
    if (
      /\.(json|jpg|png|webp)$/u.test(candidate) &&
      statSync(candidate, { throwIfNoEntry: false })?.isFile()
    )
      return candidate;
    throw new Error(`${context}: unresolved internal module`);
  }
  if (specifier.startsWith('@bunny-talks/')) {
    const target = packageEntries.get(specifier);
    if (!target) throw new Error(`${context}: unknown or forbidden workspace export`);
    return target;
  }
  if (specifier.startsWith('#')) throw new Error(`${context}: unsupported internal alias`);
}

describe('mobile architecture boundaries', () => {
  it('keeps the diagnostic presentation independent of storage, crypto and scenarios', () => {
    const screen = path.join(mobile, 'qualification/android/crypto/DiagnosticsScreen.tsx');
    expect(imports(screen).sort()).toEqual(['./diagnostic-entry', 'react', 'react-native']);
  });
  it('keeps shared packages independent of both applications', () => {
    for (const file of files(packages)) {
      for (const specifier of imports(file, true, false)) {
        const candidate = internalPath(file, specifier);
        expect(specifier, file).not.toMatch(/^@bunny-talks\/(api|mobile)(\/|$)/u);
        if (candidate) expect(isInside(candidate, path.join(repository, 'apps')), file).toBe(false);
      }
    }
    for (const root of packageRoots) {
      const manifest = readManifest(root);
      for (const key of [
        'dependencies',
        'devDependencies',
        'peerDependencies',
        'optionalDependencies',
      ]) {
        for (const app of ['@bunny-talks/api', '@bunny-talks/mobile'])
          expect(manifest[key] ?? {}, manifest.name).not.toHaveProperty(app);
      }
    }
  });
  it('resolves local imports and keeps qualification independent of the product router', () => {
    for (const file of [...workspaceFiles, ...qualificationFiles]) {
      for (const specifier of imports(file)) {
        const target = localTarget(file, specifier);
        if (qualificationFiles.has(file)) {
          expect(specifier, file).not.toMatch(/^expo-router(?:\/|$)/u);
          if (target) expect(isInside(target, routeRoot), file).toBe(false);
        }
      }
    }
  });
  it('limits the Expo configuration exception to the Android profile data', () => {
    expect(localTarget(expoConfig, './qualification/android/profiles.json')).toBe(
      androidProfileCatalog,
    );
    expect(() => localTarget(entry, './qualification/android/profiles.json')).toThrow();
    expect(() => localTarget(expoConfig, './qualification/android/initialization-entry')).toThrow();
  });
  it('limits Bunny UI to its own sources and React Native presentation dependencies', () => {
    const allowed = ['react', 'react-native'];
    for (const file of packageFiles.filter((file) => isInside(file, bunnyUi))) {
      for (const specifier of imports(file)) {
        const context = `${path.relative(repository, file)} → ${specifier}`;
        if (allowed.includes(specifier)) continue;
        const target = localTarget(file, specifier);
        expect(target && isInside(target, bunnyUi), context).toBe(true);
      }
    }
  });
  it('reserves native Argon2id for the shared provider and synthetic admission probe', () => {
    expect(workspaceFiles.has(vaultNativeProvider), 'shared native provider').toBe(true);
    expect(qualificationFiles.has(nativeAdmissionProbe), 'synthetic native admission probe').toBe(
      true,
    );
    const costlyFunctions = new Map([
      ['createAccountVault', 7],
      ['deriveAuthenticationSecret', 3],
      ['openAccountVaultForAuthentication', 5],
      ['openAccountVaultWithPassword', 4],
      ['openPasswordKeyEnvelope', 4],
      ['rewrapAccountVaultPassword', 6],
      ['rewrapAccountVaultWithCredential', 7],
    ]);
    for (const file of [...sourceFiles, ...qualificationFiles]) {
      imports(file, false, true, (specifier, declaration) => {
        expect(specifier, file).not.toMatch(/^@noble\/hashes\/argon2(?:\.js)?$/u);
        if (specifier === '@sonnetstationsolutions/expo-argon2') {
          expect([vaultNativeProvider, nativeAdmissionProbe], file).toContain(file);
        }
        expect(specifier, file).not.toBe('@bunny-talks/crypto-backup/experimental');
        if (specifier !== '@bunny-talks/crypto-backup') return;
        if (
          ts.isCallExpression(declaration) &&
          declaration.expression.kind === ts.SyntaxKind.ImportKeyword
        ) {
          expect(file).toBe(productBootstrap);
          const modules = declaration.parent;
          const all = modules.parent;
          const awaited = all.parent;
          const binding = awaited.parent;
          expect(
            ts.isArrayLiteralExpression(modules) &&
              ts.isCallExpression(all) &&
              all.expression.getText() === 'Promise.all' &&
              all.arguments[0] === modules &&
              ts.isAwaitExpression(awaited) &&
              ts.isVariableDeclaration(binding) &&
              ts.isArrayBindingPattern(binding.name),
            file,
          ).toBe(true);
          const exports = binding.name.elements[modules.elements.indexOf(declaration)].name;
          expect(ts.isObjectBindingPattern(exports), file).toBe(true);
          expect(
            exports.elements.every(
              (element) => !element.dotDotDotToken && ts.isIdentifier(element.name),
            ),
            file,
          ).toBe(true);
          expect(
            exports.elements
              .map((element) => (element.propertyName ?? element.name).getText())
              .sort(),
            file,
          ).toEqual(['generateRecoveryKey', 'generateVaultId']);
          return;
        }
        expect(ts.isImportDeclaration(declaration), file).toBe(true);
        const bindings = declaration.importClause?.namedBindings;
        expect(bindings && ts.isNamedImports(bindings), file).toBe(true);
        for (const binding of bindings.elements) {
          const imported = (binding.propertyName ?? binding.name).text;
          expect(imported, file).not.toBe('nobleArgon2idProvider');
          const arity = costlyFunctions.get(imported);
          if (arity === undefined) continue;
          function check(node) {
            if (
              ts.isIdentifier(node) &&
              node.text === binding.name.text &&
              node !== binding.name &&
              !ts.isTypeQueryNode(node.parent)
            ) {
              const call = node.parent;
              expect(ts.isCallExpression(call) && call.expression === node, file).toBe(true);
              expect(call.arguments.length, file).toBeGreaterThanOrEqual(arity);
              expect(call.arguments[arity - 1].getText(), file).not.toBe('undefined');
            }
            ts.forEachChild(node, check);
          }
          check(declaration.getSourceFile());
        }
      });
    }
  });
  it('keeps shared and session code independent of the bootstrap domain and product composition', () => {
    const shared = path.join(sourceRoot, 'shared');
    const auth = path.join(sourceRoot, 'auth');
    const vault = path.join(sourceRoot, 'vault');
    const accessPresentation = ['access-progress.ts', 'AccessFormScreen.tsx'].map((name) =>
      path.join(sourceRoot, 'access', name),
    );
    const accessScreens = [
      path.join(auth, 'LoginScreen.tsx'),
      path.join(bootstrapDirectory, 'FirstDeviceAccessScreen.tsx'),
    ];
    for (const file of sourceFiles) {
      const allowed = isInside(file, shared)
        ? [shared]
        : isInside(file, auth)
          ? [auth, shared]
          : isInside(file, vault)
            ? [vault, auth, shared]
            : undefined;
      if (!allowed) continue;
      for (const specifier of imports(file)) {
        const target = localTarget(file, specifier);
        if (accessScreens.includes(file) && accessPresentation.includes(target)) continue;
        if (target && isInside(target, mobile))
          expect(
            allowed.some((root) => isInside(target, root)),
            `${file} → ${specifier}`,
          ).toBe(true);
      }
    }
  });
  it('installs native randomness before loading the application', () => {
    expect(imports(entry)).toEqual(['./src/shared/crypto/random-provider', 'expo-router/entry']);
    expect(imports(path.join(qualification, 'ios/initialization-entry.tsx'), false)[0]).toBe(
      '../../src/shared/crypto/random-provider',
    );
  });
  it('keeps the SDK and native KDF out of eager product, session and reservation imports', () => {
    const visited = new Set();
    function visit(file) {
      if (visited.has(file)) return;
      visited.add(file);
      imports(file, false, true, (specifier, declaration) => {
        if (
          ts.isCallExpression(declaration) &&
          declaration.expression.kind === ts.SyntaxKind.ImportKeyword
        )
          return;
        expect(specifier, file).not.toMatch(
          /^(?:@open-e2ee\/|@sonnetstationsolutions\/expo-argon2|@bunny-talks\/open-e2ee-14-4)/u,
        );
        const target = localTarget(file, specifier);
        if (workspaceFiles.has(target)) visit(target);
      });
    }
    visit(entry);
    for (const route of files(routeRoot)) visit(route);
    for (const lazy of [bootstrapFacade, bootstrapRuntime, localInitializer, signalStore])
      expect(visited.has(lazy), lazy).toBe(false);
    visit(bootstrapFacade);
    visit(signalStore);
  });
  it('keeps the bootstrap workflow and raw identity validation independent of OpenE2EE', () => {
    const backup = path.join(packages, 'crypto', 'backup', 'src');
    const codec = new Set(['base64url-encoding.ts', 'base64url.ts']);
    const visited = new Set();
    function visit(file) {
      if (visited.has(file)) return;
      visited.add(file);
      if (isInside(file, backup)) expect(codec.has(path.basename(file)), file).toBe(true);
      if (isInside(file, bootstrapDirectory)) {
        expect(path.basename(file), file).not.toMatch(
          /^(?:expo-(?:bootstrap-runtime|local-store)|local-crypto-initialization|restricted-signal-store)\.ts$/u,
        );
      }
      for (const specifier of imports(file)) {
        expect(specifier, file).not.toMatch(
          /^(?:@open-e2ee\/signal-protocol-sdk|@bunny-talks\/open-e2ee-14-4)(?:\/|$)/u,
        );
        const target = localTarget(file, specifier);
        if (target && isInside(target, engineSource)) {
          expect(independentEngineSources, `${file} → ${specifier}`).toContain(target);
        }
        if (workspaceFiles.has(target)) visit(target);
      }
    }
    visit(path.join(bootstrapDirectory, 'initial-device-bootstrap-workflow.ts'));
    for (const file of independentEngineSources) visit(file);
  });
  it('limits the application facade to the bootstrap runtime composition', () => {
    const destinations = imports(bootstrapFacade).map((specifier) =>
      localTarget(bootstrapFacade, specifier),
    );
    expect(destinations).toContain(bootstrapRuntime);
    for (const forbidden of [
      localInitializer,
      path.join(bootstrapDirectory, 'restricted-signal-store.ts'),
      vaultNativeProvider,
    ]) {
      expect(destinations, `${bootstrapFacade} → ${forbidden}`).not.toContain(forbidden);
    }
  });
  it('reserves the initializer and workflow wiring for the bootstrap composition', () => {
    const workflow = path.join(bootstrapDirectory, 'initial-device-bootstrap-workflow.ts');
    for (const file of sourceFiles) {
      imports(file, true, true, (specifier, declaration, typeOnly) => {
        const target = localTarget(file, specifier);
        const context = `${file} → ${specifier}`;
        if ((target === workflow || target === bootstrapRuntime) && !typeOnly) {
          expect(file, context).toBe(bootstrapFacade);
          expect(
            ts.isCallExpression(declaration) &&
              declaration.expression.kind === ts.SyntaxKind.ImportKeyword,
            context,
          ).toBe(true);
        }
        if (target !== localInitializer) return;
        expect(file, context).toBe(bootstrapRuntime);
        if (ts.isImportDeclaration(declaration)) {
          const clause = declaration.importClause;
          const bindings = clause?.namedBindings;
          expect(bindings && !clause.name && ts.isNamedImports(bindings), context).toBe(true);
          for (const binding of bindings.elements) {
            expect(
              [
                'createExistingBootstrapMetadataCapability',
                'initializeLocalCrypto',
                'inspectExistingLocalInitialization',
              ],
              context,
            ).toContain((binding.propertyName ?? binding.name).text);
          }
        } else {
          const bindings = ts.isExportDeclaration(declaration) && declaration.exportClause;
          expect(bindings && ts.isNamedExports(bindings), context).toBe(true);
          for (const binding of bindings.elements) {
            expect((binding.propertyName ?? binding.name).text, context).toBe(
              'isOwnedBootstrapCapability',
            );
          }
        }
      });
    }
  });
  it('limits direct SDK and engine adapter imports to the mobile crypto adapters', () => {
    for (const file of sourceFiles) {
      for (const specifier of imports(file)) {
        const target = localTarget(file, specifier);
        if (
          /^(?:@open-e2ee\/signal-protocol-sdk|@bunny-talks\/open-e2ee-14-4)(?:\/|$)/u.test(
            specifier,
          ) ||
          (target && isInside(target, engineSource) && !independentEngineSources.includes(target))
        ) {
          expect(mobileSdkAdapters, `${file} → ${specifier}`).toContain(file);
        }
      }
    }
  });
  it('keeps qualification code outside the application import graph', () => {
    const experimental = [
      'account-vault-v1.json',
      'key-envelope-recovery.json',
      'native-vault-v1.json',
      'password-derivation-v1.json',
    ];
    const visited = new Set();
    function visitProduct(file) {
      if (visited.has(file)) return;
      expect(hostConfigurations, file).not.toContain(file);
      visited.add(file);
      const source = readFileSync(file, 'utf8');
      for (const marker of experimental) expect(source, file).not.toContain(marker);
      for (const specifier of imports(file, false)) {
        expect(specifier, file).not.toMatch(/^@bunny-talks\/open-e2ee-14-4(?:\/|$)/u);
        if (/^@open-e2ee\/signal-protocol-sdk(?:\/|$)/u.test(specifier))
          expect(
            [...mobileSdkAdapters, path.join(engineSource, 'identity-import.ts')],
            file,
          ).toContain(file);
        const target = localTarget(file, specifier);
        if (target && isInside(target, bootstrapDirectory) && !isInside(file, bootstrapDirectory)) {
          const allowed =
            file === path.join(routeRoot, 'login.tsx')
              ? [productBootstrap, path.join(bootstrapDirectory, 'FirstDeviceAccessScreen.tsx')]
              : file === path.join(sourceRoot, 'profile', 'product-profile.ts')
                ? [productBootstrap]
                : [];
          expect(allowed, `${file} → ${specifier}`).toContain(target);
        }
        if (workspaceFiles.has(target)) visitProduct(target);
      }
    }
    visitProduct(entry);
    for (const route of files(routeRoot)) visitProduct(route);
  });
  it.each([
    ['initialization', ['./initialization/InitializationApp']],
    [
      'synthetic',
      [
        'react-native-safe-area-context',
        './crypto/DiagnosticsScreen',
        './crypto/native-argon2-diagnostics',
      ],
    ],
  ])(
    'installs randomness before starting Android %s qualification',
    (profile, importsAfterExpo) => {
      expect(imports(path.join(qualification, `android/${profile}-entry.tsx`))).toEqual([
        '../../src/shared/crypto/random-provider',
        'expo',
        ...importsAfterExpo,
      ]);
    },
  );
  it('keeps construction, network and raw storage access outside the first-device screen', () => {
    const screen = path.join(
      qualification,
      'android/initialization/InitialDeviceQualificationApp.tsx',
    );
    const runtimeImports = imports(screen, false);
    expect(runtimeImports).toContain('../../initialization/initial-device-qualification-host');
    expect(
      runtimeImports.some((specifier) =>
        /\/initial-device-application(?:\.[jt]s)?$/u.test(specifier),
      ),
    ).toBe(false);
    for (const specifier of runtimeImports) {
      expect(specifier).not.toMatch(
        /^(?:expo-sqlite|expo-secure-store|@bunny-talks\/crypto-engine|@open-e2ee\/signal-protocol-sdk)(?:\/|$)/u,
      );
      const target = localTarget(screen, specifier);
      if (target && isInside(target, path.join(sourceRoot, 'vault', 'bootstrap'))) {
        expect(path.basename(target)).not.toMatch(
          /^(?:local-crypto-initialization|local-bootstrap-capabilities|expo-(?:local-store|bootstrap-runtime)|restricted-signal-store|bootstrap-operation-(?:metadata|persistence))\.ts$/u,
        );
      }
    }
    const source = ts.createSourceFile(
      screen,
      readFileSync(screen, 'utf8'),
      ts.ScriptTarget.Latest,
    );
    function visit(node) {
      if (ts.isCallExpression(node)) {
        const callable = node.expression;
        expect(ts.isIdentifier(callable) && callable.text === 'fetch').toBe(false);
        expect(ts.isPropertyAccessExpression(callable) && callable.name.text === 'fetch').toBe(
          false,
        );
      }
      ts.forEachChild(node, visit);
    }
    visit(source);
  });
  it('has no cycles among mobile sources and workspace package imports', () => {
    const visited = new Set();
    const active = new Set();
    function visit(file) {
      expect(active.has(file), `Import cycle at ${path.relative(mobile, file)}`).toBe(false);
      if (visited.has(file)) return;
      active.add(file);
      for (const specifier of imports(file)) {
        const target = localTarget(file, specifier);
        if (workspaceFiles.has(target)) visit(target);
      }
      active.delete(file);
      visited.add(file);
    }
    workspaceFiles.forEach(visit);
  });
});
