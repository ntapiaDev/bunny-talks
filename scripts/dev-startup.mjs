import { execFile, fork, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { on, once } from 'node:events';
import { lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { createConnection, createServer } from 'node:net';
import { join } from 'node:path';
import process from 'node:process';
import { setTimeout as delay } from 'node:timers/promises';
import { pathToFileURL, URL } from 'node:url';
import { promisify } from 'node:util';

/* global AbortController, AbortSignal */

const execute = promisify(execFile);

export const metroPorts = { standard: 8082, initialization: 8083 };

export const developmentEnv = Object.fromEntries(
  ['HOME', 'PATH', 'USER', 'LOGNAME', 'LANG']
    .filter((key) => process.env[key] !== undefined)
    .map((key) => [key, process.env[key]]),
);

// The detached service's IPC pipe closes if its supervisor dies unexpectedly.
export const watchSupervisor =
  'data:text/javascript,' +
  encodeURIComponent(
    `import process from 'node:process';
  import { once } from 'node:events';
  import { createServer } from 'node:net';
  if (process.env.BUNNY_DEV_SUPERVISED === '1' && process.channel) {
    delete process.env.BUNNY_DEV_SUPERVISED;
    process.on('disconnect', () => process.kill(-process.pid, 'SIGKILL'));
    process.channel.unref();
    const address = process.env.BUNNY_DEV_OUTPUTS_SOCKET;
    delete process.env.BUNNY_DEV_OUTPUTS_SOCKET;
    if (address) {
      // The socket lives with the reader, even after its TCP port has closed.
      const reader = createServer((socket) => {
        socket.on('error', () => {});
        socket.setTimeout(3000, () => socket.destroy());
        socket.once('data', () => socket.end('{"readsOutputs":true}'));
      });
      reader.listen('\\0' + address);
      await once(reader, 'listening');
      reader.unref();
    }
  }`,
  );

export function closeGroup(child, signal) {
  if (!child.pid) return;
  try {
    process.kill(-child.pid, signal);
  } catch (error) {
    if (error.code !== 'ESRCH') throw error;
  }
}

export function developmentIdentity(root) {
  const checkout = createHash('sha256').update(root).digest('hex').slice(0, 16);
  return `bunny-dev-${process.getuid()}-${checkout}`;
}

export function initializationMetroSocket(root) {
  return developmentIdentity(root) + '-metro-initialization';
}

export function controlDirectory(root) {
  const directory = join('/tmp', developmentIdentity(root));
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  const metadata = lstatSync(directory);
  if (!metadata.isDirectory() || metadata.uid !== process.getuid() || metadata.mode & 0o077)
    throw new Error('Unsafe supervisor directory.');
  return directory;
}

export async function listeners(port) {
  const { stdout } = await execute('ss', ['-H', '-ltnp', 'sport', '=', `:${port}`], {
    env: developmentEnv,
    timeout: 3000,
  });
  return stdout.trim().split('\n').filter(Boolean);
}

export async function hasOwnedListener(port, child) {
  const rows = await listeners(port);
  return (
    rows.length === 1 &&
    rows[0].trim().split(/\s+/)[3] === `127.0.0.1:${port}` &&
    child.exitCode === null &&
    child.signalCode === null &&
    new RegExp(`\\bpid=${child.pid},`).test(rows[0])
  );
}

export function openControl(path, command) {
  return new Promise((resolve, reject) => {
    const socket = createConnection(path);
    let response = '';
    socket.setTimeout(command === 'down' ? 15000 : 6000, () =>
      socket.destroy(new Error('Supervisor response timed out.')),
    );
    socket.on('error', (error) => {
      if (['ENOENT', 'ECONNREFUSED'].includes(error.code)) resolve(undefined);
      else reject(error);
    });
    socket.on('connect', () => socket.write(command + '\n'));
    socket.on('data', (chunk) => {
      response += chunk.toString();
      if (response.length > 2048) socket.destroy(new Error('Invalid supervisor response.'));
    });
    socket.on('end', () => {
      try {
        resolve(JSON.parse(response || '{}'));
      } catch {
        reject(new Error('Invalid supervisor response.'));
      }
    });
  });
}

export function startStartupGuard(address, { cwd, env, signal }) {
  signal.throwIfAborted();
  const child = fork(new URL(import.meta.url), [address], {
    cwd,
    env,
    execArgv: [],
    detached: true,
    stdio: ['ignore', 'inherit', 'inherit', 'ipc'],
  });
  const messages = on(child, 'message', { close: ['disconnect', 'exit'] });
  const exited = new Promise((resolve) => {
    child.once('exit', resolve);
    child.once('error', resolve);
  });
  const disconnect = () => {
    if (child.connected) child.disconnect();
  };
  signal.addEventListener('abort', disconnect, { once: true });
  async function receive() {
    const { done, value } = await messages.next();
    if (done) throw new Error('Development workspace guard stopped unexpectedly.');
    return value[0];
  }
  return {
    ready: receive(),
    async run(name, [executable, ...args], jobEnv = env, { quiet = false, cwd, timeout } = {}) {
      signal.throwIfAborted();
      child.send({ executable, args, env: jobEnv, quiet, cwd, timeout }, (error) => {
        if (error) disconnect();
      });
      if (!(await receive())) throw new Error(`${name} failed.`);
    },
    async close() {
      disconnect();
      await exited;
      await messages.return();
      signal.removeEventListener('abort', disconnect);
    },
  };
}

function groupHasLiveProcesses(group) {
  if (!group) return false;
  return readdirSync('/proc').some((entry) => {
    if (!/^\d+$/.test(entry)) return false;
    try {
      const stat = readFileSync(`/proc/${entry}/stat`, 'utf8');
      const [state, , processGroup, session] = stat.slice(stat.lastIndexOf(')') + 2).split(' ');
      return processGroup === group && session === group && !['Z', 'X'].includes(state);
    } catch (error) {
      // A process may disappear between readdir and read.
      if (['ENOENT', 'ESRCH', 'EACCES'].includes(error.code)) return false;
      throw error;
    }
  });
}

async function runJob({ executable, args, env, quiet, cwd, timeout = 180000 }, lifetime) {
  if (lifetime.aborted) return false;
  const child = spawn(executable, args, {
    env,
    cwd,
    detached: true,
    stdio: ['ignore', quiet ? 'ignore' : 'inherit', quiet ? 'ignore' : 'inherit'],
  });
  const result = new Promise((resolve) => {
    child.once('error', () => resolve(false));
    child.once('exit', (code) => resolve(code === 0));
  });
  const group = child.pid && String(child.pid);
  const stop = AbortSignal.any([lifetime, AbortSignal.timeout(timeout)]);
  let interrupted = false;
  const terminate = () => {
    if (interrupted) return;
    interrupted = true;
    if (
      !group ||
      ((child.exitCode !== null || child.signalCode !== null) && !groupHasLiveProcesses(group))
    )
      return;
    try {
      process.kill(-child.pid, 'SIGKILL');
    } catch (error) {
      if (error.code !== 'ESRCH') throw error;
    }
  };
  stop.addEventListener('abort', terminate, { once: true });
  try {
    const success = await result;
    if (groupHasLiveProcesses(group)) terminate();
    // Recheck the launched group after its leader exits, including after sending
    // SIGKILL, before releasing the startup lock.
    while (groupHasLiveProcesses(group)) await delay(25);
    return success && !interrupted;
  } finally {
    stop.removeEventListener('abort', terminate);
  }
}

async function guardStartup(address) {
  const lifetime = new AbortController();
  const abort = () => lifetime.abort();
  process.once('disconnect', abort);
  process.once('SIGTERM', abort);
  if (!process.connected) return;

  const lock = createServer((socket) => socket.destroy());
  let work;
  try {
    let waiting = false;
    for (;;) {
      lifetime.signal.throwIfAborted();
      try {
        lock.listen('\0' + address);
        await once(lock, 'listening');
        break;
      } catch (error) {
        if (error.code !== 'EADDRINUSE') throw error;
        if (!waiting)
          process.stdout.write('Waiting for the previous workspace preparation to finish.\n');
        waiting = true;
        await delay(100, undefined, { signal: lifetime.signal });
      }
    }
    const jobs = on(process, 'message', { signal: lifetime.signal });
    work = mkdtempSync('/tmp/bunny-dev-startup.');
    process.send(work, () => {});
    for await (const [job] of jobs) {
      const success = await runJob(job, lifetime.signal);
      if (process.connected) process.send(success, () => {});
    }
  } catch (error) {
    if (!lifetime.signal.aborted) throw error;
  } finally {
    if (work) rmSync(work, { recursive: true, force: true });
    if (lock.listening) await new Promise((resolve) => lock.close(resolve));
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    await guardStartup(process.argv[2]);
  } catch {
    process.stderr.write('Development workspace guard failed.\n');
    process.exitCode = 1;
  } finally {
    if (process.connected) process.disconnect();
  }
}
