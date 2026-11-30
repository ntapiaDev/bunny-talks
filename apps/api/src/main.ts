import { X509Certificate } from 'node:crypto';
import { readFileSync } from 'node:fs';
import process from 'node:process';
import { createSecureContext } from 'node:tls';
import { createHttpApplication } from './application.js';
import { readHttpConfig } from './config.js';
import { assertQualificationServerFiles } from './qualification-tls-files.js';

export async function startHttpServer(): Promise<void> {
  const config = readHttpConfig(process.env);
  let app;
  try {
    const httpsOptions = config.tls ? readQualificationTlsOptions(config.tls) : undefined;
    app = await createHttpApplication(config, httpsOptions);
    app.enableShutdownHooks(['SIGINT', 'SIGTERM']);
    await app.listen(config.port, config.host);
  } catch {
    await app?.close();
    throw new Error('HTTP server startup failed');
  }
}

export function readQualificationTlsOptions(tls: { certFile: string; keyFile: string }) {
  const durable = assertQualificationServerFiles(tls.keyFile, tls.certFile);
  const key = readFileSync(tls.keyFile);
  const cert = readFileSync(tls.certFile);
  const context = createSecureContext({ key, cert, minVersion: 'TLSv1.2' });
  void context;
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
