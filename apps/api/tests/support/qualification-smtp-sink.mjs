import { Buffer } from 'node:buffer';
import { timingSafeEqual, X509Certificate } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import process from 'node:process';
import { createSecureContext } from 'node:tls';
import { pathToFileURL } from 'node:url';
import { SMTPServer } from 'smtp-server';
import { loadLocalEnv } from '../../scripts/local-env.mjs';
import { assertQualificationServerFiles } from '../../src/shared/http/qualification-tls.ts';

const host = '127.0.0.1';
const smtpPort = 2465;
const webPort = 8025;
const maxMessageBytes = 64 * 1024;
const maxMessages = 32;
const maxStoredBytes = 1024 * 1024;

function readableBody(message) {
  const separator = /\r?\n\r?\n/.exec(message);
  if (!separator) return '[Message illisible]';
  const headers = message.slice(0, separator.index).replace(/\r?\n[ \t]+/g, ' ');
  const type = /^content-type:[ \t]*([^;\s]+)/im.exec(headers)?.[1].toLowerCase();
  if (type && type !== 'text/plain') return '[Format de message non pris en charge]';
  const encoding = /^content-transfer-encoding:[ \t]*(\S+)/im.exec(headers)?.[1].toLowerCase();
  const body = message.slice(separator.index + separator[0].length);
  switch (encoding) {
    case 'quoted-printable':
      return Buffer.from(
        body
          .replace(/=\r?\n/g, '')
          .replace(/=([0-9a-f]{2})/gi, (_, hex) => String.fromCharCode(Number.parseInt(hex, 16))),
        'latin1',
      ).toString('utf8');
    case 'base64':
      return Buffer.from(body, 'base64').toString('utf8');
    case undefined:
    case '7bit':
    case '8bit':
      return body;
    default:
      return '[Encodage de message non pris en charge]';
  }
}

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
  assertQualificationServerFiles(keyFile, certFile);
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
      'content-type': 'text/plain; charset=utf-8',
      'cache-control': 'no-store',
      'content-security-policy': "default-src 'none'; frame-ancestors 'none'",
      'x-content-type-options': 'nosniff',
    });
    for (const { receivedAt, from, to, data } of inbox.messages) {
      response.write(`--- ${receivedAt} ---\nDe : ${from}\nÀ : ${to.join(', ')}\n\n`);
      response.write(readableBody(data));
      response.write('\n\n');
    }
    response.end(inbox.messages.length === 0 ? 'Aucun message.\n' : undefined);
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
