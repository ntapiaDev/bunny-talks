import { execFileSync } from 'node:child_process';
import process from 'node:process';
import { fileURLToPath, URL } from 'node:url';
import { expect, it } from 'vitest';

it('opens and uses a recovery publication in a process that refuses OpenE2EE', () => {
  const scenario = fileURLToPath(
    new URL('./fixtures/engine-independent-bootstrap.mjs', import.meta.url),
  );
  expect(
    execFileSync(process.execPath, ['--experimental-transform-types', scenario], {
      encoding: 'utf8',
      timeout: 15_000,
    }).trim(),
  ).toBe('OpenE2EE excluded during recovery and bootstrap workflow');
}, 20_000);
