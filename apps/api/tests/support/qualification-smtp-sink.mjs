import { Buffer } from 'node:buffer';
import { lstatSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { isAbsolute, relative } from 'node:path';
import { timingSafeEqual, X509Certificate } from 'node:crypto';
import { createServer } from 'node:http';
import process from 'node:process';
import { createSecureContext } from 'node:tls';
import { pathToFileURL } from 'node:url';
import { SMTPServer } from 'smtp-server';
import { loadLocalEnv } from '../../local-env.mjs';

const host = '127.0.0.1';
const smtpPort = 2465;
const webPort = 8025;
const maxMessageBytes = 64 * 1024;
const maxMessages = 32;
const maxStoredBytes = 1024 * 1024;

export function createMemoryInbox() {
  const messages = [];
  let bytes = 0;
  return {
    messages,
    get bytes() {
      return bytes;
    },
    store(record) {
      if (record.bytes > maxStoredBytes) return;
      while (
        messages.length &&
        (messages.length >= maxMessages || bytes + record.bytes > maxStoredBytes)
      ) {
        bytes -= messages.shift().bytes;
      }
      messages.push(record);
      bytes += record.bytes;
    },
    limits: { maxMessageBytes, maxMessages, maxStoredBytes },
  };
}

export function createQualificationSmtpSink(env = process.env, ports = {}) {
  if (env.BUNNY_API_PROFILE !== 'qualification') throw new Error('Qualification profile required');
  const user = env.REGISTRATION_SMTP_USER ?? '';
  const password = env.REGISTRATION_SMTP_PASSWORD ?? '';
  const keyFile = env.API_TLS_KEY_FILE;
  const certFile = env.API_TLS_CERT_FILE;
  if (!user || password.length < 16 || !keyFile || !certFile)
    throw new Error('Invalid SMTP sink configuration');
  const keyLink = lstatSync(keyFile);
  const keyStat = statSync(keyFile);
  const relativeKey = relative(realpathSync(tmpdir()), realpathSync(keyFile));
  if (
    keyLink.isSymbolicLink() ||
    !keyStat.isFile() ||
    (keyStat.mode & 0o077) !== 0 ||
    isAbsolute(relativeKey) ||
    relativeKey === '..' ||
    relativeKey.startsWith(`..${process.platform === 'win32' ? '\\' : '/'}`)
  )
    throw new Error('Unsafe SMTP TLS key permissions');
  const key = readFileSync(keyFile);
  const cert = readFileSync(certFile);
  createSecureContext({ key, cert, minVersion: 'TLSv1.2' });
  const certificate = new X509Certificate(cert);
  if (!certificate.checkIP(host)) throw new Error('SMTP certificate does not match loopback');
  const inbox = createMemoryInbox();
  const smtpPort = ports.smtpPort ?? 2465;
  const webPort = ports.webPort ?? 8025;
  const smtp = new SMTPServer({
    secure: true,
    key,
    cert,
    minVersion: 'TLSv1.2',
    name: 'localhost',
    logger: false,
    maxMessageSize: maxMessageBytes,
    authMethods: ['PLAIN', 'LOGIN'],
    onAuth(auth, _session, callback) {
      const suppliedUser = Buffer.from(String(auth.username ?? ''));
      const suppliedPassword = Buffer.from(String(auth.password ?? ''));
      const expectedUser = Buffer.from(user);
      const expectedPassword = Buffer.from(password);
      const validUser =
        suppliedUser.length === expectedUser.length && timingSafeEqual(suppliedUser, expectedUser);
      const validPassword =
        suppliedPassword.length === expectedPassword.length &&
        timingSafeEqual(suppliedPassword, expectedPassword);
      callback(
        validUser && validPassword ? null : new Error('Authentication failed'),
        validUser && validPassword ? { user } : undefined,
      );
    },
    onData(stream, session, callback) {
      const chunks = [];
      let size = 0;
      let finished = false;
      const finish = (error) => {
        if (finished) return;
        finished = true;
        callback(error);
      };
      stream.on('data', (chunk) => {
        if (finished) return;
        size += chunk.length;
        if (size > maxMessageBytes) {
          finish(new Error('Message exceeds qualification limit'));
          stream.destroy();
          return;
        }
        chunks.push(Buffer.from(chunk));
      });
      stream.on('error', () => finish(new Error('Message could not be received')));
      stream.on('end', () => {
        if (finished || size > maxMessageBytes) return;
        const data = Buffer.concat(chunks).toString('utf8');
        const record = {
          receivedAt: new Date().toISOString(),
          from: session.envelope.mailFrom?.address ?? '',
          to: session.envelope.rcptTo.map((item) => item.address),
          data,
          bytes: size,
        };
        inbox.store(record);
        finish();
      });
    },
  });
  smtp.on('error', () => undefined);
  const web = createServer((request, response) => {
    if (
      request.socket.remoteAddress !== '127.0.0.1' &&
      request.socket.remoteAddress !== '::ffff:127.0.0.1'
    ) {
      response.writeHead(403).end();
      return;
    }
    if (request.method !== 'GET' || request.url !== '/messages') {
      response.writeHead(404).end();
      return;
    }
    const address = web.address();
    const expectedHost = `127.0.0.1:${address?.port ?? webPort}`;
    const origin = request.headers.origin;
    if (
      request.headers.host !== expectedHost ||
      (origin !== undefined && origin !== `http://${expectedHost}`)
    ) {
      response.writeHead(403).end();
      return;
    }
    response.writeHead(200, {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      'content-security-policy': "default-src 'none'; frame-ancestors 'none'",
      'x-content-type-options': 'nosniff',
    });
    response.end(JSON.stringify({ count: inbox.messages.length, messages: inbox.messages }));
  });
  return {
    smtp,
    web,
    stored: inbox.messages,
    inbox,
    limits: { ...inbox.limits, host, smtpPort, webPort },
  };
}

async function main() {
  loadLocalEnv();
  const sink = createQualificationSmtpSink();
  try {
    await new Promise((resolve, reject) => {
      sink.smtp.once('error', reject);
      sink.smtp.listen(smtpPort, host, resolve);
    });
    await new Promise((resolve, reject) => {
      sink.web.once('error', reject);
      sink.web.listen(webPort, host, resolve);
    });
  } catch (error) {
    if (sink.smtp.server.listening) sink.smtp.close(() => undefined);
    if (sink.web.listening) sink.web.close(() => undefined);
    throw error;
  }
  process.stdout.write(
    'Qualification SMTP sink listening on loopback; inbox is memory-only at /messages.\n',
  );
  const close = () => {
    sink.smtp.close(() => undefined);
    sink.web.close(() => undefined);
  };
  process.once('SIGINT', close);
  process.once('SIGTERM', close);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    await main();
  } catch {
    process.stderr.write('Qualification SMTP sink startup failed\n');
    process.exitCode = 1;
  }
}
