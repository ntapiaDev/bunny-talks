import assert from 'node:assert/strict';
import { renameSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import https from 'node:https';
import { join } from 'node:path';
import process from 'node:process';
import { isDeepStrictEqual } from 'node:util';
import { NEVER, switchMap, tap } from 'rxjs';
import { createHttpApplication } from '../../dist/src/application.js';
import { readHttpConfig } from '../../dist/src/config.js';
import { readQualificationTlsOptions } from '../../dist/src/shared/http/qualification-tls.js';
import { createQualificationSmtpSink } from './qualification-smtp-sink.mjs';

const activation = '/v1/vault/bootstrap';
const receipt = activation + '/receipt';
const observedRoutes = new Set([
  'GET /v1/session',
  'POST /v1/session/recover',
  'POST /v1/session/renew',
  'POST /v1/auth/registration/request',
  'POST /v1/auth/registration/prepare',
  'POST /v1/auth/registration/complete',
  'POST /v1/auth/login/descriptor',
  'POST /v1/auth/login',
  'POST ' + activation,
  'POST ' + receipt,
]);

async function startInitializationFixture(directory) {
  assert.equal(process.env.BUNNY_API_PROFILE, 'qualification');
  assert.equal(process.env.NODE_ENV, 'development');
  const config = readHttpConfig(process.env);
  assert.ok(config.tls && config.registration && config.login && config.bootstrap);
  const tls = readQualificationTlsOptions(config.tls);
  const evidence = { pid: process.pid, requests: {}, alternate: 0, plaintext: 0 };
  const publish = () => {
    const temporary = join(directory, 'http.tmp');
    writeFileSync(temporary, JSON.stringify(evidence), { mode: 0o600 });
    renameSync(temporary, join(directory, 'http.json'));
  };
  const interceptor = {
    intercept(context, next) {
      const http = context.switchToHttp();
      const request = http.getRequest();
      if (request.method !== 'POST') return next.handle();
      const response = http.getResponse();
      if (request.path === activation) {
        return next.handle().pipe(
          switchMap((result) => {
            assert.equal(result.status, 'committed');
            assert.equal(response.headersSent, false);
            assert.equal(evidence.held, undefined);
            evidence.held = {
              result,
              originSessionId: request.body.originSessionId,
              vaultId: request.body.request.vaultId,
            };
            response.once('close', () => {
              evidence.heldClosedWithoutResponse = !response.headersSent;
              publish();
            });
            publish();
            // Keep the terminal value out of Nest's HTTP adapter until the client is terminated.
            return NEVER;
          }),
        );
      }
      if (request.path === receipt) {
        return next.handle().pipe(
          tap((result) => {
            evidence.exactReceipt =
              isDeepStrictEqual(result, evidence.held?.result) &&
              request.body.originSessionId === evidence.held?.originSessionId &&
              request.body.request.vaultId === evidence.held?.vaultId;
            publish();
          }),
        );
      }
      return next.handle();
    },
  };
  const sink = createQualificationSmtpSink();
  const alternate = https.createServer(tls, (_request, response) => response.end('witness'));
  const plaintext = createServer((_request, response) => response.end('witness'));
  for (const [server, key] of [
    [alternate, 'alternate'],
    [plaintext, 'plaintext'],
  ]) {
    server.on('connection', () => {
      evidence[key]++;
      publish();
    });
  }
  const listen = (server, port) =>
    new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(port, '127.0.0.1', resolve);
    });
  const app = await createHttpApplication(config, tls, interceptor);
  const server = app.getHttpServer();
  server.prependListener('request', (request) => {
    const path = request.url?.split('?')[0];
    if (!path?.startsWith('/v1/')) return;
    const route = request.method + ' ' + path;
    const key = observedRoutes.has(route) ? route : 'unexpected';
    evidence.requests[key] = (evidence.requests[key] ?? 0) + 1;
    publish();
  });
  const close = async () => {
    await Promise.all([
      app.close(),
      ...[sink.smtp, sink.web, alternate, plaintext].map(
        (server) => new Promise((resolve) => server.close(() => resolve())),
      ),
    ]);
  };
  try {
    await listen(sink.smtp, 2465);
    await listen(sink.web, 8025);
    await listen(alternate, 30444);
    await listen(plaintext, 30445);
    await app.listen(config.port, config.host);
    publish();
    return close;
  } catch (error) {
    await close().catch((cleanupError) =>
      process.stderr.write(String(cleanupError.stack ?? cleanupError) + '\n'),
    );
    throw error;
  }
}

const close = await startInitializationFixture(process.argv[2]);
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, () => {
    void close().catch((error) => {
      process.stderr.write((error.stack ?? String(error)) + '\n');
      process.exitCode = 1;
    });
  });
}
