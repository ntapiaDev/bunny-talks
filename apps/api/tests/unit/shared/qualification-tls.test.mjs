import { spawnSync } from 'node:child_process';
import { X509Certificate } from 'node:crypto';
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import process from 'node:process';
import { fileURLToPath, URL } from 'node:url';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { serializeQualificationEnvironment } from '../../../scripts/local-env.mjs';

const script = fileURLToPath(new URL('../../../scripts/qualification-tls.mjs', import.meta.url));
let home;
let apiEnv;
let tls;
let env;
const values = {
  DATABASE_URL: 'postgresql://bunny_dev:fixture-only@127.0.0.1:15433/bunny_talks',
  REGISTRATION_HMAC_KEY: 'a'.repeat(64),
  VAULT_RECEIPT_KEYS: '[{"id":"fixture","key":"synthetic"}]',
  API_TLS_CERT_FILE: '/tmp/previous/server.pem',
  API_TLS_KEY_FILE: '/tmp/previous/server.key',
  NODE_EXTRA_CA_CERTS: '/tmp/previous/ca.pem',
};

beforeEach(() => {
  home = mkdtempSync('/tmp/bunny-tls-test.');
  const qualification = join(home, '.config/bunny-talks/qualification');
  mkdirSync(qualification, { recursive: true, mode: 0o700 });
  apiEnv = join(qualification, 'api.env');
  tls = join(qualification, 'tls');
  env = { HOME: home, PATH: process.env.PATH };
  writeFileSync(apiEnv, '# Keep this comment\n' + serializeQualificationEnvironment(values), {
    mode: 0o600,
  });
});

afterEach(() => {
  if (home) rmSync(home, { recursive: true, force: true });
});

function cli(...args) {
  return spawnSync(process.execPath, [script, ...args], { env, encoding: 'utf8' });
}

function validate(path = apiEnv) {
  return spawnSync(
    process.execPath,
    [
      '--input-type=module',
      '-e',
      `
    import { checkQualificationTls } from ${JSON.stringify(new URL('../../../scripts/qualification-tls.mjs', import.meta.url).href)};
    import { readQualificationEnvironment } from ${JSON.stringify(new URL('../../../scripts/local-env.mjs', import.meta.url).href)};
    checkQualificationTls(readQualificationEnvironment(process.argv[1], {}));
  `,
      path,
    ],
    { env, encoding: 'utf8' },
  );
}

it('keeps the CA, rewrites only the TLS references and accepts both server generations', () => {
  const initialized = cli('init');
  expect(initialized.status, initialized.stderr).toBe(0);
  const old = readFileSync(apiEnv, 'utf8');
  const firstCa = readFileSync(join(tls, 'ca.pem'));
  const existing = cli('init');
  expect(existing.status).toBe(1);
  expect(existing.stderr).toContain('TLS already exists');
  expect(readFileSync(apiEnv, 'utf8')).toBe(old);
  expect(validate().status).toBe(0);

  const renewed = cli('renew');
  expect(renewed.status, renewed.stderr).toBe(0);
  const updated = readFileSync(apiEnv, 'utf8');
  expect(updated).not.toBe(old);
  expect(updated).toContain('# Keep this comment');
  for (const name of ['DATABASE_URL', 'REGISTRATION_HMAC_KEY', 'VAULT_RECEIPT_KEYS'])
    expect(updated).toContain(serializeQualificationEnvironment({ [name]: values[name] }));
  expect(readFileSync(join(tls, 'ca.pem'))).toEqual(firstCa);
  expect(statSync(join(tls, 'ca.key')).mode & 0o777).toBe(0o600);
  expect(validate().status).toBe(0);
});

it('refuses renewal with unsafe or missing CA keys and produces distinct negative fixtures', () => {
  const initialized = cli('init');
  expect(initialized.status, initialized.stderr).toBe(0);
  const before = readFileSync(apiEnv, 'utf8');
  const key = join(tls, 'ca.key');
  chmodSync(key, 0o640);
  const unsafe = cli('renew');
  expect(unsafe.status).toBe(1);
  expect(unsafe.stderr).toContain('Restore the pair');
  expect(validate().status).toBe(1);
  expect(readFileSync(apiEnv, 'utf8')).toBe(before);
  chmodSync(key, 0o600);
  const fixtures = join(home, 'negative');
  const negative = cli('negative', fixtures);
  expect(negative.status, negative.stderr).toBe(0);
  const read = (file) => new X509Certificate(readFileSync(file));
  const ca = read(join(tls, 'ca.pem'));
  const unknown = read(join(fixtures, 'unknown.pem'));
  const wrong = read(join(fixtures, 'wrong.pem'));
  expect(unknown.verify(ca.publicKey)).toBe(false);
  expect(unknown.verify(read(join(fixtures, 'unknown-ca.pem')).publicKey)).toBe(true);
  expect(wrong.verify(ca.publicKey)).toBe(true);
  expect(wrong.checkIP('10.0.2.2')).toBeUndefined();
  rmSync(key);
  expect(cli('renew').status).toBe(1);
  expect(readFileSync(apiEnv, 'utf8')).toBe(before);
});
