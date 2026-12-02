import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  copyFileSync,
  cpSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, relative } from 'node:path';
import process from 'node:process';

import {
  controlDirectory,
  developmentEnv,
  developmentIdentity,
  initializationMetroSocket,
  listeners,
  metroPorts,
  openControl,
  startStartupGuard,
} from './dev-startup.mjs';

const api = 'apps/api';
const mobile = 'apps/mobile';
const generated = `${api}/generated/prisma`;
const projectFiles = ['package.json', 'tsconfig.json'];
const typescript = ['tsconfig.base.json', 'tsconfig.node.json'];
const packagePaths = [
  'packages/contracts',
  'packages/validation',
  'packages/crypto/backup',
  'packages/crypto/core',
  'packages/crypto/engine',
];
const dependencyInputs = (paths) =>
  paths.flatMap((path) => [`${path}/package.json`, `${path}/dist`]);

function assertWorkspaceCoverage(root, plan) {
  const workspaces = JSON.parse(
    execFileSync('pnpm', ['list', '--recursive', '--depth', '-1', '--json'], {
      cwd: root,
      env: developmentEnv,
      encoding: 'utf8',
      timeout: 10000,
    }),
  );
  const actual = new Set(workspaces.map(({ path }) => relative(root, path)));
  const planned = new Set(['', api, mobile, ...plan.map(({ path }) => path)]);
  const unplanned = [...actual].filter((path) => !planned.has(path));
  const undeclared = [...planned].filter((path) => !actual.has(path));
  if (unplanned.length || undeclared.length)
    throw new Error(
      `Workspace inventory does not match the check plan. Unplanned: ${unplanned.join(', ') || 'none'}. Undeclared: ${undeclared.join(', ') || 'none'}.`,
    );
}

function fingerprint(root, paths) {
  const hash = createHash('sha256');
  function include(path) {
    const stat = lstatSync(join(root, path), { throwIfNoEntry: false });
    hash.update(JSON.stringify([path, stat?.isDirectory() ? 'directory' : stat?.size]) + '\n');
    if (!stat) return;
    if (stat.isDirectory()) {
      for (const name of readdirSync(join(root, path)).sort()) include(join(path, name));
    } else if (stat.isFile()) hash.update(readFileSync(join(root, path)));
    else throw new Error(`Unexpected build input or output type: ${path}.`);
  }
  for (const path of paths) include(path);
  return hash.digest('hex');
}

function tree(path) {
  if (!lstatSync(path, { throwIfNoEntry: false })?.isDirectory()) return null;
  return fingerprint(path, ['.']);
}

function safeDirectory(path) {
  mkdirSync(path, { recursive: true, mode: 0o700 });
  const info = lstatSync(path);
  if (!info.isDirectory() || info.uid !== process.getuid() || info.mode & 0o022)
    throw new Error(`Unsafe build directory: ${path}.`);
}

function packagePlan(application, manifest) {
  const packages = new Map(packagePaths.map((path) => [manifest(path).name, path]));
  const plan = [];
  const active = new Set();
  const completed = new Map();
  const visit = (path) => {
    if (completed.has(path)) return completed.get(path);
    if (active.has(path)) throw new Error(`Cyclic workspace dependency: ${path}.`);
    active.add(path);
    const inputs = manifest(path);
    const upstream = new Set();
    for (const [name, version] of Object.entries({
      ...inputs.dependencies,
      ...inputs.devDependencies,
    })) {
      if (!version.startsWith('workspace:')) continue;
      const dependency = packages.get(name);
      if (!dependency) throw new Error(`Unmanaged workspace dependency of ${path}: ${name}.`);
      for (const ancestor of visit(dependency)) upstream.add(ancestor);
      upstream.add(dependency);
    }
    active.delete(path);
    const dependencies = [...upstream];
    completed.set(path, dependencies);
    if (path !== application) plan.push({ path, name: inputs.name, upstream: dependencies });
    return dependencies;
  };
  visit(application);
  return plan;
}

function publishDirectory(source, destination) {
  const old = lstatSync(destination, { throwIfNoEntry: false });
  if (old && (!old.isDirectory() || old.uid !== process.getuid()))
    throw new Error(`Unsafe build output: ${destination}.`);
  const backup = `${source}.previous`;
  if (old) renameSync(destination, backup);
  try {
    renameSync(source, destination);
  } catch (error) {
    if (old) renameSync(backup, destination);
    throw error;
  }
  if (old) rmSync(backup, { recursive: true });
}

export async function openDevelopmentWorkspace(root, signal) {
  const guard = startStartupGuard(developmentIdentity(root) + '-api-build', {
    cwd: root,
    env: developmentEnv,
    signal,
  });
  const stages = [];
  async function close() {
    // The guard waits for its compiler group before stage directories can be removed.
    await guard.close();
    for (const stage of stages) rmSync(stage, { recursive: true, force: true });
  }
  try {
    const work = await guard.ready;
    const metadata = join(root, '.tmp');
    safeDirectory(metadata);
    const stamp = join(metadata, 'dev-build.json');
    const info = lstatSync(stamp, { throwIfNoEntry: false });
    if (info && (!info.isFile() || info.uid !== process.getuid()))
      throw new Error('Unsafe workspace build record.');
    let items = {};
    if (info) {
      const content = readFileSync(stamp, 'utf8');
      try {
        const record = JSON.parse(content);
        if (
          record?.version === 1 &&
          record.items &&
          typeof record.items === 'object' &&
          !Array.isArray(record.items)
        )
          items = record.items;
      } catch {
        // A malformed record cannot attest any outputs.
      }
    }

    const manifest = (path) => JSON.parse(readFileSync(join(root, path, 'package.json'), 'utf8'));
    const manifests = [api, mobile, ...packagePaths].map((path) => `${path}/package.json`);
    const planFingerprint = fingerprint(root, manifests);
    const mobilePlan = packagePlan(mobile, manifest);
    const apiPlan = packagePlan(api, manifest);
    const applicationPlan = [
      ...new Map([...apiPlan, ...mobilePlan].map((item) => [item.path, item])).values(),
    ];
    const apiPackages = new Set(apiPlan.map(({ path }) => path));
    const mobilePackages = new Set(mobilePlan.map(({ path }) => path));
    const common = ['pnpm-lock.yaml', 'pnpm-workspace.yaml', 'package.json', ...typescript];
    const tool = 'node_modules/typescript/package.json';
    const prismaTooling = [
      `${api}/node_modules/prisma/package.json`,
      `${api}/node_modules/@prisma/client/package.json`,
    ];
    const projectInputs = (path) => [...projectFiles, 'src'].map((name) => `${path}/${name}`);
    const selected = [];

    function current(output, inputs) {
      return {
        inputs: createHash('sha256')
          .update(process.version)
          .update(fingerprint(root, inputs))
          .digest('hex'),
        outputs: tree(join(root, output)),
      };
    }

    function matches(output, actual) {
      return (
        actual.outputs !== null &&
        items[output]?.inputs === actual.inputs &&
        items[output]?.outputs === actual.outputs
      );
    }

    function verifyPlan() {
      signal.throwIfAborted();
      if (fingerprint(root, manifests) !== planFingerprint)
        throw new Error('Workspace manifests changed during preparation. Run the command again.');
    }

    function save(output, attestation) {
      const stage = mkdtempSync(join(metadata, '.dev-build-'));
      try {
        items[output] = attestation;
        writeFileSync(join(stage, 'record'), JSON.stringify({ version: 1, items }) + '\n', {
          mode: 0o600,
        });
        renameSync(join(stage, 'record'), stamp);
      } finally {
        rmSync(stage, { recursive: true, force: true });
      }
    }

    async function prepareOutput(output, inputs, update) {
      const before = current(output, inputs);
      if (!matches(output, before)) {
        const unchanged = (expectedOutputs = before.outputs) => {
          verifyPlan();
          const now = current(output, inputs);
          if (before.inputs !== now.inputs || expectedOutputs !== now.outputs)
            throw new Error(
              `Inputs or outputs changed during preparation of ${output}. Run the command again.`,
            );
        };
        const outputs = await update(unchanged);
        if (!outputs) throw new Error(`Missing build output: ${output}.`);
        unchanged(outputs);
        save(output, { inputs: before.inputs, outputs });
      }
      selected.push({ output, inputs });
    }

    async function assertUnused(path) {
      const directory = controlDirectory(root);
      const readByApi = path === api || apiPackages.has(path);
      const readByMetro = mobilePackages.has(path);
      for (const [profile, label] of [
        ['permanent', 'Standard'],
        ['qualification', 'Qualification'],
      ]) {
        if (!readByApi && !(profile === 'permanent' && readByMetro)) continue;
        const state = await openControl(join(directory, `${profile}.sock`), 'outputs');
        if (state && state.readsOutputs !== false)
          throw new Error(
            `${path}/dist is needed by the ${label} supervisor. Stop it before rebuilding.`,
          );
      }
      if (readByMetro) {
        if (await openControl('\0' + initializationMetroSocket(root), 'outputs'))
          throw new Error(
            `${path}/dist is needed by Metro Initialization. Wait for it to stop before rebuilding.`,
          );
        for (const port of Object.values(metroPorts)) {
          if ((await listeners(port)).length)
            throw new Error(
              `${path}/dist may be in use by Metro on port ${port}. Stop that Metro before rebuilding.`,
            );
        }
      }
    }

    async function preparePrisma(allowPublish) {
      const inputs = [
        ...common,
        ...prismaTooling,
        `${api}/prisma/schema.prisma`,
        ...projectFiles.map((name) => `${api}/${name}`),
      ];
      await prepareOutput(generated, inputs, async (unchanged) => {
        const scratch = join(work, api);
        mkdirSync(join(scratch, 'prisma'), { recursive: true });
        for (const path of [
          ...typescript,
          ...projectFiles.map((name) => `${api}/${name}`),
          `${api}/prisma/schema.prisma`,
        ])
          copyFileSync(join(root, path), join(work, path));
        const config = join(scratch, 'prisma.config.mjs');
        writeFileSync(config, "export default { schema: './prisma/schema.prisma' };\n");
        const output = join(work, generated);
        await guard.run(
          'Prisma client generation',
          [join(root, api, 'node_modules/.bin/prisma'), 'generate', '--config', config],
          { ...developmentEnv, PRISMA_GENERATE_SKIP_AUTOINSTALL: '1' },
          { cwd: scratch, quiet: true },
        );
        unchanged();
        if (!lstatSync(join(output, 'client.ts'), { throwIfNoEntry: false })?.isFile())
          throw new Error('Prisma did not generate the expected client.');
        const canonical = tree(output);
        if (canonical === tree(join(root, generated))) return canonical;
        if (!allowPublish)
          throw new Error(
            'Prisma client is missing or out of date. Run pnpm check before starting the API.',
          );
        const parent = join(root, dirname(generated));
        safeDirectory(parent);
        const stage = mkdtempSync(join(parent, '.bunny-build-'));
        stages.push(stage);
        cpSync(output, stage, { recursive: true });
        unchanged();
        if (tree(stage) !== canonical) throw new Error('Prisma client copy failed verification.');
        publishDirectory(stage, join(root, generated));
        process.stdout.write('Generated Prisma client.\n');
        return canonical;
      });
    }

    async function preparePackages(packages) {
      for (const { path, name, upstream } of packages) {
        await prepareOutput(
          `${path}/dist`,
          [...common, tool, ...projectInputs(path), ...dependencyInputs(upstream)],
          async (unchanged) => {
            await assertUnused(path);
            const stage = mkdtempSync(join(root, path, '.bunny-build-'));
            stages.push(stage);
            await guard.run(`Build ${name}`, [
              'pnpm',
              '--filter',
              name,
              'run',
              'build',
              '--outDir',
              stage,
            ]);
            for (const entry of Object.values(manifest(path).exports)) {
              for (const filename of [entry.types, entry.import]) {
                if (
                  !filename?.startsWith('./dist/') ||
                  !lstatSync(join(stage, filename.slice(7)), { throwIfNoEntry: false })?.isFile()
                )
                  throw new Error(`Missing export from ${name}: ${filename}.`);
              }
            }
            await assertUnused(path);
            unchanged();
            const outputs = tree(stage);
            publishDirectory(stage, join(root, path, 'dist'));
            return outputs;
          },
        );
      }
    }

    return {
      run: guard.run,
      close,
      async prepare(target) {
        if (target === 'check') assertWorkspaceCoverage(root, applicationPlan);
        if (target !== 'metro') await preparePrisma(target === 'check');
        await preparePackages(
          { api: apiPlan, standard: applicationPlan, check: applicationPlan, metro: mobilePlan }[
            target
          ],
        );
        if (target === 'api' || target === 'standard') {
          await prepareOutput(
            `${api}/dist`,
            [
              ...common,
              tool,
              ...projectInputs(api),
              `${api}/scripts/build.mjs`,
              generated,
              ...dependencyInputs(apiPlan.map(({ path }) => path)),
            ],
            async (unchanged) => {
              await assertUnused(api);
              unchanged();
              // The existing API build cleans its destination before emitting.
              await guard.run('API build', [
                'pnpm',
                '--filter',
                '@bunny-talks/api',
                'run',
                'build',
              ]);
              return tree(join(root, api, 'dist'));
            },
          );
        }
      },
      verify() {
        verifyPlan();
        for (const { output, inputs } of selected) {
          if (!matches(output, current(output, inputs)))
            throw new Error(`Inputs or outputs changed for ${output}. Run the command again.`);
        }
      },
    };
  } catch (error) {
    await close();
    throw error;
  }
}
