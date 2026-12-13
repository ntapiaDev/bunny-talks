import { randomUUID } from 'node:crypto';
import {
  closeSync,
  constants,
  fstatSync,
  lstatSync,
  openSync,
  readFileSync,
  renameSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { homedir } from 'node:os';
import { resolve } from 'node:path';
import process from 'node:process';
import { parseEnv } from 'node:util';
import { URL } from 'node:url';

export const qualificationEnvFile = resolve(homedir(), '.config/bunny-talks/qualification/api.env');
const protectedKeys = new Set([
  'DATABASE_URL',
  'TEST_DATABASE_URL',
  'POSTGRES_USER',
  'POSTGRES_DB',
  'POSTGRES_PASSWORD',
  'BUNNY_DEV_PASSWORD',
  'BUNNY_TEST_PASSWORD',
  'REGISTRATION_HMAC_KEY',
  'LOGIN_HMAC_KEY',
  'VAULT_BOOTSTRAP_QUOTA_KEY',
  'VAULT_RECEIPT_ACTIVE_KEY_ID',
  'VAULT_RECEIPT_KEYS',
  'REGISTRATION_SMTP_HOST',
  'REGISTRATION_SMTP_PORT',
  'REGISTRATION_SMTP_SECURE',
  'REGISTRATION_SMTP_USER',
  'REGISTRATION_SMTP_PASSWORD',
  'REGISTRATION_SMTP_FROM',
  'API_HOST',
  'API_PORT',
  'API_TLS_CERT_FILE',
  'API_TLS_KEY_FILE',
  'API_TLS_MODE',
  'NODE_EXTRA_CA_CERTS',
  'BUNNY_API_PROFILE',
  'NODE_ENV',
]);
const httpFixtureOverrides = new Set([
  'API_HOST',
  'API_PORT',
  'LOGIN_ENABLED',
  'LOGIN_HMAC_KEY',
  'VAULT_BOOTSTRAP_ENABLED',
  'VAULT_BOOTSTRAP_QUOTA_KEY',
  'VAULT_RECEIPT_ACTIVE_KEY_ID',
  'VAULT_RECEIPT_KEYS',
]);

export function validateSelectedEnvironment(fileEnvironment, shell = process.env) {
  if ([fileEnvironment, shell].some((env) => env.NODE_TLS_REJECT_UNAUTHORIZED !== undefined))
    throw new Error('Qualification requires normal certificate verification.');

  const vitestContext =
    typeof shell.VITEST_POOL_ID === 'string' &&
    /^\d+$/.test(shell.VITEST_POOL_ID) &&
    typeof shell.VITEST_WORKER_ID === 'string' &&
    /^\d+$/.test(shell.VITEST_WORKER_ID);
  const testMode = shell.NODE_ENV === 'test' && vitestContext;
  const isolatedTestDatabase =
    testMode &&
    (() => {
      try {
        const database = new URL(shell.DATABASE_URL);
        const disposableSchema =
          ['postgres:', 'postgresql:'].includes(database.protocol) &&
          ['localhost', '127.0.0.1', '[::1]'].includes(database.hostname) &&
          database.port === '15433' &&
          database.username === 'bunny_test' &&
          Boolean(database.password) &&
          database.pathname === '/bunny_talks_test' &&
          /^test_[a-f0-9]{32}$/.test(database.searchParams.get('schema') ?? '') &&
          database.searchParams.size === 1 &&
          !database.hash;
        if (!disposableSchema) return false;
        database.search = '';
        return database.href === new URL(fileEnvironment.TEST_DATABASE_URL).href;
      } catch {
        return false;
      }
    })();
  const isolatedHttpListener =
    isolatedTestDatabase &&
    shell.API_HOST === '127.0.0.1' &&
    /^(?:0|[1-9][0-9]{3,4})$/.test(shell.API_PORT ?? '') &&
    (shell.API_PORT === '0' || Number(shell.API_PORT) >= 1024) &&
    Number(shell.API_PORT) <= 65535 &&
    shell.API_PORT !== '30443';
  const monitoredName = (name) => /^(?:POSTGRES_|REGISTRATION_|LOGIN_|VAULT_|API_TLS_)/.test(name);
  const monitoredKeys = new Set([
    ...protectedKeys,
    ...Object.keys(shell).filter(
      (name) => monitoredName(name) || name === 'API_HOST' || name === 'API_PORT',
    ),
    ...Object.keys(fileEnvironment).filter(
      (name) => monitoredName(name) || name === 'API_HOST' || name === 'API_PORT',
    ),
  ]);
  for (const key of monitoredKeys) {
    if (
      (key === 'BUNNY_API_PROFILE' && shell[key] === 'qualification') ||
      (key === 'NODE_ENV' && testMode) ||
      (key === 'DATABASE_URL' && isolatedTestDatabase) ||
      (isolatedHttpListener &&
        (httpFixtureOverrides.has(key) ||
          (key === 'REGISTRATION_ENABLED' && shell[key] === 'false')))
    )
      continue;
    if (shell[key] !== undefined && shell[key] !== fileEnvironment[key])
      throw new Error('Conflicting inherited API environment value');
  }
}

export function selectedLocalEnvPath(env = process.env) {
  const selected = env.BUNNY_API_ENV_FILE;
  if (selected === undefined) {
    if (env.BUNNY_API_PROFILE !== undefined)
      throw new Error('Qualification profile requires an explicitly selected environment file');
    return new URL('../.env', import.meta.url);
  }
  if (resolve(selected) !== qualificationEnvFile)
    throw new Error('Invalid selected API environment file');
  return qualificationEnvFile;
}

export function serializeQualificationEnvironment(values) {
  return `${Object.entries(values)
    .map(([key, value]) => {
      if (!/^[A-Z][A-Z0-9_]*$/.test(key) || typeof value !== 'string' || /['\r\n]/.test(value))
        throw new Error('Invalid qualification environment value');
      return `${key}='${value}'`;
    })
    .join('\n')}\n`;
}

export function replaceQualificationTlsFiles(path, { certFile, keyFile, caFile }) {
  const content = readPrivateEnvFile(path);
  if (content === undefined) throw new Error('Selected API environment file is unavailable');
  const replacements = {
    API_TLS_CERT_FILE: certFile,
    API_TLS_KEY_FILE: keyFile,
    NODE_EXTRA_CA_CERTS: caFile,
  };
  const keys = Object.keys(replacements);
  const counts = Object.fromEntries(keys.map((key) => [key, 0]));
  const lines = content.split(/(?<=\n)/).filter((line) => {
    const match = /^\s*(?:export[ \t]+)?([A-Z][A-Z0-9_]*)[ \t]*=/.exec(line);
    if (!match || !keys.includes(match[1])) return true;
    counts[match[1]]++;
    return false;
  });
  if (Object.values(counts).some((count) => count > 1))
    throw new Error('Duplicate qualification TLS environment key');
  const unchanged = lines.join('');
  const updated =
    unchanged +
    (unchanged.endsWith('\n') ? '' : '\n') +
    serializeQualificationEnvironment(replacements);
  const original = parseEnv(content);
  const parsed = parseEnv(updated);
  for (const name of new Set([...Object.keys(original), ...Object.keys(parsed)])) {
    const expected = keys.includes(name) ? replacements[name] : original[name];
    if (parsed[name] !== expected) throw new Error('Unsafe multiline TLS environment assignment');
  }
  if (keys.some((name) => parsed[name] !== replacements[name]))
    throw new Error('Missing replacement TLS environment assignment');
  const temporary = `${path}.${randomUUID()}.tmp`;
  try {
    writeFileSync(temporary, updated, {
      flag: 'wx',
      mode: 0o600,
    });
    renameSync(temporary, path);
  } catch (error) {
    try {
      unlinkSync(temporary);
    } catch {
      // Preserve the original write or rename error.
    }
    throw error;
  }
}

export function readPrivateEnvFile(path) {
  let descriptor;
  try {
    descriptor = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  } catch (error) {
    if (error.code === 'ENOENT') return undefined;
    if (error.code === 'ELOOP')
      throw new Error('API environment file permissions are unsafe', { cause: error });
    throw new Error('API environment file is unavailable', { cause: error });
  }
  try {
    const file = fstatSync(descriptor);
    if (!file.isFile() || (file.mode & 0o077) !== 0 || file.uid !== process.getuid())
      throw new Error('API environment file permissions are unsafe');
    return readFileSync(descriptor, 'utf8');
  } finally {
    closeSync(descriptor);
  }
}

export function readQualificationEnvironment(path, shell = process.env) {
  let directory;
  try {
    directory = lstatSync(resolve(path, '..'));
  } catch (error) {
    throw new Error('Selected API environment file is unavailable', { cause: error });
  }
  if (
    !directory.isDirectory() ||
    (directory.mode & 0o077) !== 0 ||
    directory.uid !== process.getuid()
  )
    throw new Error('Selected API environment file permissions are unsafe');
  const content = readPrivateEnvFile(path);
  if (content === undefined) throw new Error('Selected API environment file is unavailable');
  const fileEnvironment = parseEnv(content);
  if (fileEnvironment.BUNNY_API_PROFILE !== undefined)
    throw new Error('Qualification profile marker must not be stored in the environment file');
  validateSelectedEnvironment(fileEnvironment, shell);
  return fileEnvironment;
}

export function loadLocalEnv(path) {
  const selectedPath = selectedLocalEnvPath();
  path ??= selectedPath;
  if (typeof selectedPath === 'string') {
    if (resolve(path) !== selectedPath) throw new Error('Invalid selected API environment file');
    const fileEnvironment = readQualificationEnvironment(path);
    const database = URL.parse(fileEnvironment.DATABASE_URL);
    if (
      !database ||
      !['postgres:', 'postgresql:'].includes(database.protocol) ||
      !['localhost', '127.0.0.1', '[::1]'].includes(database.hostname) ||
      database.port !== '15433' ||
      database.username !== 'bunny_dev' ||
      !database.password ||
      database.pathname !== '/bunny_talks' ||
      /[?#]/.test(fileEnvironment.DATABASE_URL)
    )
      throw new Error('Invalid qualification database destination');
    for (const [key, value] of Object.entries(fileEnvironment)) {
      if (process.env[key] === undefined) process.env[key] = value;
    }
    process.env.BUNNY_API_PROFILE = 'qualification';
    return;
  }
  // Keep the historical shell-over-dotenv precedence for the permanent profile.
  const content = readPrivateEnvFile(path);
  if (content === undefined) return;
  const fileEnvironment = parseEnv(content);
  for (const [key, value] of Object.entries(fileEnvironment)) {
    if (process.env[key] === undefined) process.env[key] = value;
  }
}
