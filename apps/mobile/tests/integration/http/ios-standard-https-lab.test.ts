import { execFileSync } from 'node:child_process';
import { readFileSync, rmSync } from 'node:fs';
import { request } from 'node:https';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { labPath, routes, session } from '../../../qualification/https/ios-standard-https-lab-plan';
import { fixtureJson, startFixture } from '../../../qualification/https/server';

it('serves the session and same-origin redirect alongside a fixture with the wrong SAN', async () => {
  const directory = join(tmpdir(), 'bunny-https-lab-test-' + crypto.randomUUID());
  try {
    execFileSync('bash', ['qualification/https/certificates.sh', directory], { stdio: 'pipe' });
    const ca = readFileSync(join(directory, 'ca.pem'));
    const start = (primaryCertificate: 'server' | 'wrong') =>
      startFixture(directory, 0, '127.0.0.1', {
        primaryCertificate,
        routes: routes('nominal'),
      });
    const call = (port: number, path: string, method: string) =>
      new Promise<{ status: number | undefined; body: string; location: string | undefined }>(
        (resolve, reject) => {
          const req = request(
            {
              hostname: '127.0.0.1',
              servername: 'localhost',
              port,
              ca,
              agent: false,
              method,
              path,
              headers: { Host: 'localhost:' + port },
            },
            (response) => {
              let body = '';
              response.on('error', reject);
              response.setEncoding('utf8').on('data', (chunk: string) => {
                body += chunk;
              });
              response.on('end', () =>
                resolve({ status: response.statusCode, body, location: response.headers.location }),
              );
            },
          );
          req.on('error', reject).end();
        },
      );
    const [trusted, wrongName] = await Promise.allSettled([start('server'), start('wrong')]);
    try {
      if (trusted.status === 'rejected') throw trusted.reason;
      if (wrongName.status === 'rejected') throw wrongName.reason;
      const { ports } = trusted.value;
      const wrongPorts = wrongName.value.ports;
      expect(new Set([...Object.values(ports), ...Object.values(wrongPorts)]).size).toBe(12);
      expect(await call(ports.A, session, 'GET')).toMatchObject({ status: 200, body: fixtureJson });
      expect(await call(ports.A, labPath('redirect-same'), 'POST')).toMatchObject({
        status: 303,
        location: 'https://localhost:' + ports.A + session,
      });
      await expect(call(wrongPorts.A, session, 'GET')).rejects.toMatchObject({
        code: 'ERR_TLS_CERT_ALTNAME_INVALID',
      });
      const events = async (control: number) =>
        (await fetch(`http://127.0.0.1:${control}/events`)).json();
      expect(await events(ports.control)).toMatchObject([
        { destination: 'A', path: session, iosPrimaryTarget: true },
        { destination: 'A', path: labPath('redirect-same'), iosPrimaryTarget: true },
      ]);
      expect(await events(wrongPorts.control)).toEqual([]);
    } finally {
      await Promise.all([
        trusted.status === 'fulfilled' && trusted.value.close(),
        wrongName.status === 'fulfilled' && wrongName.value.close(),
      ]);
    }
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
