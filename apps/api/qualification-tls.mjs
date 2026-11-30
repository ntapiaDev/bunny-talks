import { Buffer } from 'node:buffer';
import { execFileSync } from 'node:child_process';
import { createPrivateKey, randomUUID, X509Certificate } from 'node:crypto';
import {
  copyFileSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join } from 'node:path';
import process from 'node:process';
import { pathToFileURL } from 'node:url';
import { readQualificationEnvironment, replaceQualificationTlsFiles } from './local-env.mjs';
import {
  assertPrivateDirectory,
  assertPrivateKey,
  assertQualificationServerFiles,
  durableTlsDirectory,
} from './src/qualification-tls-files.ts';

const tlsDirectory = durableTlsDirectory;
export const qualificationEnvFile = join(dirname(tlsDirectory), 'api.env');
const caFile = join(tlsDirectory, 'ca.pem');
const san = 'IP:10.0.2.2,IP:127.0.0.1,DNS:localhost';
const verification = ['verify', '-no-CApath', '-no-CAstore', '-x509_strict'];

function openssl(args) {
  return execFileSync('openssl', args, {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    timeout: 15000,
    env: { PATH: process.env.PATH, LANG: 'C' },
  });
}

function certificate(path) {
  if (!lstatSync(path).isFile()) throw new Error('Unsafe TLS certificate file');
  const pem = readFileSync(path, 'utf8').replaceAll('\r\n', '\n').trim();
  const base64 =
    /^-----BEGIN CERTIFICATE-----\n([A-Za-z0-9+/=\n]+)\n-----END CERTIFICATE-----$/.exec(pem)?.[1];
  if (!base64) throw new Error('Expected exactly one public TLS certificate');
  const cert = new X509Certificate(pem);
  if (!cert.raw.equals(Buffer.from(base64, 'base64')))
    throw new Error('Unexpected data in TLS certificate');
  if (Date.parse(cert.validFrom) > Date.now() || Date.parse(cert.validTo) <= Date.now())
    throw new Error('TLS certificate is outside its validity period');
  return cert;
}

function validateCa(directory) {
  try {
    assertPrivateDirectory(directory);
    const certFile = join(directory, 'ca.pem');
    const keyFile = join(directory, 'ca.key');
    const ca = certificate(certFile);
    assertPrivateKey(keyFile);
    if (
      !ca.ca ||
      !ca.checkPrivateKey(createPrivateKey(readFileSync(keyFile))) ||
      !ca.checkIssued(ca) ||
      !ca.verify(ca.publicKey)
    )
      throw new Error('CA mismatch');
    openssl([...verification, '-check_ss_sig', '-CAfile', certFile, certFile]);
    return ca;
  } catch {
    throw new Error(
      'Durable CA or its key is missing, unsafe, invalid or expired. Restore the pair or explicitly plan a CA rotation.',
    );
  }
}

function validateLeaf(certFile, keyFile, issuerFile, durable) {
  const cert = certificate(certFile);
  const issuer = certificate(issuerFile);
  if (
    !issuer.ca ||
    !cert.checkIssued(issuer) ||
    !cert.verify(issuer.publicKey) ||
    cert.ca ||
    !cert.checkPrivateKey(createPrivateKey(readFileSync(keyFile))) ||
    !cert.checkIP('10.0.2.2') ||
    !cert.checkIP('127.0.0.1') ||
    !cert.checkHost('localhost', { subject: 'never' }) ||
    Date.parse(cert.validTo) - Date.parse(cert.validFrom) > (durable ? 91 : 8) * 86400000 ||
    Date.parse(cert.validTo) > Date.parse(issuer.validTo)
  )
    throw new Error('Invalid server certificate, key, chain, dates or SANs');
  openssl([...verification, '-CAfile', issuerFile, '-purpose', 'sslserver', certFile]);
  if (
    durable &&
    (cert.subjectAltName !== 'IP Address:10.0.2.2, IP Address:127.0.0.1, DNS:localhost' ||
      cert.keyUsage?.join() !== '1.3.6.1.5.5.7.3.1' ||
      !openssl(['x509', '-in', certFile, '-noout', '-ext', 'basicConstraints,keyUsage']).includes(
        'X509v3 Key Usage: critical\n    Digital Signature, Key Encipherment',
      ))
  )
    throw new Error('Unexpected durable server certificate extensions');
}

export function checkQualificationTls(env) {
  const { API_TLS_CERT_FILE: cert, API_TLS_KEY_FILE: key, NODE_EXTRA_CA_CERTS: ca } = env;
  if (![cert, key, ca].every((file) => typeof file === 'string' && file.startsWith('/')))
    throw new Error('Missing explicit TLS references in qualification api.env');
  let durable;
  try {
    durable = assertQualificationServerFiles(key, cert);
  } catch {
    throw new Error(
      'Invalid qualification server files. Restore them or use pnpm dev:tls renew with the durable CA.',
    );
  }
  if (durable) {
    if (ca !== caFile) throw new Error('Qualification api.env must reference the durable CA.');
    validateCa(tlsDirectory);
  }
  try {
    validateLeaf(cert, key, ca, durable);
  } catch {
    throw new Error(
      'Invalid qualification server pair, chain, dates, usages or SANs. Check the files or use pnpm dev:tls renew with the durable CA.',
    );
  }
}

function issueCa(directory, name, days) {
  openssl([
    'req',
    '-x509',
    '-newkey',
    'rsa:2048',
    '-nodes',
    '-days',
    String(days),
    '-keyout',
    join(directory, name + '.key'),
    '-out',
    join(directory, name + '.pem'),
    '-subj',
    '/CN=Bunny Talks local ' + name,
    '-addext',
    'basicConstraints=critical,CA:TRUE,pathlen:0',
    '-addext',
    'keyUsage=critical,keyCertSign,cRLSign',
  ]);
}

function issueLeaf(directory, name, issuer, subjectAltName, days) {
  const keyFile = join(directory, name + '.key');
  const certFile = join(directory, name + '.pem');
  const csr = join(directory, name + '.csr');
  const extensions = join(directory, name + '.ext');
  openssl([
    'req',
    '-newkey',
    'rsa:2048',
    '-nodes',
    '-keyout',
    keyFile,
    '-out',
    csr,
    '-subj',
    '/CN=Bunny Talks local server',
  ]);
  writeFileSync(
    extensions,
    `subjectAltName=${subjectAltName}
basicConstraints=critical,CA:FALSE
keyUsage=critical,digitalSignature,keyEncipherment
extendedKeyUsage=serverAuth
subjectKeyIdentifier=hash
authorityKeyIdentifier=keyid,issuer
`,
  );
  openssl([
    'x509',
    '-req',
    '-in',
    csr,
    '-CA',
    issuer + '.pem',
    '-CAkey',
    issuer + '.key',
    '-set_serial',
    '0x' + randomUUID().replaceAll('-', ''),
    '-days',
    String(days),
    '-out',
    certFile,
    '-extfile',
    extensions,
  ]);
  rmSync(csr);
  rmSync(extensions);
}

function installServer(action) {
  const qualification = dirname(tlsDirectory);
  assertPrivateDirectory(qualification);
  if (realpathSync(qualification) !== qualification)
    throw new Error('Unsafe qualification directory path');
  const lock = join(qualification, '.tls-update');
  try {
    mkdirSync(lock);
  } catch {
    throw new Error('TLS update lock already exists or cannot be created.');
  }
  try {
    readQualificationEnvironment(qualificationEnvFile, {});
    if (action === 'init' && lstatSync(tlsDirectory, { throwIfNoEntry: false }))
      throw new Error('TLS already exists. Use renew to keep the existing CA.');
    const staging = mkdtempSync(join(qualification, '.tls-'));
    const generation = 'server-' + randomUUID();
    let leafDirectory;
    try {
      const workingCa = action === 'init' ? staging : tlsDirectory;
      if (action === 'init') issueCa(staging, 'ca', 3650);
      const ca = validateCa(workingCa);
      const leaf = join(staging, generation);
      mkdirSync(leaf);
      const remainingDays = Math.floor((Date.parse(ca.validTo) - Date.now()) / 86400000);
      if (remainingDays < 1)
        throw new Error('The CA expires in less than one day. Explicit rotation is required.');
      issueLeaf(leaf, 'server', join(workingCa, 'ca'), san, Math.min(90, remainingDays));
      validateLeaf(
        join(leaf, 'server.pem'),
        join(leaf, 'server.key'),
        join(workingCa, 'ca.pem'),
        true,
      );
      if (action === 'init') {
        renameSync(staging, tlsDirectory);
      } else {
        leafDirectory = join(tlsDirectory, generation);
        renameSync(leaf, leafDirectory);
      }
      const deployed = join(tlsDirectory, generation);
      const server = certificate(join(deployed, 'server.pem'));
      replaceQualificationTlsFiles(qualificationEnvFile, {
        certFile: join(deployed, 'server.pem'),
        keyFile: join(deployed, 'server.key'),
        caFile,
      });
      process.stdout.write(
        `CA SHA-256: ${ca.fingerprint256}\nServer valid until: ${server.validTo}\n`,
      );
    } catch (error) {
      if (leafDirectory) rmSync(leafDirectory, { recursive: true, force: true });
      throw error;
    } finally {
      rmSync(staging, { recursive: true, force: true });
    }
  } finally {
    rmSync(lock, { recursive: true, force: true });
  }
}

function issueNegativeFixtures(output) {
  if (
    typeof output !== 'string' ||
    !/^\/tmp\/[A-Za-z0-9_.-]+(?:\/[A-Za-z0-9_.-]+)*$/.test(output) ||
    realpathSync(dirname(output)) !== dirname(output) ||
    /(?:^|\/)\.{1,2}(?:\/|$)/.test(output)
  )
    throw new Error('Provide a new fixture directory under /tmp.');
  if (dirname(output) !== '/tmp') assertPrivateDirectory(dirname(output));
  const env = readQualificationEnvironment(qualificationEnvFile, {});
  if (
    env.NODE_EXTRA_CA_CERTS !== caFile ||
    !assertQualificationServerFiles(env.API_TLS_KEY_FILE, env.API_TLS_CERT_FILE)
  )
    throw new Error('The selected qualification server must use the durable CA.');
  checkQualificationTls(env);
  mkdirSync(output);
  try {
    copyFileSync(caFile, join(output, 'ca.pem'));
    copyFileSync(env.API_TLS_CERT_FILE, join(output, 'server.pem'));
    copyFileSync(env.API_TLS_KEY_FILE, join(output, 'server.key'));
    issueCa(output, 'unknown-ca', 7);
    issueLeaf(output, 'unknown', join(output, 'unknown-ca'), san, 7);
    issueLeaf(output, 'wrong', join(tlsDirectory, 'ca'), 'DNS:wrong.invalid', 7);
    rmSync(join(output, 'unknown-ca.key'));
    process.stdout.write('Negative TLS fixtures created in the private temporary directory.\n');
  } catch (error) {
    rmSync(output, { recursive: true, force: true });
    throw error;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.umask(0o077);
  const [action, output, ...extra] = process.argv.slice(2);
  try {
    if (action === 'negative' && extra.length === 0) issueNegativeFixtures(output);
    else if (['init', 'renew'].includes(action) && output === undefined) installServer(action);
    else throw new Error('Usage: pnpm dev:tls {init|renew|negative /tmp/new-fixture-directory}');
  } catch (error) {
    const message =
      error.code || error.stderr
        ? 'TLS operation failed. Check OpenSSL, path ownership and permissions.'
        : error.message;
    process.stderr.write(message + '\n');
    process.exitCode = 1;
  }
}
