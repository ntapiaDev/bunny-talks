import { lstatSync, realpathSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { basename, dirname, isAbsolute, join, relative, sep } from 'node:path';
import process from 'node:process';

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
