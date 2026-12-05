import type { Buffer } from 'node:buffer';
import { constants } from 'node:fs';
import { lstat, open, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import process from 'node:process';
import { Writable } from 'node:stream';
import { diagnostics } from './diagnostics.js';
import { renderMetrics } from './http-diagnostics.js';

const logLimit = 2 * 1024 * 1024;
const appendFlags =
  constants.O_APPEND |
  constants.O_CREAT |
  constants.O_WRONLY |
  constants.O_NOFOLLOW |
  constants.O_NONBLOCK;

/** A single supervised writer and an Alloy bind mount in read-only mode. */
export async function attachLocalTelemetry(directory: string): Promise<() => void> {
  const stat = await lstat(directory);
  if (!stat.isDirectory() || stat.uid !== process.getuid?.() || stat.mode & 0o077)
    throw new Error('Unsafe telemetry directory');

  const log = join(directory, 'api.log');
  const metrics = join(directory, 'api.prom');
  const temporary = join(directory, '.api.prom.tmp');
  let retryAfter = 0;
  async function append(chunk: Buffer): Promise<void> {
    if (Date.now() < retryAfter) {
      diagnostics.recordDrop();
      return;
    }
    let file = await open(log, appendFlags, 0o600);
    try {
      const current = await file.stat();
      if (!current.isFile() || current.uid !== process.getuid?.() || current.mode & 0o077)
        throw new Error('Unsafe diagnostic file');
      if (current.size + chunk.length > logLimit) {
        await file.close();
        await rename(log, log + '.1');
        file = await open(log, appendFlags, 0o600);
      }
      await file.appendFile(chunk);
    } finally {
      await file.close();
    }
  }
  diagnostics.addOutput(
    new Writable({
      highWaterMark: 16384,
      write(chunk: Buffer, _encoding, done) {
        append(chunk).then(
          () => done(),
          () => {
            retryAfter = Date.now() + 1000;
            diagnostics.recordDrop();
            done();
          },
        );
      },
    }),
  );

  let writing = false;
  function publish(): void {
    if (writing) return;
    writing = true;
    writeFile(temporary, renderMetrics(), {
      mode: 0o600,
      flag:
        constants.O_CREAT |
        constants.O_TRUNC |
        constants.O_WRONLY |
        constants.O_NOFOLLOW |
        constants.O_NONBLOCK,
    })
      .then(() => rename(temporary, metrics))
      .then(
        () => {
          writing = false;
        },
        () => {
          writing = false;
          diagnostics.emit('WARN', { event: 'metrics.unavailable' });
        },
      );
  }
  return () => {
    publish();
    setInterval(publish, 15000).unref();
  };
}
