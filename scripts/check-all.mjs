import process from 'node:process';

import { prepareCheckWorkspace } from './check-workspace.mjs';

const api = ['--filter', '@bunny-talks/api'];

export async function checkAll(root, signal) {
  const pending = [
    ['Prisma generation', ...api, 'prisma:generate'],
    ['Package compilation', '-r', '--filter', './packages/**', '--if-present', 'build'],
    ['TypeScript', 'typecheck'],
    ['ESLint', 'lint'],
    ['Prettier', 'format:check'],
    ['Workspace tests', 'test'],
    ['API compilation', ...api, 'build'],
    [
      'API ESM tests',
      ...api,
      'exec',
      'vitest',
      'run',
      'tests/integration/http/compiled-esm.test.mjs',
    ],
  ];
  let workspace;
  try {
    workspace = await prepareCheckWorkspace(root, signal, 'all');
    const env = {
      ...workspace.env,
      EXPO_OFFLINE: '1',
      EXPO_NO_DOTENV: '1',
      EXPO_NO_GIT_STATUS: '1',
    };
    while (pending.length) {
      signal.throwIfAborted();
      const [label, ...args] = pending.shift();
      process.stdout.write(`${label}\n`);
      // Root tooling and recursive workspace tests share the same pnpm invocation.
      const options = args[0] === 'test' ? { timeout: 240000 } : undefined;
      await workspace.run(label, ['pnpm', ...args], env, options);
    }
  } finally {
    if (pending.length)
      process.stdout.write(`NOT_RUN: ${pending.map(([label]) => label).join(', ')}\n`);
    process.stdout.write(
      'NOT_RUN: PostgreSQL integration (pnpm check postgres); Metro and specialized qualification (6B matrix).\n',
    );
    await workspace?.stop();
    workspace?.remove();
  }
}
