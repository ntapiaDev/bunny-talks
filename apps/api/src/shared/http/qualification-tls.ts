import { X509Certificate } from 'node:crypto';
import { lstatSync, readFileSync, realpathSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { basename, dirname, isAbsolute, join, relative, sep } from 'node:path';
import process from 'node:process';
import { createSecureContext } from 'node:tls';

export const durableTlsDirectory = join(homedir(), '.config/bunny-talks/qualification/tls');

export function assertPrivateDirectory(path: string): void {
  const metadata = lstatSync(path);
  if (!metadata.isDirectory() || metadata.uid !== process.getuid?.() || metadata.mode & 0o077)
    throw new Error('Unsafe private TLS directory');
}

export function assertPrivateKey(path: string): void {
  const metadata = lstatSync(path);
  if (!metadata.isFile() || metadata.uid !== process.getuid?.() || metadata.mode & 0o077)
    throw new Error('Unsafe TLS private key');
}

export function assertQualificationServerFiles(keyFile: string, certFile: string): boolean {
  assertPrivateKey(keyFile);
  const canonicalKey = realpathSync(keyFile);
  const generation = dirname(canonicalKey);
  if (
    dirname(generation) === durableTlsDirectory &&
    /^server-[a-f0-9-]{36}$/.test(basename(generation)) &&
    canonicalKey === join(generation, 'server.key') &&
    keyFile === canonicalKey &&
    certFile === join(generation, 'server.pem')
  ) {
    assertPrivateDirectory(dirname(durableTlsDirectory));
    assertPrivateDirectory(durableTlsDirectory);
    assertPrivateDirectory(generation);
    if (!lstatSync(certFile).isFile()) throw new Error('Unsafe durable TLS certificate');
    return true;
  }
  const temporaryKey = relative(realpathSync(tmpdir()), canonicalKey);
  if (
    !temporaryKey ||
    isAbsolute(temporaryKey) ||
    temporaryKey === '..' ||
    temporaryKey.startsWith('..' + sep)
  )
    throw new Error('Invalid qualification TLS key location');
  return false;
}

export function readQualificationTlsOptions(tls: { certFile: string; keyFile: string }) {
  const durable = assertQualificationServerFiles(tls.keyFile, tls.certFile);
  const key = readFileSync(tls.keyFile);
  const cert = readFileSync(tls.certFile);
  createSecureContext({ key, cert, minVersion: 'TLSv1.2' });
  const certificate = new X509Certificate(cert);
  const validFrom = Date.parse(certificate.validFrom);
  const validTo = Date.parse(certificate.validTo);
  if (
    !certificate.checkIP('10.0.2.2') ||
    !certificate.checkIP('127.0.0.1') ||
    !Number.isFinite(validFrom) ||
    !Number.isFinite(validTo) ||
    validFrom > Date.now() ||
    validTo <= Date.now() ||
    (durable && !certificate.checkHost('localhost', { subject: 'never' })) ||
    validTo - validFrom > (durable ? 91 : 8) * 24 * 60 * 60 * 1000
  )
    throw new Error('Invalid qualification TLS certificate');
  return { key, cert, minVersion: 'TLSv1.2' as const };
}
