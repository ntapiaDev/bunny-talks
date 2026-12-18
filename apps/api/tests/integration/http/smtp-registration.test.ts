import { execFileSync, spawn } from 'node:child_process';
import { createHmac } from 'node:crypto';
import { once } from 'node:events';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import type { AddressInfo, Socket } from 'node:net';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import process from 'node:process';
import { getCACertificates, setDefaultCACertificates } from 'node:tls';
import { SMTPServer } from 'smtp-server';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { credentialDescriptorSchema } from '@bunny-talks/validation';
import { loadLocalEnv } from '../../../scripts/local-env.mjs';
import {
  PostgresEmailRegistration,
  SmtpNotSubmittedError,
} from '../../../src/auth/registration/postgres-email-registration.js';
import { PostgresRegistrationLimits } from '../../../src/auth/registration/postgres-registration-limits.js';
import { SmtpRegistrationEmail } from '../../../src/auth/registration/smtp-registration-email.js';
import { generateOpaqueToken } from '../../../src/auth/sessions/session-token.js';
import { expectTracedRequests, safeDiagnosticOutput } from '../../support/diagnostic-output.js';
import { createTestDatabase } from '../../support/postgres-test-database.js';
import {
  preparedRegistration,
  registrationInstallation,
  registrationReceipt,
  registrationRequest,
  registrationTestConfig,
} from '../../support/registration-fixture.js';

loadLocalEnv();

describe('real SMTP adapter protocol over verified TLS', () => {
  let directory: string;
  let key: string;
  let cert: string;
  let originalCertificates: string[];
  beforeAll(async () => {
    originalCertificates = getCACertificates('default');
    directory = await mkdtemp(join(tmpdir(), 'bunny-smtp-'));
    execFileSync(
      'openssl',
      [
        'req',
        '-x509',
        '-newkey',
        'rsa:2048',
        '-nodes',
        '-days',
        '2',
        '-subj',
        '/CN=127.0.0.1',
        '-addext',
        'subjectAltName=IP:127.0.0.1',
        '-keyout',
        join(directory, 'key.pem'),
        '-out',
        join(directory, 'cert.pem'),
      ],
      { stdio: 'pipe' },
    );
    key = await readFile(join(directory, 'key.pem'), 'utf8');
    cert = await readFile(join(directory, 'cert.pem'), 'utf8');
    setDefaultCACertificates([...originalCertificates, cert]);
  });
  afterAll(async () => {
    setDefaultCACertificates(originalCertificates);
    if (directory) await rm(directory, { recursive: true, force: true });
  });
  async function fixture(
    secure: boolean,
    options: {
      rejectData?: boolean;
      hangData?: boolean;
      disableStartTls?: boolean;
      recipientRefusedCode?: number;
      timeoutMs?: number;
    } = {},
  ) {
    const received: { from: string; to: string[]; data: string }[] = [];
    let authentications = 0;
    const commands = { recipients: 0, data: 0 };
    const server = new SMTPServer({
      secure,
      key,
      cert,
      logger: false,
      hidePIPELINING: true,
      disabledCommands: options.disableStartTls ? ['STARTTLS'] : [],
      onAuth(auth, _session, callback) {
        authentications++;
        callback(
          auth.username === 'fixture' && auth.password === 'fixture-only'
            ? null
            : new Error('Invalid auth'),
          { user: 'fixture' },
        );
      },
      onRcptTo(_address, _session, callback) {
        commands.recipients++;
        callback(
          options.recipientRefusedCode
            ? Object.assign(new Error('Fixture rejection'), {
                responseCode: options.recipientRefusedCode,
              })
            : undefined,
        );
      },
      onData(stream, session, callback) {
        commands.data++;
        let data = '';
        stream.setEncoding('utf8');
        stream.on('data', (chunk: string) => {
          data += chunk;
        });
        stream.on('end', () => {
          received.push({
            from: session.envelope.mailFrom ? session.envelope.mailFrom.address : '',
            to: session.envelope.rcptTo.map((value) => value.address),
            data,
          });
          if (!options.hangData)
            callback(options.rejectData ? new Error('DATA rejected fixture') : undefined);
        });
      },
    });
    server.on('error', () => undefined);
    server.listen(0, '127.0.0.1');
    await once(server.server, 'listening');
    const port = (server.server.address() as AddressInfo).port;
    const adapter = new SmtpRegistrationEmail({
      host: '127.0.0.1',
      port,
      secure,
      user: 'fixture',
      password: 'fixture-only',
      from: 'security@example.com',
      timeoutMs: options.timeoutMs ?? 2000,
    });
    return {
      adapter,
      received,
      close: () => new Promise<void>((resolve) => server.close(() => resolve())),
      port,
      authentications: () => authentications,
      commands,
    };
  }
  it('distinguishes rejection before DATA from an uncertain submission in real SMTP and PostgreSQL', async () => {
    const db = await createTestDatabase();
    const refusal = { recipientRefusedCode: 450 };
    const rejected = await fixture(true, refusal);
    const interrupted = await fixture(true, { hangData: true, timeoutMs: 1000 });
    try {
      const client = db.createClient();
      const other = db.createClient();
      const config = registrationTestConfig();
      const first = new PostgresEmailRegistration(
        client,
        rejected.adapter,
        undefined,
        new PostgresRegistrationLimits(client, config),
      );
      const limits = new PostgresRegistrationLimits(other, {
        ...config,
        limits: { ...config.limits, hashesPerMinute: 1 },
      });
      const second = new PostgresEmailRegistration(other, interrupted.adapter, undefined, limits);
      const refused = 'definite-rejection@example.com';
      const uncertain = 'uncertain-result@example.com';
      const installation = registrationInstallation();
      await expect(first.requestVerification(registrationRequest(refused))).rejects.toBeInstanceOf(
        SmtpNotSubmittedError,
      );
      await first.requestVerification(registrationRequest(refused)); // Explicit retry during cooldown.
      await expect(
        second.requestVerification(registrationRequest(uncertain, installation)),
      ).rejects.toThrow('DELIVERY_UNAVAILABLE');
      await second.requestVerification(registrationRequest(uncertain, installation));
      expect(rejected.commands).toEqual({ recipients: 1, data: 0 });
      expect(rejected.received).toHaveLength(0);
      expect(interrupted.commands).toEqual({ recipients: 1, data: 1 });
      expect(interrupted.received).toHaveLength(1);
      expect(
        await client.emailRegistration.findMany({
          orderBy: { canonical: 'asc' },
          select: { canonical: true, submissionState: true },
        }),
      ).toEqual([
        { canonical: refused, submissionState: 'not_submitted' },
        { canonical: uncertain, submissionState: 'uncertain' },
      ]);
      expect(await client.account.count()).toBe(0);
      for (const address of [refused, uncertain]) {
        for (const scope of ['email-cooldown', 'email-attempt-hour', 'email-hour']) {
          const key = createHmac('sha256', config.hmacKey)
            .update(`${scope}\0${address}`)
            .digest('hex');
          const budget = await client.registrationBudget.findUnique({ where: { key } });
          if (scope === 'email-hour' && address === refused) expect(budget).toBeNull();
          else expect(budget?.hits).toBe(1);
        }
      }
      refusal.recipientRefusedCode = 550;
      await expect(
        rejected.adapter.submitVerification({
          to: refused,
          token: generateOpaqueToken('e1').token,
          expiresAt: new Date(Date.now() + 60000),
        }),
      ).rejects.toBeInstanceOf(SmtpNotSubmittedError);
      expect(rejected.commands).toEqual({ recipients: 2, data: 0 });
      const token = interrupted.received[0]!.data.replace(/=\r\n/g, '').match(
        /e1\.[0-9a-f-]{36}\.[A-Za-z0-9_-]{43}/,
      )?.[0];
      expect(token).toBeDefined();
      const input = await preparedRegistration(second, {
        email: uncertain,
        token: token!,
        installation: installation.installation,
      });
      const result = await second.finalize(input, 'fixture-source');
      expect(result.status).toBe('account-created');
      await expect(limits.acquire('complete')).rejects.toThrow('RATE_LIMITED');
      const lookup = registrationReceipt(input);
      await expect(second.readReceipt(lookup, 'fixture-source')).resolves.toEqual({
        status: 'account-created',
      });
      expect(await client.account.count()).toBe(1);
    } finally {
      await Promise.all([db.dispose(), rejected.close(), interrupted.close()]);
    }
  });
  it.each([true, false])(
    'authenticates and submits the exact recipient with implicit TLS=%s',
    async (secure) => {
      const f = await fixture(secure);
      try {
        await f.adapter.checkAvailability();
        const token = generateOpaqueToken('e1').token;
        await f.adapter.submitVerification({
          to: 'Alice+tag@Example.com',
          token,
          expiresAt: new Date(Date.now() + 1800000),
          ...(secure ? { language: 'fr' } : {}),
        });
        expect(f.received).toHaveLength(1);
        expect(f.received[0]).toMatchObject({
          from: 'security@example.com',
          // The SMTP server normalizes DNS domain case; mailbox case and suffix stay exact.
          to: ['Alice+tag@example.com'],
        });
        const data = f.received[0]!.data.replace(/=\r\n/g, '');
        expect(data).toContain(token);
        expect(data).toContain(secure ? 'colle cette preuve' : 'paste this verification proof');
        expect(data).not.toContain('https://');
        expect(data).not.toContain('fixture-only');
      } finally {
        await f.close();
      }
    },
  );
  it('rejects an untrusted TLS certificate instead of weakening verification', async () => {
    const f = await fixture(true);
    try {
      setDefaultCACertificates(originalCertificates);
      await expect(f.adapter.checkAvailability()).rejects.toThrow('DELIVERY_UNAVAILABLE');
    } finally {
      setDefaultCACertificates([...originalCertificates, cert]);
      await f.close();
    }
  });
  it('sanitizes real SMTP authentication failures', async () => {
    const f = await fixture(true);
    try {
      const adapter = new SmtpRegistrationEmail({
        host: '127.0.0.1',
        port: f.port,
        secure: true,
        user: 'fixture',
        password: 'incorrect-secret',
        from: 'security@example.com',
        timeoutMs: 2000,
      });
      await expect(adapter.checkAvailability()).rejects.toThrow('DELIVERY_UNAVAILABLE');
      expect(f.received).toHaveLength(0);
    } finally {
      await f.close();
    }
  });
  it('reports rejected DATA as unavailable without exposing the proof', async () => {
    const f = await fixture(true, { rejectData: true });
    try {
      await f.adapter.checkAvailability();
      await expect(
        f.adapter.submitVerification({
          to: 'a@example.com',
          token: generateOpaqueToken('e1').token,
          expiresAt: new Date(),
        }),
      ).rejects.toThrow('DELIVERY_UNAVAILABLE');
    } finally {
      await f.close();
    }
  });
  it('refuses a STARTTLS downgrade before transmitting authentication credentials', async () => {
    const f = await fixture(false, { disableStartTls: true });
    try {
      await expect(f.adapter.checkAvailability()).rejects.toThrow('DELIVERY_UNAVAILABLE');
      expect(f.authentications()).toBe(0);
      expect(f.received).toHaveLength(0);
    } finally {
      await f.close();
    }
  });
  it('aborts a stalled DATA acknowledgement after sending without claiming acceptance', async () => {
    const f = await fixture(true, { hangData: true });
    try {
      await f.adapter.checkAvailability();
      const start = performance.now();
      await expect(
        f.adapter.submitVerification({
          to: 'a@example.com',
          token: generateOpaqueToken('e1').token,
          expiresAt: new Date(),
        }),
      ).rejects.toThrow('DELIVERY_UNAVAILABLE');
      expect(f.received).toHaveLength(1);
      expect(performance.now() - start).toBeLessThan(3500);
    } finally {
      await f.close();
    }
  });
  it('runs compiled Node ESM registration with real PostgreSQL and SMTP, then shuts down cleanly', async () => {
    const db = await createTestDatabase();
    const delivery = { rejectData: false };
    const f = await fixture(true, delivery);
    const child = spawn(
      process.execPath,
      [
        '--input-type=module',
        '-e',
        `
      import { createHttpApplication } from './dist/src/application.js';
      import { readHttpConfig } from './dist/src/config.js';
      import { readRegistrationConfig } from './dist/src/auth/registration/registration-config.js';
      import { diagnostics } from './dist/src/shared/observability/diagnostics.js';
      diagnostics.configure('TRACE');
      // Compose the compiled application with the test-only TLS sink and isolated schema.
      const { registration, ...config } = readHttpConfig({ ...process.env, REGISTRATION_ENABLED: 'false' });
      const app = await createHttpApplication({ ...config, registration: readRegistrationConfig(process.env) });
      await app.listen(0, '127.0.0.1');
      process.send({ url: await app.getUrl() });
      process.on('message', async message => {
        if (message === 'stop') { await app.close(); process.disconnect(); }
      });
    `,
      ],
      {
        env: {
          ...process.env,
          DATABASE_URL: db.url,
          NODE_ENV: 'test',
          API_HOST: '127.0.0.1',
          API_PORT: '0',
          REGISTRATION_ENABLED: 'true',
          LOGIN_ENABLED: 'false',
          VAULT_BOOTSTRAP_ENABLED: 'false',
          REGISTRATION_SMTP_HOST: '127.0.0.1',
          REGISTRATION_SMTP_PORT: String(f.port),
          REGISTRATION_SMTP_SECURE: 'true',
          REGISTRATION_SMTP_USER: 'fixture',
          REGISTRATION_SMTP_PASSWORD: 'fixture-only',
          REGISTRATION_SMTP_FROM: 'security@example.com',
          REGISTRATION_HMAC_KEY: 'c'.repeat(64),
          REGISTRATION_SMTP_TIMEOUT_MS: '2000',
          NODE_EXTRA_CA_CERTS: join(directory, 'cert.pem'),
        },
        stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
      },
    );
    let stdout = '';
    let stderr = '';
    child.stdout!.on('data', (chunk) => {
      stdout += String(chunk);
    });
    child.stderr!.on('data', (chunk) => {
      stderr += String(chunk);
    });
    const closed = once(child, 'close');
    try {
      const [message] = await once(child, 'message', { signal: AbortSignal.timeout(10000) });
      const base = (message as { url: string }).url;
      const email = 'Compiled+SMTP@example.com';
      const installation = registrationInstallation();
      const post = (action: string, body: unknown) =>
        fetch(`${base}/v1/auth/registration/${action}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        });
      const response = await post('request', registrationRequest(email, installation));
      expect(response.status).toBe(202);
      expect(await response.json()).toEqual({ status: 'accepted' });
      expect(f.received).toHaveLength(1);
      const tokenIn = (message: { data: string }) =>
        message.data.replace(/=\r\n/g, '').match(/e1\.[0-9a-f-]{36}\.[A-Za-z0-9_-]{43}/)?.[0];
      const token = tokenIn(f.received[0]!);
      if (!token) throw new Error('Verification token missing in SMTP message');
      const proof = { email, token, installation: installation.installation };
      const input = await preparedRegistration(
        {
          async prepare(proof) {
            const prepared = await post('prepare', proof);
            expect(prepared.status).toBe(200);
            return credentialDescriptorSchema.parse(await prepared.json());
          },
        },
        proof,
      );
      const completed = await post('complete', input);
      expect(completed.status).toBe(200);
      expect(await completed.json()).toEqual({ status: 'account-created' });
      const persisted = await db.createClient().emailRegistration.findUniqueOrThrow({
        where: { operationId: input.operationId },
        include: { account: { include: { credential: true } } },
      });
      expect(persisted).toMatchObject({
        canonical: email.toLowerCase(),
        submissionState: 'accepted',
        completedAt: expect.any(Date),
      });
      const verifier = persisted.account?.credential?.verifier;
      if (!verifier?.startsWith('$argon2id$')) throw new Error('Credential verifier missing');
      delivery.rejectData = true;
      const uncertain = await post('request', registrationRequest('Uncertain+SMTP@example.com'));
      expect(uncertain.status).toBe(202);
      expect(await uncertain.json()).toEqual({ status: 'accepted' });
      expect(f.received).toHaveLength(2);
      const uncertainToken = tokenIn(f.received[1]!);
      if (!uncertainToken) throw new Error('Verification token missing after DATA');
      child.send('stop');
      const [code] = await closed;
      expect(code).toBe(0);
      const rows = safeDiagnosticOutput(stdout + stderr, [
        email,
        email.toLowerCase(),
        'Uncertain+SMTP@example.com',
        'uncertain+smtp@example.com',
        'fixture-only',
        installation.installation,
        installation.installationCommitment,
        input.credentialSecret,
        verifier,
        'DATA rejected fixture',
        'c'.repeat(64),
        token,
        uncertainToken,
      ]);
      expectTracedRequests(rows, 'registration', [202, 200, 200, 202]);
      const acknowledgement = rows.findLast(
        (row) => row.event === 'http.request' && row.route === 'registration',
      );
      expect(rows).toContainEqual(
        expect.objectContaining({
          event: 'smtp.error',
          phase: 'submission',
          reason: 'uncertain',
          route: 'registration',
          requestId: acknowledgement?.requestId,
        }),
      );
    } finally {
      if (child.exitCode === null) {
        const exit = once(child, 'exit');
        child.kill('SIGTERM');
        await exit;
      }
      await f.close();
      await db.dispose();
    }
  }, 30000);
  it('closes stalled SMTP probes and submissions at the overall deadline', async () => {
    const sockets = new Set<Socket>();
    const server = createServer((socket) => {
      sockets.add(socket);
      socket.on('close', () => sockets.delete(socket));
    });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    try {
      const adapter = new SmtpRegistrationEmail({
        host: '127.0.0.1',
        port: (server.address() as AddressInfo).port,
        secure: true,
        user: 'fixture',
        password: 'fixture-only',
        from: 'security@example.com',
        timeoutMs: 100,
      });
      const start = performance.now();
      await expect(adapter.checkAvailability()).rejects.toThrow('DELIVERY_UNAVAILABLE');
      await expect(
        adapter.submitVerification({
          to: 'a@example.com',
          token: generateOpaqueToken('e1').token,
          expiresAt: new Date(),
        }),
      ).rejects.toThrow('DELIVERY_UNAVAILABLE');
      expect(performance.now() - start).toBeLessThan(1500);
    } finally {
      for (const socket of sockets) socket.destroy();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});
