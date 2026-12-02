import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import process from 'node:process';
import { URL } from 'node:url';
import { test } from 'vitest';
import {
  loadLocalEnv,
  readQualificationEnvironment,
  selectedLocalEnvPath,
  serializeQualificationEnvironment,
  replaceQualificationTlsFiles,
  validateSelectedEnvironment,
} from '../../../scripts/local-env.mjs';

test('loads a local env file while preserving injected variables', () => {
  const directory = mkdtempSync(join(tmpdir(), 'bunny-env-test-'));
  const path = join(directory, '.env');
  const previousSelectedPath = process.env.BUNNY_API_ENV_FILE;
  const previousFileValue = process.env.BUNNY_TEST_FILE_VALUE;
  const previousInjectedValue = process.env.BUNNY_TEST_INJECTED_VALUE;
  try {
    delete process.env.BUNNY_API_ENV_FILE;
    delete process.env.BUNNY_TEST_FILE_VALUE;
    process.env.BUNNY_TEST_INJECTED_VALUE = 'injected';
    writeFileSync(path, 'BUNNY_TEST_FILE_VALUE=from_file\nBUNNY_TEST_INJECTED_VALUE=from_file\n', {
      mode: 0o600,
    });
    loadLocalEnv(path);
    assert.equal(process.env.BUNNY_TEST_FILE_VALUE, 'from_file');
    assert.equal(process.env.BUNNY_TEST_INJECTED_VALUE, 'injected');
    loadLocalEnv(join(directory, 'absent'));
    assert.throws(() => loadLocalEnv(directory));
    const alias = join(directory, 'alias');
    symlinkSync(path, alias);
    assert.throws(() => loadLocalEnv(alias), /environment file permissions are unsafe/);
    chmodSync(path, 0o644);
    assert.throws(() => loadLocalEnv(path), /environment file permissions are unsafe/);
  } finally {
    if (previousSelectedPath === undefined) delete process.env.BUNNY_API_ENV_FILE;
    else process.env.BUNNY_API_ENV_FILE = previousSelectedPath;
    if (previousFileValue === undefined) delete process.env.BUNNY_TEST_FILE_VALUE;
    else process.env.BUNNY_TEST_FILE_VALUE = previousFileValue;
    if (previousInjectedValue === undefined) delete process.env.BUNNY_TEST_INJECTED_VALUE;
    else process.env.BUNNY_TEST_INJECTED_VALUE = previousInjectedValue;
    rmSync(directory, { recursive: true, force: true });
  }
});

test('selects only the durable user qualification environment path', () => {
  const path = resolve(homedir(), '.config/bunny-talks/qualification/api.env');
  assert.equal(selectedLocalEnvPath({ BUNNY_API_ENV_FILE: path }), path);
  assert.throws(
    () => selectedLocalEnvPath({ BUNNY_API_ENV_FILE: '/tmp/qualification.env' }),
    /Invalid selected API environment file/,
  );
  assert.throws(
    () => selectedLocalEnvPath({ BUNNY_API_PROFILE: 'qualification' }),
    /explicitly selected environment file/,
  );
});

function withQualificationProcess(check) {
  const home = mkdtempSync(join(tmpdir(), 'bunny-qualification-home-'));
  const directory = join(home, '.config/bunny-talks/qualification');
  const path = join(directory, 'api.env');
  const database = 'postgresql://bunny_dev:fixture@127.0.0.1:15433/bunny_talks';
  const testDatabase = 'postgresql://bunny_test:fixture@127.0.0.1:15433/bunny_talks_test';
  const loader = new URL('../../../scripts/local-env.mjs', import.meta.url).href;
  const prismaConfig = new URL('../../../prisma.config.ts', import.meta.url).href;
  const env = { HOME: home, BUNNY_API_ENV_FILE: path };
  const load = `const { loadLocalEnv } = await import(${JSON.stringify(loader)}); loadLocalEnv();`;
  const run = (source, environment) =>
    spawnSync(process.execPath, ['--input-type=module', '-e', source], {
      env: environment,
      encoding: 'utf8',
      timeout: 5000,
    });
  const marked = { ...env, BUNNY_API_PROFILE: 'qualification' };
  const writeSelected = () =>
    writeFileSync(
      path,
      serializeQualificationEnvironment({
        DATABASE_URL: database,
        TEST_DATABASE_URL: testDatabase,
      }),
      { mode: 0o600 },
    );
  try {
    mkdirSync(directory, { recursive: true, mode: 0o700 });
    check({
      home,
      path,
      database,
      testDatabase,
      prismaConfig,
      env,
      load,
      run,
      marked,
      writeSelected,
    });
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
}

test('revalidates the selected environment across the Node process that loads Prisma config', () => {
  withQualificationProcess(
    ({ load, prismaConfig, testDatabase, database, run, env, writeSelected }) => {
      writeSelected();
      const result = run(
        `${load}
      import assert from 'node:assert/strict';
      import { execFileSync } from 'node:child_process';
      const script = ${JSON.stringify(`
        import assert from 'node:assert/strict';
        const { default: config } = await import(${JSON.stringify(prismaConfig)});
        assert.equal(config.datasource.url, process.env.DATABASE_URL);
        ${load}
        assert.equal(process.env.BUNNY_API_PROFILE, 'qualification');
      `)};
      execFileSync(process.execPath, ['--input-type=module', '-e', script], {
        env: { ...process.env }, stdio: 'inherit',
      });
      execFileSync(process.execPath, ['--input-type=module', '-e', script], {
        env: {
          ...process.env,
          NODE_ENV: 'test', VITEST_POOL_ID: '1', VITEST_WORKER_ID: '1',
          DATABASE_URL: ${JSON.stringify(testDatabase + '?schema=test_0123456789abcdef0123456789abcdef')},
        }, stdio: 'inherit',
      });
      loadLocalEnv();
      assert.equal(process.env.DATABASE_URL, ${JSON.stringify(database)});`,
        env,
      );
      assert.equal(result.status, 0, result.stderr);
    },
  );
});

test('refuses invalid qualification environments in a fresh Node process', () => {
  withQualificationProcess(({ home, path, database, load, marked, run, writeSelected }) => {
    assert.match(run(load, marked).stderr, /environment file is unavailable/);
    writeSelected();
    assert.match(
      run(load, { HOME: home, BUNNY_API_PROFILE: 'qualification' }).stderr,
      /explicitly selected environment file/,
    );
    assert.match(
      run(load, { ...marked, BUNNY_API_ENV_FILE: join(home, 'other.env') }).stderr,
      /Invalid selected API environment file/,
    );
    for (const patch of [
      { BUNNY_API_PROFILE: 'permanent' },
      { DATABASE_URL: database.replace(':15433/', ':15432/') },
    ])
      assert.match(run(load, { ...marked, ...patch }).stderr, /Conflicting inherited/);
    chmodSync(path, 0o640);
    assert.match(run(load, marked).stderr, /environment file permissions are unsafe/);
    chmodSync(path, 0o600);
    writeFileSync(path, '', { mode: 0o600 });
    assert.match(run(load, marked).stderr, /Invalid qualification database destination/);
    writeFileSync(path, `DATABASE_URL='${database.replace(':15433/', ':15432/')}'\n`);
    assert.match(run(load, marked).stderr, /Invalid qualification database destination/);
    writeFileSync(path, `DATABASE_URL='${database}'\nBUNNY_API_PROFILE='qualification'\n`);
    assert.match(run(load, marked).stderr, /profile marker must not be stored/);
  });
});

test('refuses inherited database, PostgreSQL and application secret values in qualification mode', () => {
  const selected = {
    DATABASE_URL: 'postgresql://bunny_dev:qualification@127.0.0.1:15433/bunny_talks',
    TEST_DATABASE_URL: 'postgresql://bunny_test:test@127.0.0.1:15433/bunny_talks_test',
    POSTGRES_PASSWORD: 'qualification-admin',
    REGISTRATION_HMAC_KEY: 'a'.repeat(64),
    API_HOST: '127.0.0.1',
    API_PORT: '30443',
  };
  assert.throws(
    () => validateSelectedEnvironment(selected, { DATABASE_URL: 'permanent-destination' }),
    /Conflicting inherited API environment value/,
  );
  assert.throws(
    () => validateSelectedEnvironment(selected, { POSTGRES_USER: 'bunny_dev' }),
    /Conflicting inherited API environment value/,
  );
  assert.throws(
    () => validateSelectedEnvironment(selected, { REGISTRATION_HMAC_KEY: 'b'.repeat(64) }),
    /Conflicting inherited API environment value/,
  );
  assert.throws(
    () => validateSelectedEnvironment(selected, { REGISTRATION_UNEXPECTED_OVERRIDE: 'enabled' }),
    /Conflicting inherited API environment value/,
  );
  assert.throws(
    () => validateSelectedEnvironment(selected, { NODE_EXTRA_CA_CERTS: '/tmp/other-ca.pem' }),
    /Conflicting inherited API environment value/,
  );
  const tlsOverride = { NODE_TLS_REJECT_UNAUTHORIZED: '0' };
  assert.throws(
    () => validateSelectedEnvironment(selected, tlsOverride),
    /certificate verification/,
  );
  assert.throws(
    () => validateSelectedEnvironment({ ...selected, ...tlsOverride }, {}),
    /certificate verification/,
  );
  assert.doesNotThrow(() => validateSelectedEnvironment(selected, {}));
  const vitest = { VITEST_POOL_ID: '1', VITEST_WORKER_ID: '1' };
  assert.throws(
    () =>
      validateSelectedEnvironment(selected, {
        NODE_ENV: 'test',
        DATABASE_URL:
          'postgresql://bunny_test:test@127.0.0.1:15433/bunny_talks_test?schema=test_0123456789abcdef0123456789abcdef',
      }),
    /Conflicting inherited API environment value/,
  );
  const testEnvironment = {
    ...vitest,
    NODE_ENV: 'test',
    DATABASE_URL: `${selected.TEST_DATABASE_URL}?schema=test_0123456789abcdef0123456789abcdef`,
  };
  assert.doesNotThrow(() => validateSelectedEnvironment(selected, testEnvironment));
  assert.doesNotThrow(() =>
    validateSelectedEnvironment(selected, {
      ...testEnvironment,
      API_HOST: '127.0.0.1',
      API_PORT: '49152',
      REGISTRATION_ENABLED: 'false',
      LOGIN_HMAC_KEY: 'b'.repeat(64),
    }),
  );
  for (const patch of [
    { DATABASE_URL: testEnvironment.DATABASE_URL.replace(':15433/', ':15432/') },
    { DATABASE_URL: testEnvironment.DATABASE_URL.replace('bunny_test:test@', 'bunny_test:other@') },
    { API_HOST: '127.0.0.1', API_PORT: '30443', LOGIN_ENABLED: 'true' },
    { API_HOST: '0.0.0.0', API_PORT: '49152' },
    { API_HOST: '127.0.0.1', API_PORT: '49152', API_TLS_MODE: 'https' },
    { API_HOST: '127.0.0.1', API_PORT: '49152', REGISTRATION_SMTP_PORT: '49153' },
    { API_HOST: '127.0.0.1', API_PORT: '49152', NODE_EXTRA_CA_CERTS: '/tmp/fixture.pem' },
  ])
    assert.throws(
      () => validateSelectedEnvironment(selected, { ...testEnvironment, ...patch }),
      /Conflicting inherited API environment value/,
    );
});

test('serializes and reloads receipt key JSON through the real environment parser and bootstrap config', async () => {
  const { readBootstrapConfig } = await import('../../../src/vault/bootstrap/bootstrap-config.js');
  const directory = mkdtempSync(join(tmpdir(), 'bunny-env-roundtrip-'));
  const path = join(directory, 'api.env');
  const key = 'd'.repeat(64);
  try {
    writeFileSync(
      path,
      serializeQualificationEnvironment({
        VAULT_BOOTSTRAP_ENABLED: 'true',
        VAULT_BOOTSTRAP_QUOTA_KEY: 'c'.repeat(64),
        VAULT_RECEIPT_ACTIVE_KEY_ID: 'qualification-1',
        VAULT_RECEIPT_KEYS: JSON.stringify([{ id: 'qualification-1', key }]),
      }),
      { mode: 0o600 },
    );
    const loaded = readQualificationEnvironment(path, {});
    const config = readBootstrapConfig(loaded);
    assert.equal(config.keys.getKey('qualification-1').export().toString('hex'), key);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test('replaces TLS file references once while preserving other private values', () => {
  const directory = mkdtempSync(join(tmpdir(), 'bunny-env-tls-'));
  const path = join(directory, 'api.env');
  const stable = {
    DATABASE_URL: 'postgresql://fixture@127.0.0.1/db',
    REGISTRATION_HMAC_KEY: 'a'.repeat(64),
    VAULT_RECEIPT_KEYS: JSON.stringify([{ id: 'fixture', key: 'b'.repeat(64) }]),
    API_TLS_CERT_FILE: '/tmp/old/cert.pem',
    API_TLS_KEY_FILE: '/tmp/old/key.pem',
    NODE_EXTRA_CA_CERTS: '/tmp/old/ca.pem',
  };
  try {
    writeFileSync(path, serializeQualificationEnvironment(stable), { mode: 0o600 });
    replaceQualificationTlsFiles(path, {
      certFile: '/tmp/new/cert.pem',
      keyFile: '/tmp/new/key.pem',
      caFile: '/tmp/new/ca.pem',
    });
    const updated = readQualificationEnvironment(path, {});
    assert.deepEqual(
      Object.fromEntries(
        Object.keys(stable)
          .filter((key) => !key.startsWith('API_TLS_') && key !== 'NODE_EXTRA_CA_CERTS')
          .map((key) => [key, updated[key]]),
      ),
      Object.fromEntries(
        Object.keys(stable)
          .filter((key) => !key.startsWith('API_TLS_') && key !== 'NODE_EXTRA_CA_CERTS')
          .map((key) => [key, stable[key]]),
      ),
    );
    assert.equal(updated.API_TLS_CERT_FILE, '/tmp/new/cert.pem');
    assert.equal(updated.API_TLS_KEY_FILE, '/tmp/new/key.pem');
    assert.equal(updated.NODE_EXTRA_CA_CERTS, '/tmp/new/ca.pem');
    const duplicate = `${readFileSync(path, 'utf8')}API_TLS_CERT_FILE='/tmp/duplicate.pem'\n`;
    writeFileSync(path, duplicate, { mode: 0o600 });
    assert.throws(
      () =>
        replaceQualificationTlsFiles(path, {
          certFile: '/tmp/next/cert.pem',
          keyFile: '/tmp/next/key.pem',
          caFile: '/tmp/next/ca.pem',
        }),
      /Duplicate qualification TLS environment key/,
    );
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test('refuses a missing or group-readable qualification environment file', () => {
  const directory = mkdtempSync(join(tmpdir(), 'bunny-qualification-env-'));
  const path = join(directory, 'api.env');
  try {
    assert.throws(
      () => readQualificationEnvironment(path, {}),
      /Selected API environment file is unavailable/,
    );
    writeFileSync(path, 'DATABASE_URL=fixture\n', { mode: 0o600 });
    assert.equal(readQualificationEnvironment(path, {}).DATABASE_URL, 'fixture');
    chmodSync(path, 0o640);
    assert.throws(
      () => readQualificationEnvironment(path, {}),
      /API environment file permissions are unsafe/,
    );
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test('refuses a profile marker embedded in the selected environment file', () => {
  const directory = mkdtempSync(join(tmpdir(), 'bunny-profile-marker-'));
  const path = join(directory, 'api.env');
  try {
    writeFileSync(path, "BUNNY_API_PROFILE='qualification'\n", { mode: 0o600 });
    assert.throws(
      () => readQualificationEnvironment(path, {}),
      /profile marker must not be stored/,
    );
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
