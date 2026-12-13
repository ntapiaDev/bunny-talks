import { execFileSync } from 'node:child_process';
import { getDefaultResultOrder, setDefaultResultOrder } from 'node:dns';
import { once } from 'node:events';
import { chmodSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { request } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { getCACertificates, setDefaultCACertificates } from 'node:tls';
import { afterEach, describe, expect, it } from 'vitest';
import { SmtpRegistrationEmail } from '../../../src/auth/registration/smtp-registration-email.js';
import { generateOpaqueToken } from '../../../src/auth/sessions/session-token.js';
import {
  createMemoryInbox,
  createQualificationSmtpSink,
} from '../../support/qualification-smtp-sink.mjs';

describe('qualification SMTP sink', () => {
  const directories: string[] = [];
  const originalCAs = getCACertificates('default');
  afterEach(() => {
    setDefaultCACertificates(originalCAs);
    for (const directory of directories.splice(0))
      rmSync(directory, { recursive: true, force: true });
  });

  it('serves the complete verification token from a folded SMTP message over the loopback inbox', async () => {
    const directory = mkdtempSync(join(tmpdir(), 'bunny-smtp-sink-'));
    directories.push(directory);
    const keyFile = join(directory, 'server.key');
    const certFile = join(directory, 'server.pem');
    execFileSync(
      'openssl',
      [
        'req',
        '-x509',
        '-newkey',
        'rsa:2048',
        '-nodes',
        '-days',
        '1',
        '-subj',
        '/CN=wrong.invalid',
        '-addext',
        'subjectAltName=IP:127.0.0.1',
        '-keyout',
        keyFile,
        '-out',
        certFile,
      ],
      { stdio: 'pipe' },
    );
    chmodSync(keyFile, 0o600);
    const cert = readFileSync(certFile, 'utf8');
    const sink = createQualificationSmtpSink(
      {
        BUNNY_API_PROFILE: 'qualification',
        REGISTRATION_SMTP_USER: 'fixture',
        REGISTRATION_SMTP_PASSWORD: 'synthetic-smtp-password',
        API_TLS_KEY_FILE: keyFile,
        API_TLS_CERT_FILE: certFile,
      },
      { smtpPort: 0, webPort: 0 },
    );
    sink.smtp.listen(0, '127.0.0.1');
    sink.web.listen(0, '127.0.0.1');
    await Promise.all([once(sink.smtp.server, 'listening'), once(sink.web, 'listening')]);
    const smtpPort = (sink.smtp.server.address() as AddressInfo).port;
    const webPort = (sink.web.address() as AddressInfo).port;
    const adapter = new SmtpRegistrationEmail({
      host: '127.0.0.1',
      port: smtpPort,
      secure: true,
      user: 'fixture',
      password: 'synthetic-smtp-password',
      from: 'security@example.test',
      timeoutMs: 2000,
    });
    try {
      setDefaultCACertificates([...originalCAs, cert]);
      await adapter.checkAvailability();
      const inboxUrl = `http://127.0.0.1:${webPort}/messages`;
      expect(await (await fetch(inboxUrl)).text()).toBe('Aucun message.\n');
      const { token } = generateOpaqueToken('e1');
      await adapter.submitVerification({
        to: 'synthetic@example.com',
        token,
        expiresAt: new Date(Date.now() + 60000),
      });
      expect(sink.stored).toHaveLength(1);
      expect(sink.stored[0].data).toMatch(/Content-Transfer-Encoding: quoted-printable/i);
      expect(sink.stored[0].data).not.toContain(token);
      const response = await fetch(inboxUrl);
      expect(response.status).toBe(200);
      expect(response.headers.get('content-type')).toBe('text/plain; charset=utf-8');
      expect(response.headers.get('cache-control')).toBe('no-store');
      expect(response.headers.get('x-content-type-options')).toBe('nosniff');
      const body = await response.text();
      expect(body).toContain('Open Bunny Talks and paste this verification proof');
      expect(body.split(/\r?\n/)).toContain(token);
      expect(body).not.toContain('Content-Transfer-Encoding');
      const hostileHostStatus = await new Promise<number>((resolve, reject) => {
        const outgoing = request(
          {
            host: '127.0.0.1',
            port: webPort,
            path: '/messages',
            headers: { Host: `attacker.invalid:${webPort}` },
          },
          (incoming) => {
            incoming.resume();
            incoming.once('end', () => resolve(incoming.statusCode ?? 0));
          },
        );
        outgoing.once('error', reject);
        outgoing.end();
      });
      expect(hostileHostStatus).toBe(403);
      const hostileOrigin = await fetch(inboxUrl, {
        headers: { Origin: `http://attacker.invalid:${webPort}` },
      });
      expect(hostileOrigin.status).toBe(403);
      setDefaultCACertificates(originalCAs);
      await expect(adapter.checkAvailability()).rejects.toThrow('DELIVERY_UNAVAILABLE');
      setDefaultCACertificates([...originalCAs, cert]);
      const wrongAuth = new SmtpRegistrationEmail({
        host: '127.0.0.1',
        port: smtpPort,
        secure: true,
        user: 'fixture',
        password: 'wrong-synthetic-password',
        from: 'security@example.test',
        timeoutMs: 2000,
      });
      await expect(wrongAuth.checkAvailability()).rejects.toThrow('DELIVERY_UNAVAILABLE');
      const previousOrder = getDefaultResultOrder();
      setDefaultResultOrder('ipv4first');
      try {
        const wrongName = new SmtpRegistrationEmail({
          host: 'localhost',
          port: smtpPort,
          secure: true,
          user: 'fixture',
          password: 'synthetic-smtp-password',
          from: 'security@example.test',
          timeoutMs: 2000,
        });
        await expect(wrongName.checkAvailability()).rejects.toThrow('DELIVERY_UNAVAILABLE');
      } finally {
        setDefaultResultOrder(previousOrder);
      }
    } finally {
      await new Promise<void>((resolve) => sink.smtp.close(() => resolve()));
      await new Promise<void>((resolve) => sink.web.close(() => resolve()));
    }
  });

  it('bounds retained message count and total byte size in memory', () => {
    const inbox = createMemoryInbox();
    for (let index = 0; index < 40; index++) inbox.store({ id: index, bytes: 1024 });
    expect(inbox.messages).toHaveLength(32);
    expect(inbox.messages[0].id).toBe(8);
    expect(inbox.bytes).toBe(32 * 1024);
    inbox.store({ id: 99, bytes: 1024 * 1024 + 1 });
    expect(inbox.messages).toHaveLength(32);
  });

  it('requires explicit qualification and a matching TLS server name', () => {
    expect(() => createQualificationSmtpSink({})).toThrow('Qualification profile required');
  });
});
