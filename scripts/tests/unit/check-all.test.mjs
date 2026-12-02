import process from 'node:process';

import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { checkAll } from '../../check-all.mjs';
import { prepareCheckWorkspace } from '../../check-workspace.mjs';

/* global AbortController */

vi.mock(import('../../check-workspace.mjs'), () => ({ prepareCheckWorkspace: vi.fn() }));

let events, abort, workspace, output;
beforeEach(() => {
  events = [];
  abort = new AbortController();
  workspace = {
    env: { HOME: '/private/home', PRISMA_SCHEMA_ENGINE_BINARY: '/private/prisma' },
    run: vi.fn((label) => events.push(label)),
    stop: vi.fn(() => events.push('stop')),
    remove: vi.fn(() => events.push('remove')),
  };
  vi.mocked(prepareCheckWorkspace).mockReset().mockResolvedValue(workspace);
  output = vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
});

afterEach(() => vi.restoreAllMocks());

it('runs the existing pnpm commands in order in one isolated copy', async () => {
  await checkAll('/active', abort.signal);
  expect(prepareCheckWorkspace).toHaveBeenCalledExactlyOnceWith('/active', abort.signal, 'all');
  expect(workspace.run.mock.calls.map(([, command]) => command)).toEqual([
    ['pnpm', '--filter', '@bunny-talks/api', 'prisma:generate'],
    ['pnpm', '-r', '--filter', './packages/**', '--if-present', 'build'],
    ['pnpm', 'typecheck'],
    ['pnpm', 'lint'],
    ['pnpm', 'format:check'],
    ['pnpm', 'test'],
    ['pnpm', '--filter', '@bunny-talks/api', 'build'],
    [
      'pnpm',
      '--filter',
      '@bunny-talks/api',
      'exec',
      'vitest',
      'run',
      'tests/integration/http/compiled-esm.test.mjs',
    ],
  ]);
  expect(
    workspace.run.mock.calls.every(
      ([, , env]) => env.HOME === '/private/home' && env.EXPO_NO_DOTENV === '1',
    ),
  ).toBe(true);
  expect(workspace.run.mock.calls.map(([, , , options]) => options?.timeout)).toEqual([
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    240000,
    undefined,
    undefined,
  ]);
  expect(events.slice(-2)).toEqual(['stop', 'remove']);
  expect(output).toHaveBeenCalledWith(expect.stringContaining('NOT_RUN: PostgreSQL integration'));
});

it('reports the remaining phases and cleans the copy after the first command fails', async () => {
  workspace.run.mockImplementationOnce(() => {
    throw new Error('Prisma failed');
  });
  await expect(checkAll('/active', abort.signal)).rejects.toThrow('Prisma failed');
  expect(workspace.run).toHaveBeenCalledOnce();
  expect(events).toEqual(['stop', 'remove']);
  expect(output).toHaveBeenCalledWith(
    expect.stringContaining(
      'NOT_RUN: Package compilation, TypeScript, ESLint, Prettier, Workspace tests, API compilation, API ESM tests',
    ),
  );
});

it('runs no phase when the offline preparation fails', async () => {
  vi.mocked(prepareCheckWorkspace).mockRejectedValueOnce(new Error('Offline pnpm install failed.'));
  await expect(checkAll('/active', abort.signal)).rejects.toThrow('Offline pnpm install failed.');
  expect(workspace.run).not.toHaveBeenCalled();
  expect(output).toHaveBeenCalledWith(
    expect.stringContaining('NOT_RUN: Prisma generation, Package compilation'),
  );
});
