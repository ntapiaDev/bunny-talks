import { fork, spawn } from 'node:child_process';
import { on, once } from 'node:events';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import process from 'node:process';
import { setTimeout as delay } from 'node:timers/promises';
import { pathToFileURL, URL } from 'node:url';

/* global AbortController, AbortSignal */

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
    if (done) throw new Error('API startup guard stopped unexpectedly.');
    return value[0];
  }
  return {
    ready: receive(),
    async run(name, [executable, ...args], jobEnv = env, { quiet = false } = {}) {
      signal.throwIfAborted();
      child.send({ executable, args, env: jobEnv, quiet }, (error) => {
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

async function runJob({ executable, args, env, quiet }, lifetime) {
  if (lifetime.aborted) return false;
  const child = spawn(executable, args, {
    env,
    detached: true,
    stdio: ['ignore', quiet ? 'ignore' : 'inherit', quiet ? 'ignore' : 'inherit'],
  });
  const result = new Promise((resolve) => {
    child.once('error', () => resolve(false));
    child.once('exit', (code) => resolve(code === 0));
  });
  const group = child.pid && String(child.pid);
  const stop = AbortSignal.any([lifetime, AbortSignal.timeout(180000)]);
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
        if (!waiting) process.stdout.write('Waiting for the previous API startup to finish.\n');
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
    process.stderr.write('API startup guard failed.\n');
    process.exitCode = 1;
  } finally {
    if (process.connected) process.disconnect();
  }
}
