import { execFileSync } from 'node:child_process';
import { chmodSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { readQualificationTlsOptions } from '../../../src/shared/http/qualification-tls.js';

describe('qualification HTTPS TLS setup', () => {
  const directories: string[] = [];
  afterEach(() => {
    for (const directory of directories.splice(0))
      rmSync(directory, { recursive: true, force: true });
  });

  it('accepts only a readable matching private key and a certificate with both qualification IP SANs', () => {
    const directory = mkdtempSync(join(tmpdir(), 'bunny-https-config-'));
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
        '/CN=fixture',
        '-addext',
        'subjectAltName=IP:10.0.2.2,IP:127.0.0.1',
        '-keyout',
        keyFile,
        '-out',
        certFile,
      ],
      { stdio: 'pipe' },
    );
    chmodSync(keyFile, 0o600);
    const options = readQualificationTlsOptions({ certFile, keyFile });
    expect(options.minVersion).toBe('TLSv1.2');
    expect(() =>
      readQualificationTlsOptions({ certFile: join(directory, 'missing.pem'), keyFile }),
    ).toThrow();
    const wrongKey = join(directory, 'wrong.key');
    execFileSync(
      'openssl',
      ['genpkey', '-algorithm', 'RSA', '-pkeyopt', 'rsa_keygen_bits:2048', '-out', wrongKey],
      { stdio: 'pipe' },
    );
    chmodSync(wrongKey, 0o600);
    expect(() => readQualificationTlsOptions({ certFile, keyFile: wrongKey })).toThrow();
  });
});
