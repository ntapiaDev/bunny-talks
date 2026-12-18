import { isIP } from 'node:net';
import type { LoginConfig } from './auth/login/login-config.js';
import { readLoginConfig } from './auth/login/login-config.js';
import type { RegistrationConfig } from './auth/registration/registration-config.js';
import { readRegistrationConfig } from './auth/registration/registration-config.js';
import type { RequestProvenance } from './shared/http/request-source.js';
import { canonicalIp } from './shared/http/request-source.js';
import type { BootstrapConfig } from './vault/bootstrap/bootstrap-config.js';
import { readBootstrapConfig } from './vault/bootstrap/bootstrap-config.js';

export interface HttpConfig {
  readonly databaseUrl: string;
  readonly host: string;
  readonly port: number;
  readonly mode: 'development' | 'test' | 'production';
  readonly provenance?: RequestProvenance;
  readonly tls?: { readonly certFile: string; readonly keyFile: string };
  readonly registration?: RegistrationConfig;
  readonly login?: LoginConfig;
  readonly bootstrap?: BootstrapConfig;
}

/** Never include environment values in configuration errors. */
export function readHttpConfig(env: Readonly<Record<string, string | undefined>>): HttpConfig {
  const fail = (): never => {
    throw new Error('Invalid HTTP server configuration');
  };
  const mode = env.NODE_ENV ?? 'development';
  if (!['development', 'test', 'production'].includes(mode)) fail();
  const host = env.API_HOST ?? '127.0.0.1';
  if (isIP(host) === 0) fail();
  const provenanceMode = env.API_REQUEST_PROVENANCE ?? 'direct';
  const configuredPeers = env.API_TRUSTED_PROXY_PEERS;
  let provenance: RequestProvenance = { mode: 'direct' };
  if (provenanceMode === 'proxy') {
    const peers = (configuredPeers ?? '').split(',').map(canonicalIp);
    if (
      peers.length > 16 ||
      peers.some((peer) => peer === undefined || peer === '0.0.0.0' || peer === '::') ||
      new Set(peers).size !== peers.length ||
      env.BUNNY_API_PROFILE === 'qualification'
    )
      fail();
    provenance = { mode: 'proxy', peers: peers as string[] };
  } else if (provenanceMode !== 'direct' || configuredPeers !== undefined) fail();
  const portText = env.API_PORT ?? '3000';
  if (!/^(?:0|[1-9][0-9]{0,4})$/.test(portText)) fail();
  const port = Number(portText);
  if (port > 65535 || (port === 0 && mode !== 'test')) fail();
  const databaseUrl = env.DATABASE_URL;
  const qualificationTestRun = (() => {
    if (
      env.BUNNY_API_PROFILE !== 'qualification' ||
      mode !== 'test' ||
      !/^\d+$/.test(env.VITEST_POOL_ID ?? '') ||
      !/^\d+$/.test(env.VITEST_WORKER_ID ?? '') ||
      host !== '127.0.0.1' ||
      env.API_PORT === undefined ||
      (port !== 0 && port < 1024) ||
      port === 30443 ||
      !databaseUrl
    )
      return false;
    try {
      const url = new URL(databaseUrl);
      return (
        ['postgres:', 'postgresql:'].includes(url.protocol) &&
        url.hostname === '127.0.0.1' &&
        url.port === '15433' &&
        url.username === 'bunny_test' &&
        url.pathname === '/bunny_talks_test' &&
        /^test_[a-f0-9]{32}$/.test(url.searchParams.get('schema') ?? '') &&
        url.searchParams.size === 1 &&
        !url.hash
      );
    } catch {
      return false;
    }
  })();
  const tlsCertFile = env.API_TLS_CERT_FILE;
  const tlsKeyFile = env.API_TLS_KEY_FILE;
  const tlsMode = env.API_TLS_MODE;
  if (
    !qualificationTestRun &&
    ((tlsCertFile === undefined) !== (tlsKeyFile === undefined) ||
      (tlsMode !== undefined && tlsMode !== 'https') ||
      (tlsCertFile !== undefined || tlsKeyFile !== undefined) !== (tlsMode === 'https'))
  )
    fail();
  if (
    env.BUNNY_API_PROFILE === 'qualification' &&
    !qualificationTestRun &&
    (host !== '127.0.0.1' ||
      port !== 30443 ||
      !tlsCertFile ||
      !tlsKeyFile ||
      env.REGISTRATION_ENABLED !== 'true' ||
      env.LOGIN_ENABLED !== 'true' ||
      env.VAULT_BOOTSTRAP_ENABLED !== 'true' ||
      env.REGISTRATION_SMTP_HOST !== '127.0.0.1' ||
      env.REGISTRATION_SMTP_PORT !== '2465' ||
      env.REGISTRATION_SMTP_SECURE !== 'true' ||
      !env.REGISTRATION_SMTP_USER ||
      !env.REGISTRATION_SMTP_PASSWORD ||
      !env.REGISTRATION_SMTP_FROM ||
      !env.NODE_EXTRA_CA_CERTS)
  )
    fail();
  if (!databaseUrl) fail();
  try {
    const url = new URL(databaseUrl!);
    if (
      !['postgres:', 'postgresql:'].includes(url.protocol) ||
      !url.hostname ||
      !url.username ||
      !url.password ||
      url.pathname.length < 2 ||
      url.hash
    )
      fail();
    const allowedParameters = new Set(['schema', 'sslmode', 'sslrootcert', 'sslcert', 'sslkey']);
    for (const key of url.searchParams.keys()) {
      if (!allowedParameters.has(key) || url.searchParams.getAll(key).length !== 1) fail();
    }
    const schema = url.searchParams.get('schema');
    if (schema !== null && !/^[a-zA-Z_][a-zA-Z0-9_]{0,62}$/.test(schema)) fail();
    const sslmode = url.searchParams.get('sslmode');
    if (sslmode !== null && !['disable', 'verify-full'].includes(sslmode)) fail();
    // Remote connections must explicitly authenticate the database server's certificate.
    if (
      !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) &&
      url.searchParams.get('sslmode') !== 'verify-full'
    )
      fail();
    if (mode === 'production' && url.searchParams.get('sslmode') !== 'verify-full') fail();
    if (
      env.BUNNY_API_PROFILE === 'qualification' &&
      !qualificationTestRun &&
      (url.hostname !== '127.0.0.1' ||
        url.port !== '15433' ||
        url.username !== 'bunny_dev' ||
        url.pathname !== '/bunny_talks' ||
        url.search ||
        url.hash)
    )
      fail();
  } catch {
    fail();
  }
  const registration = readRegistrationConfig(env);
  // The only bundled registration terms are synthetic and use the guarded qualification profile.
  if (registration && (env.BUNNY_API_PROFILE !== 'qualification' || mode === 'production')) fail();
  if (
    qualificationTestRun &&
    registration &&
    (registration.smtp.host !== '127.0.0.1' ||
      !registration.smtp.secure ||
      env.REGISTRATION_SMTP_PORT === undefined ||
      registration.smtp.port < 1024 ||
      registration.smtp.port === 2465 ||
      !env.NODE_EXTRA_CA_CERTS)
  )
    fail();
  const login = readLoginConfig(env);
  const bootstrap = readBootstrapConfig(env);
  return {
    databaseUrl: databaseUrl!,
    host,
    port,
    mode: mode as HttpConfig['mode'],
    ...(provenance.mode === 'proxy' ? { provenance } : {}),
    ...(!qualificationTestRun && tlsCertFile && tlsKeyFile
      ? { tls: { certFile: tlsCertFile, keyFile: tlsKeyFile } }
      : {}),
    ...(registration ? { registration } : {}),
    ...(login ? { login } : {}),
    ...(bootstrap ? { bootstrap } : {}),
  };
}
