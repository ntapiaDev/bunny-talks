import process from 'node:process';
import { fileURLToPath, URL } from 'node:url';

import { openDevelopmentWorkspace } from './dev-workspace.mjs';

/* global AbortController */

const root = fileURLToPath(new URL('../', import.meta.url));
const stop = new AbortController();
const interrupt = () => stop.abort();
process.once('SIGINT', interrupt);
process.once('SIGTERM', interrupt);

let workspace;
try {
  if (process.argv.length === 3 && process.argv[2] === 'postgres') {
    const { checkPostgres } = await import('./check-postgres.mjs');
    await checkPostgres(root, stop.signal);
  } else if (process.argv.length === 3 && process.argv[2] === 'all') {
    const { checkAll } = await import('./check-all.mjs');
    await checkAll(root, stop.signal);
  } else {
    if (process.argv.length !== 2) throw new Error('Usage: pnpm check [all|postgres]');
    workspace = await openDevelopmentWorkspace(root, stop.signal);
    await workspace.prepare('check');
    workspace.verify();
    for (const command of ['typecheck', 'lint', 'format:check']) {
      await workspace.run(command, ['pnpm', command]);
      workspace.verify();
    }
  }
} catch (error) {
  process.stderr.write(`${error.message}\n`);
  process.exitCode = 1;
} finally {
  await workspace?.close();
  process.removeListener('SIGINT', interrupt);
  process.removeListener('SIGTERM', interrupt);
}
