import 'reflect-metadata';
import { once } from 'node:events';
import { Agent, createServer, get } from 'node:http';
import { setTimeout as delay } from 'node:timers/promises';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { expect, it } from 'vitest';
import { configureHttpTransport } from '../../../src/http-transport.js';

it('keeps an idle HTTP/1.1 socket beyond the former cutoff and preserves request limits', async () => {
  const server = createServer((_request, response) => response.end('ok'));
  const app = {
    disable() {},
    set() {},
    useGlobalFilters() {},
    use() {},
    getHttpServer: () => server,
  } as unknown as NestExpressApplication<typeof server>;
  configureHttpTransport(app);
  expect(server.keepAliveTimeout).toBe(60_000);
  expect(server.keepAliveTimeoutBuffer).toBe(1000);
  expect(server.headersTimeout).toBe(5000);
  expect(server.requestTimeout).toBe(10_000);
  expect(server.maxHeadersCount).toBe(0);

  const agent = new Agent({ keepAlive: true, maxSockets: 1 });
  let connections = 0;
  server.on('connection', () => connections++);
  try {
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('Missing fixture address');
    const read = () =>
      new Promise<void>((resolve, reject) => {
        get(
          { host: '127.0.0.1', port: address.port, agent, signal: AbortSignal.timeout(1000) },
          (response) => {
            response.once('error', reject);
            response.once('end', () => {
              const keepAlive = response.headers['keep-alive'];
              if (typeof keepAlive === 'string' && keepAlive.split(',')[0] === 'timeout=60')
                resolve();
              else reject(new Error('Unexpected advertised keep-alive'));
            });
            response.resume();
          },
        ).once('error', reject);
      });
    await read();
    await delay(2400);
    await read();
    expect(connections).toBe(1);
  } finally {
    agent.destroy();
    if (server.listening) await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
