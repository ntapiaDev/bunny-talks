import 'reflect-metadata';
import { once } from 'node:events';
import { Agent, createServer, get } from 'node:http';
import process from 'node:process';
import { setTimeout as delay } from 'node:timers/promises';
import type { ArgumentsHost, ExecutionContext } from '@nestjs/common';
import { BadRequestException, HttpException, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { describe, expect, it, vi } from 'vitest';
import {
  parseBearer,
  PublicRoute,
  SessionGuard,
} from '../../../src/auth/sessions/session.guard.js';
import { sessionDto, SessionHttpService } from '../../../src/auth/sessions/session-http.service.js';
import { generateSessionToken, SessionError } from '../../../src/auth/sessions/session-token.js';
import { readHttpConfig } from '../../../src/config.js';
import { classifyHttpError, HttpErrorFilter } from '../../../src/http-error-filter.js';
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

describe('HTTP components (isolated, without authentication claims)', () => {
  const token = generateSessionToken().token;
  it.each(['Bearer', 'bearer', 'BEARER'])('accepts the case-insensitive %s scheme', (scheme) => {
    expect(parseBearer(['Host', 'localhost', 'Authorization', `${scheme} ${token}`])).toBe(token);
  });
  it.each([
    [],
    ['Authorization', ''],
    ['Authorization', token],
    ['Authorization', `Basic ${token}`],
    ['Authorization', `Bearer  ${token}`],
    ['Authorization', `Bearer\t${token}`],
    ['Authorization', ` Bearer ${token}`],
    ['Authorization', `Bearer ${token} `],
    ['Authorization', `Bearer ${token}, Bearer ${token}`],
    ['Authorization', `Bearer ${token}= `],
    ['Authorization', `Bearer ${token}`, 'authorization', `Bearer ${token}`],
    ['Authorization', `Bearer ${token.toUpperCase()}`],
    ['Authorization', 'Bearer s1.bad.bad'],
    ['Cookie', `session=${token}`],
    ['X-Session-Token', token],
  ])('rejects missing, ambiguous or noncanonical header case %#', (...headers) => {
    expect(() => parseBearer(headers)).toThrow(UnauthorizedException);
  });
  it('does not include secrets in authentication exceptions', () => {
    try {
      parseBearer(['Authorization', `Basic ${token}`]);
    } catch (error) {
      expect(String(error)).not.toContain(token);
    }
  });
  it.each([
    [new SessionError('INVALID_SESSION'), 401, 'UNAUTHORIZED'],
    [new SessionError('INVALID_INPUT'), 400, 'BAD_REQUEST'],
    [new SessionError('UNAVAILABLE'), 503, 'SERVICE_UNAVAILABLE'],
    [new SessionError('OUTCOME_UNKNOWN'), 503, 'SERVICE_UNAVAILABLE'],
    [new Error(`SQL /private/path ${token}`), 500, 'INTERNAL_ERROR'],
    [new BadRequestException(token), 400, 'BAD_REQUEST'],
    [new HttpException(token, 418), 500, 'INTERNAL_ERROR'],
    [{ type: 'entity.too.large', body: token }, 413, 'PAYLOAD_TOO_LARGE'],
    [{ type: 'entity.parse.failed', body: token }, 400, 'BAD_REQUEST'],
    [{ type: 'request.aborted', body: token }, 400, 'BAD_REQUEST'],
    [{ type: 'request.size.invalid', body: token }, 400, 'BAD_REQUEST'],
    [{ type: 'encoding.unsupported' }, 415, 'UNSUPPORTED_MEDIA_TYPE'],
    [{ type: 'charset.unsupported' }, 415, 'UNSUPPORTED_MEDIA_TYPE'],
    [{ code: 'P1001', message: token }, 500, 'INTERNAL_ERROR'],
  ])('classifies errors without reflecting their payload', (error, status, code) => {
    expect(classifyHttpError(error)).toEqual({ status, code });
  });
  it('destroys a response already begun without sending another body or headers', () => {
    const response = {
      headersSent: true,
      destroy: vi.fn(),
      setHeader: vi.fn(),
      status: vi.fn(),
      json: vi.fn(),
    };
    const host = {
      switchToHttp: () => ({ getResponse: () => response }),
    } as unknown as ArgumentsHost;
    new HttpErrorFilter().catch(new Error(token), host);
    expect(response.destroy).toHaveBeenCalledOnce();
    expect(response.setHeader).not.toHaveBeenCalled();
    expect(response.status).not.toHaveBeenCalled();
    expect(response.json).not.toHaveBeenCalled();
  });
  it('exempts only explicitly public handlers and protects new routes by default', async () => {
    class Routes {
      @PublicRoute()
      public live() {}
      public privateRoute() {}
    }
    const service = Object.create(SessionHttpService.prototype) as SessionHttpService;
    const authenticate = vi.spyOn(service, 'authenticate');
    const guard = new SessionGuard(new Reflector(), service);
    const context = (handler: () => void) =>
      ({
        getHandler: () => handler,
        getClass: () => Routes,
        switchToHttp: () => ({ getRequest: () => ({ rawHeaders: [] }) }),
      }) as unknown as ExecutionContext;
    expect(await guard.canActivate(context(Routes.prototype.live))).toBe(true);
    await expect(guard.canActivate(context(Routes.prototype.privateRoute))).rejects.toThrow(
      UnauthorizedException,
    );
    expect(authenticate).not.toHaveBeenCalled();
  });
  it('projects exactly the public DTO and serializes the absolute expiration', () => {
    const date = new Date('2026-11-16T00:00:00.000Z');
    expect(
      sessionDto({
        session: {
          id: 'session',
          accountId: 'account',
          deviceId: 'device',
          createdAt: date,
          expiresAt: date,
          lastSeenAt: date,
          deviceState: 'pending',
        },
        credentialRevision: '9007199254740993',
      }),
    ).toEqual({
      sessionId: 'session',
      accountId: 'account',
      deviceId: 'device',
      deviceState: 'pending',
      expiresAt: date.toISOString(),
      credentialRevision: '9007199254740993',
    });
  });
});

describe('HTTP startup configuration', () => {
  const databaseUrl = 'postgresql://fixture:fixture@127.0.0.1:55439/bunny_talks_test';
  it('defaults to loopback development and allows ephemeral ports only in tests', () => {
    expect(readHttpConfig({ DATABASE_URL: databaseUrl })).toEqual({
      databaseUrl,
      host: '127.0.0.1',
      port: 3000,
      mode: 'development',
    });
    expect(
      readHttpConfig({ DATABASE_URL: databaseUrl, NODE_ENV: 'test', API_PORT: '0' }).port,
    ).toBe(0);
  });
  it.each([
    {},
    { DATABASE_URL: 'secret' },
    { DATABASE_URL: 'http://fixture:fixture@localhost/db' },
    { DATABASE_URL: 'postgresql://localhost/db' },
    { NODE_ENV: 'staging' },
    { API_HOST: '' },
    { API_HOST: 'localhost' },
    { API_HOST: '127.0.0.1\n' },
    { API_PORT: '0' },
    { API_PORT: '65536' },
    { API_PORT: '-1' },
    { API_PORT: '3000x' },
    { API_PORT: '03000' },
    { API_PORT: '3e3' },
    { API_PORT: ' 3000' },
    { NODE_ENV: 'production' },
    { DATABASE_URL: 'postgresql://fixture:fixture@remote.example/db' },
    { DATABASE_URL: `${databaseUrl}?host=remote.example` },
    { DATABASE_URL: `${databaseUrl}?sslmode=verify-full&sslmode=disable` },
    { DATABASE_URL: `${databaseUrl}?sslmode=require` },
    { DATABASE_URL: `${databaseUrl}?schema=invalid-schema` },
    { DATABASE_URL: `${databaseUrl}?schema=public&schema=other` },
  ])('rejects invalid configuration without disclosing values: %j', (overrides) => {
    const env =
      Object.keys(overrides).length === 0 ? {} : { DATABASE_URL: databaseUrl, ...overrides };
    expect(() => readHttpConfig(env)).toThrow('Invalid HTTP server configuration');
  });
  it('requires explicit certificate verification for remote or production PostgreSQL', () => {
    expect(
      readHttpConfig({
        DATABASE_URL: 'postgresql://fixture:fixture@remote.example/db?sslmode=verify-full',
        NODE_ENV: 'production',
        API_HOST: '::1',
      }).mode,
    ).toBe('production');
  });
  it('requires the exact loopback HTTPS listener for qualification', () => {
    const qualification = {
      DATABASE_URL: 'postgresql://bunny_dev:fixture@127.0.0.1:15433/bunny_talks',
      BUNNY_API_PROFILE: 'qualification',
      API_HOST: '127.0.0.1',
      API_PORT: '30443',
      API_TLS_MODE: 'https',
      API_TLS_CERT_FILE: '/tmp/server.pem',
      API_TLS_KEY_FILE: '/tmp/server.key',
      NODE_EXTRA_CA_CERTS: '/tmp/ca.pem',
      NODE_ENV: 'development',
      REGISTRATION_ENABLED: 'true',
      REGISTRATION_SMTP_HOST: '127.0.0.1',
      REGISTRATION_SMTP_PORT: '2465',
      REGISTRATION_SMTP_SECURE: 'true',
      REGISTRATION_SMTP_USER: 'fixture',
      REGISTRATION_SMTP_PASSWORD: 'fixture-password',
      REGISTRATION_SMTP_FROM: 'security@example.test',
      REGISTRATION_HMAC_KEY: 'a'.repeat(64),
      LOGIN_ENABLED: 'true',
      LOGIN_HMAC_KEY: 'b'.repeat(64),
      VAULT_BOOTSTRAP_ENABLED: 'true',
      VAULT_BOOTSTRAP_QUOTA_KEY: 'c'.repeat(64),
      VAULT_RECEIPT_ACTIVE_KEY_ID: 'fixture',
      VAULT_RECEIPT_KEYS: JSON.stringify([{ id: 'fixture', key: 'd'.repeat(64) }]),
    };
    expect(readHttpConfig(qualification)).toMatchObject({
      host: '127.0.0.1',
      port: 30443,
      tls: { certFile: '/tmp/server.pem', keyFile: '/tmp/server.key' },
    });
    for (const patch of [
      { API_TLS_KEY_FILE: undefined },
      { API_HOST: '0.0.0.0' },
      { API_PORT: '3000' },
    ])
      expect(() => readHttpConfig({ ...qualification, ...patch })).toThrow(
        'Invalid HTTP server configuration',
      );
  });
  it('keeps isolated qualification integration subprocesses on their disposable test schema and HTTP listener', () => {
    const fixture = {
      VITEST_POOL_ID: process.env.VITEST_POOL_ID,
      VITEST_WORKER_ID: process.env.VITEST_WORKER_ID,
      BUNNY_API_PROFILE: 'qualification',
      NODE_ENV: 'test',
      DATABASE_URL:
        'postgresql://bunny_test:fixture@127.0.0.1:15433/bunny_talks_test?schema=test_0123456789abcdef0123456789abcdef',
      API_HOST: '127.0.0.1',
      API_PORT: '0',
      API_TLS_MODE: 'https',
      API_TLS_CERT_FILE: '/tmp/server.pem',
      API_TLS_KEY_FILE: '/tmp/server.key',
    };
    const config = readHttpConfig(fixture);
    expect(config).toMatchObject({ mode: 'test', port: 0 });
    expect(config.tls).toBeUndefined();
    expect(readHttpConfig({ ...fixture, API_PORT: '49152' }).port).toBe(49152);
    for (const patch of [{ API_PORT: '30443' }, { API_HOST: '0.0.0.0' }])
      expect(() => readHttpConfig({ ...fixture, ...patch })).toThrow(
        'Invalid HTTP server configuration',
      );
    const smtp = {
      ...fixture,
      REGISTRATION_ENABLED: 'true',
      REGISTRATION_SMTP_HOST: '127.0.0.1',
      REGISTRATION_SMTP_PORT: '49153',
      REGISTRATION_SMTP_SECURE: 'true',
      REGISTRATION_SMTP_USER: 'fixture',
      REGISTRATION_SMTP_PASSWORD: 'fixture-only',
      REGISTRATION_SMTP_FROM: 'security@example.test',
      REGISTRATION_HMAC_KEY: 'a'.repeat(64),
      NODE_EXTRA_CA_CERTS: '/tmp/fixture-ca.pem',
    };
    expect(readHttpConfig(smtp).registration?.smtp.port).toBe(49153);
    for (const patch of [
      { REGISTRATION_SMTP_PORT: '2465' },
      { REGISTRATION_SMTP_HOST: 'smtp.example.test' },
      { REGISTRATION_SMTP_SECURE: 'false' },
      { NODE_EXTRA_CA_CERTS: undefined },
    ])
      expect(() => readHttpConfig({ ...smtp, ...patch })).toThrow(
        'Invalid HTTP server configuration',
      );
  });
  it('requires an isolated test SQL destination even with Vitest markers', () => {
    const base = {
      BUNNY_API_PROFILE: 'qualification',
      NODE_ENV: 'test',
      API_TLS_MODE: 'https',
      DATABASE_URL: 'postgresql://bunny_dev:fixture@127.0.0.1:15433/bunny_talks',
    };
    expect(() => readHttpConfig(base)).toThrow('Invalid HTTP server configuration');
    expect(() =>
      readHttpConfig({
        ...base,
        VITEST_POOL_ID: '1',
        VITEST_WORKER_ID: '1',
        API_PORT: '0',
        DATABASE_URL:
          'postgresql://bunny_test:fixture@127.0.0.1:15433/bunny_talks_test?schema=test_0123456789abcdef0123456789abcdef',
      }),
    ).not.toThrow();
    expect(() =>
      readHttpConfig({
        ...base,
        VITEST_POOL_ID: '1',
        VITEST_WORKER_ID: '1',
        DATABASE_URL: 'postgresql://bunny_dev:fixture@127.0.0.1:15433/bunny_talks',
      }),
    ).toThrow('Invalid HTTP server configuration');
  });
});
