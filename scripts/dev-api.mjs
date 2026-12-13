import { readFileSync } from 'node:fs';
import process from 'node:process';
import { getCACertificates, setDefaultCACertificates } from 'node:tls';

import { readDatabaseEnvironment, validateConfiguration } from '../apps/api/scripts/db-up.mjs';
import { qualificationEnvFile, selectedLocalEnvPath } from '../apps/api/scripts/local-env.mjs';
import { checkQualificationTls } from '../apps/api/scripts/qualification-tls.mjs';
import { observability } from './dev-observability.mjs';

const [option, ...extra] = process.argv.slice(2);
if (extra.length || (option && !['--qualification', '--observe'].includes(option)))
  throw new Error('Usage: pnpm dev:api [--qualification|--observe]');

const qualification = option === '--qualification';
const profile = qualification ? 'qualification' : 'permanent';
const path = qualification ? qualificationEnvFile : selectedLocalEnvPath({});
const env = readDatabaseEnvironment(path, {}, profile);
validateConfiguration(env, profile);
const configuredPort = env.API_PORT ?? '3000';
const port = Number(configuredPort);
const reservedPorts = [2465, 8025, 8082, 8083, 15432, 15433, 30443];
if (
  (env.API_HOST ?? '127.0.0.1') !== '127.0.0.1' ||
  (env.NODE_ENV ?? 'development') !== 'development' ||
  !/^\d+$/.test(configuredPort) ||
  (qualification ? port !== 30443 : port < 1024 || port > 65535 || reservedPorts.includes(port))
)
  throw new Error('Development API requires its assigned loopback port.');

if (qualification) {
  checkQualificationTls(env);
  process.env.BUNNY_API_ENV_FILE = path;
  for (const key of ['API_TLS_CERT_FILE', 'API_TLS_KEY_FILE', 'NODE_EXTRA_CA_CERTS'])
    process.env[key] = env[key];
  setDefaultCACertificates([
    ...getCACertificates('default'),
    readFileSync(env.NODE_EXTRA_CA_CERTS, 'utf8'),
  ]);
} else {
  if (
    Object.keys(env).some((name) =>
      /^(?:API_TLS_|BUNNY_API_|BUNNY_DEV_TELEMETRY_DIR$|NODE_EXTRA_CA_CERTS$|NODE_TLS_REJECT_UNAUTHORIZED$)/.test(
        name,
      ),
    )
  )
    throw new Error('Standard API configuration includes experimental transport settings.');
  if (option === '--observe') process.env.BUNNY_DEV_TELEMETRY_DIR = observability().feed();
}
