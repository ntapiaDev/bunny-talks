import 'reflect-metadata';
import { once } from 'node:events';
import { mkdtemp, readFile, rm, stat, truncate, writeFile } from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Writable } from 'node:stream';
import type { ArgumentsHost } from '@nestjs/common';
import express from 'express';
import { expect, it, vi } from 'vitest';
import { HttpErrorFilter } from '../../../src/http-error-filter.js';
import {
  databaseFailure,
  diagnostics,
  JsonDiagnostics,
} from '../../../src/shared/observability/diagnostics.js';
import {
  observeHttpRequest,
  recordAdmission,
  recordKdfCallback,
  recordKdfSubmission,
  renderMetrics,
  startMetrics,
} from '../../../src/shared/observability/http-diagnostics.js';
import { attachLocalTelemetry } from '../../../src/shared/observability/local-telemetry.js';

const output = vi.hoisted(() => [] as string[]);
vi.mock(import('../../../src/shared/observability/diagnostics.js'), async (original) => {
  const actual = await original();
  const { Writable } = await import('node:stream');
  return {
    ...actual,
    diagnostics: new actual.JsonDiagnostics(
      new Writable({
        write: (chunk: Buffer, _encoding, done) => {
          output.push(chunk.toString('utf8'));
          done();
        },
      }),
    ),
  };
});

it('counts bounded admission stages and separates native submissions from callbacks', () => {
  recordAdmission('kdf_reserved');
  recordAdmission('smtp_uncertain');
  recordKdfSubmission();
  expect(renderMetrics()).toContain('bunny_api_kdf_awaiting_callback 1');
  recordKdfCallback(0.034);
  const metrics = renderMetrics();
  expect(metrics).toContain('bunny_api_kdf_awaiting_callback 0');
  expect(metrics).toContain('bunny_api_kdf_submissions_total 1');
  expect(metrics).toContain('bunny_api_kdf_callback_duration_seconds_count 1');
  expect(metrics).toContain('bunny_api_admission_events_total{event="kdf_reserved"} 1');
  expect(metrics).toContain('bunny_api_admission_events_total{event="smtp_uncertain"} 1');
});

it('keeps secrets out of TRACE output and metrics while correlating provider and HTTP failures', async () => {
  diagnostics.configure('TRACE');
  output.length = 0;
  const marker = 'fixture-sensitive-sentinel';
  const app = express();
  app.use(observeHttpRequest);
  app.use(express.json());
  app.post('/v1/auth/login', (req, res) => {
    const provider = Object.assign(new Error(marker), {
      code: 'P2010',
      meta: { code: '57014', query: marker },
      cause: new Error(marker),
      body: req.body as unknown,
    });
    const host = { switchToHttp: () => ({ getResponse: () => res }) } as unknown as ArgumentsHost;
    new HttpErrorFilter().catch(provider, host);
  });
  const api = app.listen(0, '127.0.0.1');
  await once(api, 'listening');
  const metrics = await startMetrics(0);
  try {
    expect((metrics.address() as AddressInfo).address).toBe('127.0.0.1');
    const base = `http://127.0.0.1:${(api.address() as AddressInfo).port}`;
    const response = await fetch(`${base}/v1/auth/login?unknown=${marker}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${marker}`,
        'X-Request-Id': marker,
      },
      body: JSON.stringify({
        email: `${marker}@example.invalid`,
        password: marker,
        private: marker,
      }),
    });
    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ error: { code: 'INTERNAL_ERROR' } });

    expect(output.join('')).not.toContain(marker);
    const rows = output.map((line) => JSON.parse(line) as Record<string, unknown>);
    expect(rows).toEqual([
      expect.objectContaining({ event: 'http.request_started', level: 'TRACE', route: 'login' }),
      expect.objectContaining({
        event: 'http.error',
        reason: 'internal',
        publicCode: 'INTERNAL_ERROR',
      }),
      expect.objectContaining({ event: 'database.error', reason: 'timeout' }),
      expect.objectContaining({
        event: 'http.request',
        result: 'error',
        status: 500,
        durationMs: expect.any(Number),
      }),
    ]);
    const id = rows[0]!.requestId;
    expect(id).toMatch(/^[a-f0-9-]{36}$/u);
    expect(new Set(rows.map((row) => row.requestId))).toEqual(new Set([id]));
    const metricBase = `http://127.0.0.1:${(metrics.address() as AddressInfo).port}`;
    const body = await (await fetch(`${metricBase}/metrics`)).text();
    expect(body).toContain(
      'bunny_api_http_request_duration_seconds_count{route="login",result="error"} 1',
    );
    expect(body).not.toContain(marker);
    expect(body).not.toContain(String(id));
    expect(body).not.toContain('publicCode');
    expect((await fetch(`${metricBase}/metrics?${marker}`)).status).toBe(404);
  } finally {
    metrics.close();
    api.close();
  }
});

it('counts routine HTTP refusals without logging them and keeps one admission warning', async () => {
  diagnostics.configure('INFO');
  output.length = 0;
  const app = express();
  app.use(observeHttpRequest);
  app.get('/v1/session', (_request, response) => response.sendStatus(400));
  app.post('/v1/session/renew', (_request, response) => response.sendStatus(429));
  const api = app.listen(0, '127.0.0.1');
  await once(api, 'listening');
  try {
    const base = `http://127.0.0.1:${(api.address() as AddressInfo).port}`;
    expect((await fetch(base + '/v1/session')).status).toBe(400);
    expect((await fetch(base + '/v1/session/renew', { method: 'POST' })).status).toBe(429);
    expect(output.map((line) => JSON.parse(line) as unknown)).toEqual([
      expect.objectContaining({ event: 'admission.refused', level: 'WARN', reason: 'rate_limit' }),
    ]);
    expect(renderMetrics()).toContain(
      'bunny_api_http_request_duration_seconds_count{route="session",result="refused"} 2',
    );
  } finally {
    api.close();
  }
});

it('discards diagnostics when the output stalls or closes', () => {
  const transport = new Writable({ highWaterMark: 1, write() {} });
  const log = new JsonDiagnostics(transport);
  log.emit('INFO', { event: 'api.started' });
  const queued = transport.writableLength;
  for (let index = 0; index < 200; index++) log.emit('WARN', { event: 'metrics.unavailable' });
  expect(transport.writableLength).toBe(queued);
  expect(log.droppedTotal).toBe(200);
  transport.destroy();
  expect(() => log.emit('FATAL', { event: 'api.start_failed', phase: 'listen' })).not.toThrow();
  expect(log.droppedTotal).toBe(201);
});

it.each([
  [{ kind: 'DatabaseNotReachable', host: 'fixture-private-host' }, 'connection'],
  [{ kind: 'SocketTimeout', reason: 'fixture-private-message' }, 'timeout'],
  [{ kind: 'postgres', originalCode: '55P03', message: 'fixture-private-query' }, 'contention'],
])('classifies the Prisma pg adapter cause', (cause, expected) => {
  expect(databaseFailure({ code: 'P2010', meta: { driverAdapterError: { cause } } })).toBe(
    expected,
  );
});

it('publishes the closed projection and rotates a full local diagnostic file', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'bunny-feed-'));
  const path = join(directory, 'api.log');
  const limit = 2 * 1024 * 1024;
  try {
    await writeFile(path, '', { mode: 0o600 });
    await truncate(path, limit);
    await attachLocalTelemetry(directory);
    const detail = { event: 'api.started' as const, privateBody: 'fixture-private-sentinel' };
    diagnostics.emit('INFO', detail);
    await vi.waitFor(async () => {
      const current = await readFile(path, 'utf8');
      expect(current).toContain('"event":"api.started"');
      expect(current).not.toContain(detail.privateBody);
    });
    expect((await stat(path + '.1')).size).toBe(limit);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
