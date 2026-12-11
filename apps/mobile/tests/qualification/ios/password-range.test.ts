import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { request } from 'node:https';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import {
  passwordRangeInput,
  passwordRangeLimit,
  passwordRangeProbes,
} from '../../../qualification/ios/password-range';
import { startPasswordRangeReceiver } from '../../../qualification/ios/password-range-receiver';

it('matches the independent receiver prefixes for each synthetic iOS input', () => {
  for (const [name, prefix] of passwordRangeProbes) {
    expect(
      createHash('sha1').update(passwordRangeInput(name)).digest('hex').slice(0, 5).toUpperCase(),
    ).toBe(prefix);
  }
});

it('records the real TLS request, framing and connection and observes a forbidden destination', async () => {
  const working = mkdtempSync('/tmp/bunny-password-range-');
  try {
    const certs = join(working, 'certs');
    execFileSync('bash', ['qualification/ios/certificates.sh', certs], { stdio: 'pipe' });
    const receiver = await startPasswordRangeReceiver(certs, 0);
    try {
      const ca = readFileSync(join(certs, 'ca.pem'));
      const exact = passwordRangeProbes[0][1];
      for (const port of [receiver.ports.A, receiver.ports.B]) {
        const bytes = await new Promise<number>((resolve, reject) => {
          const call = request(
            {
              host: '127.0.0.1',
              port,
              path: '/range/' + exact,
              ca,
              agent: false,
              headers: {
                Host: 'localhost:' + port,
                'Add-Padding': 'true',
                'User-Agent': 'PasswordRange',
                'Accept-Language': '*',
                'Cache-Control': 'no-store',
                'Accept-Encoding': 'identity',
              },
            },
            (response) => {
              let count = 0;
              response.on('data', (chunk: Buffer) => {
                count += chunk.length;
              });
              response.on('error', reject);
              response.on('end', () => resolve(count));
            },
          );
          call.on('error', reject);
          call.end();
        });
        expect(bytes).toBe(passwordRangeLimit);
      }
      const result = await fetch('http://127.0.0.1:' + receiver.ports.control + '/runtime');
      expect(result.headers.get('x-bunny-fixture-pid')).toBe(String(process.pid));
      const snapshot: unknown = await result.json();
      expect(snapshot).toMatchObject({
        overflow: false,
        connections: [
          { id: 1, destination: 'A', tls: expect.stringMatching(/^TLSv1\.[23]$/u) },
          { id: 2, destination: 'B', tls: expect.stringMatching(/^TLSv1\.[23]$/u) },
        ],
        events: ['A', 'B'].map((destination, index) => ({
          destination,
          path: 'exact',
          connectionId: index + 1,
          headersSent: true,
          configuredFraming: 'length',
          finished: true,
          passwordRangeRequest: true,
          passwordRangeBytesOffered: passwordRangeLimit,
        })),
      });
    } finally {
      await receiver.close();
    }
  } finally {
    rmSync(working, { recursive: true, force: true });
  }
});
