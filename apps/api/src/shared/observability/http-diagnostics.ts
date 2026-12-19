import { Buffer } from 'node:buffer';
import type { Server } from 'node:http';
import { createServer } from 'node:http';
import { performance } from 'node:perf_hooks';
import process from 'node:process';
import type { NextFunction, Request, Response } from 'express';
import { diagnostics, newRequestContext, requestContext } from './diagnostics.js';

const bounds = [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5];
type Family = ReturnType<typeof newRequestContext>['route'];
type Result = 'success' | 'refused' | 'error' | 'interrupted';

class RequestMetrics {
  private readonly series = new Map<string, { bins: number[]; sum: number }>();

  public observe(route: Family, result: Result, seconds: number): void {
    const labels = `route="${route}",result="${result}"`;
    let entry = this.series.get(labels);
    if (!entry) {
      entry = { bins: Array<number>(bounds.length + 1).fill(0), sum: 0 };
      this.series.set(labels, entry);
    }
    const bin = bounds.findIndex((limit) => seconds <= limit);
    entry.bins[bin === -1 ? bounds.length : bin]!++;
    entry.sum += seconds;
  }

  public render(): string {
    const cpu = process.cpuUsage();
    const memory = process.memoryUsage();
    const metrics = [
      ['counter', 'bunny_api_cpu_seconds_total', (cpu.user + cpu.system) / 1e6],
      ['gauge', 'bunny_api_resident_memory_bytes', memory.rss],
      ['gauge', 'bunny_api_heap_used_bytes', memory.heapUsed],
      ['gauge', 'bunny_api_uptime_seconds', process.uptime()],
      ['gauge', 'bunny_api_event_loop_utilization', performance.eventLoopUtilization().utilization],
      ['counter', 'bunny_api_diagnostic_drops_total', diagnostics.droppedTotal],
    ].flatMap(([type, name, value]) => [`# TYPE ${name} ${type}`, `${name} ${value}`]);
    const histogram = 'bunny_api_http_request_duration_seconds';
    metrics.push(`# TYPE ${histogram} histogram`);
    for (const [labels, { bins, sum }] of this.series) {
      let count = 0;
      for (const [index, value] of bins.entries()) {
        count += value;
        metrics.push(`${histogram}_bucket{${labels},le="${bounds[index] ?? '+Inf'}"} ${count}`);
      }
      metrics.push(`${histogram}_count{${labels}} ${count}`, `${histogram}_sum{${labels}} ${sum}`);
    }
    return metrics.join('\n') + '\n';
  }
}

const metrics = new RequestMetrics();

type AdmissionEvent =
  | 'admitted'
  | 'local_refused'
  | 'physical_refused'
  | 'work_refused'
  | 'allocation'
  | 'allocation_refused'
  | 'kdf_reserved'
  | 'kdf_busy'
  | 'kdf_lease_expired'
  | 'smtp_suppressed'
  | 'smtp_reserved'
  | 'smtp_accepted'
  | 'smtp_uncertain'
  | 'smtp_not_submitted'
  | 'database_contention';

const admissionEvents = new Map<string, number>();
const kdfDurations = Array<number>(bounds.length + 1).fill(0);
let kdfSubmissions = 0;
let kdfSeconds = 0;

export function recordAdmission(event: AdmissionEvent): void {
  admissionEvents.set(event, (admissionEvents.get(event) ?? 0) + 1);
}

export function recordKdfSubmission(): void {
  kdfSubmissions++;
}

export function recordKdfCallback(seconds: number): void {
  const bin = bounds.findIndex((limit) => seconds <= limit);
  kdfDurations[bin === -1 ? bounds.length : bin]!++;
  kdfSeconds += seconds;
}

export function observeHttpRequest(request: Request, response: Response, next: NextFunction): void {
  const started = performance.now();
  const context = newRequestContext(request.path);
  const availability = request.path === '/v1/me/profile/handle-availability';
  response.once('close', () => {
    requestContext.run(context, () => {
      const status = response.writableFinished ? response.statusCode : 0;
      const result =
        status === 0
          ? 'interrupted'
          : status >= 500
            ? 'error'
            : status >= 400
              ? 'refused'
              : 'success';
      const durationMs = performance.now() - started;
      metrics.observe(context.route, result, durationMs / 1000);
      if (result === 'refused') {
        if (status === 429 && !availability)
          diagnostics.emit('WARN', { event: 'admission.refused', reason: 'rate_limit' });
        return;
      }
      if (availability && (result === 'success' || result === 'interrupted')) return;
      const level =
        status === 0 || status >= 500 ? 'WARN' : context.route === 'health' ? 'DEBUG' : 'INFO';
      diagnostics.emit(level, {
        event: 'http.request',
        status,
        durationMs: Math.round(durationMs),
        result,
      });
    });
  });
  requestContext.run(context, () => {
    if (!availability) diagnostics.emit('TRACE', { event: 'http.request_started' });
    next();
  });
}

export function renderMetrics(): string {
  const histogram = 'bunny_api_kdf_callback_duration_seconds';
  let count = 0;
  return [
    metrics.render().trimEnd(),
    '# TYPE bunny_api_admission_events_total counter',
    ...Array.from(
      admissionEvents,
      ([event, value]) => `bunny_api_admission_events_total{event="${event}"} ${value}`,
    ),
    '# TYPE bunny_api_kdf_submissions_total counter',
    `bunny_api_kdf_submissions_total ${kdfSubmissions}`,
    `# TYPE ${histogram} histogram`,
    ...kdfDurations.map((hits, index) => {
      count += hits;
      return `${histogram}_bucket{le="${bounds[index] ?? '+Inf'}"} ${count}`;
    }),
    `${histogram}_count ${count}`,
    `${histogram}_sum ${kdfSeconds}`,
    '# TYPE bunny_api_kdf_awaiting_callback gauge',
    `bunny_api_kdf_awaiting_callback ${kdfSubmissions - count}`,
    '',
  ].join('\n');
}

export async function startMetrics(port: number): Promise<Server> {
  const server = createServer(
    {
      requestTimeout: 2000,
      headersTimeout: 1000,
      keepAliveTimeout: 1000,
      maxHeaderSize: 4096,
    },
    (request, response) => {
      if (request.method !== 'GET' || request.url !== '/metrics') {
        response.writeHead(404, { Connection: 'close' }).end();
        return;
      }
      const payload = renderMetrics();
      response
        .writeHead(200, {
          'Content-Type': 'text/plain; version=0.0.4; charset=utf-8',
          'Content-Length': Buffer.byteLength(payload),
          'Cache-Control': 'no-store',
          Connection: 'close',
        })
        .end(payload);
    },
  );
  server.maxConnections = 4;
  server.setTimeout(3000, (socket) => socket.destroy());
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', () => {
      server.removeListener('error', reject);
      resolve();
    });
  });
  // This optional listener must never keep the application alive during shutdown.
  server.unref();
  return server;
}
