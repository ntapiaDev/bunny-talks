import { AsyncLocalStorage } from 'node:async_hooks';
import { randomUUID } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { performance } from 'node:perf_hooks';
import type { Writable } from 'node:stream';
import type { HttpErrorCode } from '@bunny-talks/contracts';

const levels = { TRACE: 0, DEBUG: 1, INFO: 2, WARN: 3, ERROR: 4, FATAL: 5 } as const;
type Level = keyof typeof levels;

type Route = 'health' | 'login' | 'registration' | 'session' | 'bootstrap' | 'profile' | 'other';

const routes = new Map<string, Route>([
  ['/health/live', 'health'],
  ['/v1/auth/login', 'login'],
  ['/v1/auth/login/descriptor', 'login'],
  ['/v1/auth/registration/prepare', 'registration'],
  ['/v1/auth/registration/receipt', 'registration'],
  ['/v1/auth/registration/request', 'registration'],
  ['/v1/auth/registration/complete', 'registration'],
  ['/v1/session', 'session'],
  ['/v1/session/renew', 'session'],
  ['/v1/session/recover', 'session'],
  ['/v1/session/logout', 'session'],
  ['/v1/session/logout-receipt', 'session'],
  ['/v1/vault/bootstrap', 'bootstrap'],
  ['/v1/vault/bootstrap/receipt', 'bootstrap'],
  ['/v1/me/profile', 'profile'],
  ['/v1/me/profile/handle-availability', 'profile'],
]);
type RequestContext = { requestId: string; route: Route };

export type DatabaseFailure = 'connection' | 'timeout' | 'contention' | 'unexpected';
type Event =
  | { event: 'api.started' | 'metrics.started' | 'metrics.unavailable' | 'http.request_started' }
  | { event: 'api.start_failed'; phase: 'configuration' | 'tls' | 'initialization' | 'listen' }
  | {
      event: 'http.request';
      status: number;
      durationMs: number;
      result: 'success' | 'refused' | 'error' | 'interrupted';
    }
  | {
      event: 'http.error';
      reason: 'internal' | 'unavailable' | 'outcome_unknown' | 'after_headers';
      publicCode?: HttpErrorCode;
    }
  | { event: 'admission.refused'; reason: 'rate_limit' | 'busy' }
  | { event: 'database.error'; reason: DatabaseFailure }
  | {
      event: 'smtp.error';
      phase: 'availability' | 'submission';
      reason: 'unavailable' | 'uncertain' | 'not_submitted';
    }
  | { event: 'kdf.error'; reason: 'busy' | 'unavailable' };

export const requestContext = new AsyncLocalStorage<RequestContext>();

export function newRequestContext(path: string): RequestContext {
  return { requestId: randomUUID(), route: routes.get(path) ?? 'other' };
}

export class JsonDiagnostics {
  private level: Level = 'INFO';
  private remaining = 100;
  private since = performance.now();
  private dropped = 0;

  private readonly outputs: Writable[] = [];

  public constructor(output: Writable) {
    this.addOutput(output);
  }

  public addOutput(output: Writable): void {
    this.outputs.push(output);
    output.on('error', () => this.recordDrop());
  }

  public recordDrop(): void {
    this.dropped++;
  }

  public configure(value: string | undefined): void {
    if (value === undefined) return;
    if (!Object.hasOwn(levels, value)) throw new Error('Invalid diagnostic level');
    this.level = value as Level;
  }

  public get droppedTotal(): number {
    return this.dropped;
  }

  public emit(level: Level, detail: Event): void {
    if (levels[level] < levels[this.level]) return;
    const now = performance.now();
    if (now - this.since >= 1000) {
      this.remaining = 100;
      this.since = now;
    }
    // Reserve part of the rate budget for warnings and critical events.
    if (this.remaining <= (levels[level] < levels.WARN ? 20 : 0)) {
      this.recordDrop();
      return;
    }
    this.remaining--;
    const line =
      JSON.stringify(
        {
          time: new Date().toISOString(),
          service: 'api',
          level,
          ...requestContext.getStore(),
          ...detail,
        },
        [
          'time',
          'service',
          'level',
          'requestId',
          'route',
          'event',
          'status',
          'durationMs',
          'result',
          'phase',
          'reason',
          'publicCode',
        ],
      ) + '\n';
    for (const output of this.outputs) {
      if (output.destroyed || output.writableNeedDrain) this.recordDrop();
      else output.write(line);
    }
  }
}

// Explicit Node stdout descriptor with asynchronous writes and a bounded queue.
export const diagnostics = new JsonDiagnostics(
  createWriteStream('/dev/stdout', { fd: 1, autoClose: false, highWaterMark: 16384 }),
);

function ownField(value: unknown, key: string): unknown {
  if (!value || typeof value !== 'object') return undefined;
  return Object.getOwnPropertyDescriptor(value, key)?.value as unknown;
}

export function databaseFailure(error: unknown): DatabaseFailure {
  const outerCode = ownField(error, 'code');
  const meta = outerCode === 'P2010' ? ownField(error, 'meta') : undefined;
  // Prisma's pg adapter puts socket errors and SQLSTATE in the driver cause.
  const driver = ownField(ownField(meta, 'driverAdapterError'), 'cause');
  switch (ownField(driver, 'kind')) {
    case 'DatabaseNotReachable':
    case 'ConnectionClosed':
    case 'TlsConnectionError':
    case 'AuthenticationFailed':
    case 'TooManyConnections':
      return 'connection';
    case 'SocketTimeout':
      return 'timeout';
    case 'TransactionWriteConflict':
      return 'contention';
  }
  const code = ownField(driver, 'originalCode') ?? ownField(meta, 'code') ?? outerCode;
  switch (code) {
    case 'P1001':
    case 'P1017':
    case 'ECONNREFUSED':
    case 'ECONNRESET':
    case '57P01':
    case '08006':
      return 'connection';
    case 'P1002':
    case 'P1008':
    case 'P2024':
    case 'ETIMEDOUT':
    case '57014':
      return 'timeout';
    case 'P2034':
    case '40001':
    case '40P01':
    case '55P03':
      return 'contention';
    default:
      return 'unexpected';
  }
}

export function recordDatabaseFailure(error: unknown): void {
  diagnostics.emit('WARN', { event: 'database.error', reason: databaseFailure(error) });
}
