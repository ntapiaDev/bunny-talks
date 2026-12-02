import { spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { constants } from 'node:os';
import { join } from 'node:path';
import process from 'node:process';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath, URL } from 'node:url';

import { openDevelopmentWorkspace } from '../../../scripts/dev-workspace.mjs';
import {
  closeGroup,
  developmentEnv,
  hasOwnedListener,
  initializationMetroSocket,
  listeners,
  metroPorts,
  openControl,
  watchSupervisor,
} from '../../../scripts/dev-startup.mjs';

/* global AbortController */

const root = fileURLToPath(new URL('../../../', import.meta.url));
const mobile = join(root, 'apps/mobile');
const port = metroPorts.initialization;
const reader = initializationMetroSocket(root);
const profileEnv = {
  BUNNY_CRYPTO_QUALIFICATION: 'initialization',
  EXPO_PUBLIC_BUNNY_CRYPTO_QUALIFICATION: 'initialization',
  EXPO_PUBLIC_BUNNY_INITIALIZATION_HTTPS_ORIGIN: 'https://10.0.2.2:30443',
};

function assertProfile() {
  const { profiles } = JSON.parse(
    readFileSync(join(mobile, 'qualification/android/profiles.json'), 'utf8'),
  );
  const profile = profiles['initialization-https'];
  if (
    profile?.metroPort !== port ||
    profile.package !== 'fr.bunnytalks.mobile.cryptoinitialization' ||
    profile.crypto !== 'initialization' ||
    profile.https !== true ||
    profile.variant !== 'debug' ||
    !existsSync(join(mobile, 'qualification/crypto/entry.tsx')) ||
    Object.entries(profileEnv).some(
      ([name, value]) => process.env[name] !== undefined && process.env[name] !== value,
    ) ||
    process.env.BUNNY_CRYPTO_HISTORICAL_REQUALIFICATION !== undefined ||
    process.env.BUNNY_CRYPTO_HISTORICAL_ENTRY !== undefined
  ) {
    throw new Error('Inconsistent Metro Initialization HTTPS profile.');
  }
}

async function assertMetroStopped() {
  if ((await listeners(port)).length)
    throw new Error(`Metro Initialization port ${port} is already in use.`);
  if (await openControl('\0' + reader, 'outputs'))
    throw new Error('Metro Initialization is still running or stopping.');
}

const stop = new AbortController();
let child;
let finished;
let workspace;
let interrupted;
const signals = ['SIGINT', 'SIGTERM', 'SIGHUP'];
const interrupt = (signal) => {
  interrupted = signal;
  stop.abort();
  if (child) closeGroup(child, signal);
};
for (const signal of signals) process.once(signal, interrupt);

try {
  if (process.argv.length !== 2) throw new Error('Usage: pnpm dev:metro:initialization');
  assertProfile();
  await assertMetroStopped();
  workspace = await openDevelopmentWorkspace(root, stop.signal);
  await assertMetroStopped();
  await workspace.prepare('metro');
  workspace.verify();
  await assertMetroStopped();
  assertProfile();
  stop.signal.throwIfAborted();
  child = spawn(
    process.execPath,
    [
      '--import',
      watchSupervisor,
      join(mobile, 'node_modules/expo/bin/cli'),
      'start',
      '--dev-client',
      '--localhost',
      '--port',
      String(port),
      '--max-workers',
      '1',
    ],
    {
      cwd: mobile,
      detached: true,
      env: {
        ...developmentEnv,
        ...profileEnv,
        EXPO_OFFLINE: '1',
        EXPO_NO_DOTENV: '1',
        EXPO_NO_GIT_STATUS: '1',
        BUNNY_DEV_SUPERVISED: '1',
        BUNNY_DEV_OUTPUTS_SOCKET: reader,
      },
      stdio: ['ignore', 'pipe', 'inherit', 'ipc'],
    },
  );
  child.stdout.pipe(process.stdout, { end: false });
  let exit;
  finished = new Promise((resolve) => {
    child.once('error', () => {
      exit = { code: 1 };
      resolve(exit);
    });
    child.once('exit', (code, signal) => {
      exit = { code: code ?? 128 + constants.signals[signal] };
      resolve(exit);
    });
  });
  const deadline = Date.now() + 30000;
  while (!(await hasOwnedListener(port, child))) {
    if (exit) {
      process.exitCode = exit.code || 1;
      throw new Error(`Expo exited before opening its loopback listener on ${port}.`);
    }
    if (Date.now() >= deadline)
      throw new Error(`Expo did not open its loopback listener on ${port}.`);
    await delay(150, undefined, { signal: stop.signal });
  }
  workspace.verify();
  await workspace.close();
  workspace = undefined;
  process.exitCode = (await finished).code;
} catch (error) {
  if (!interrupted) process.stderr.write(`${error.message}\n`);
  process.exitCode ||= interrupted ? 128 + constants.signals[interrupted] : 1;
} finally {
  if (child?.exitCode === null && child.signalCode === null) {
    if (!interrupted) closeGroup(child, 'SIGTERM');
    await Promise.race([finished, delay(3500, undefined, { ref: false })]);
    if (child.exitCode === null && child.signalCode === null) closeGroup(child, 'SIGKILL');
  }
  await finished;
  await workspace?.close();
  for (const signal of signals) process.removeListener(signal, interrupt);
}
