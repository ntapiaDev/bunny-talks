import type { Server } from 'node:http';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { HttpErrorFilter } from './http-error-filter.js';
import { httpPolicy } from './shared/http/http-policy.js';
import type { RequestProvenance } from './shared/http/request-source.js';
import { requestSourcePolicy } from './shared/http/request-source.js';
import { observeHttpRequest } from './shared/observability/http-diagnostics.js';

/** Configure the same global protections for production and HTTP qualification. */
export function configureHttpTransport(
  app: NestExpressApplication<Server>,
  provenance: RequestProvenance = { mode: 'direct' },
): void {
  app.disable('x-powered-by');
  app.disable('etag');
  app.set('trust proxy', false);
  app.set('case sensitive routing', true);
  app.set('strict routing', true);
  app.useGlobalFilters(new HttpErrorFilter());
  app.use(observeHttpRequest);
  app.use(httpPolicy);
  app.use(requestSourcePolicy(provenance));
  const server = app.getHttpServer();
  server.requestTimeout = 10000;
  server.headersTimeout = 5000;
  server.maxConnections = 128;
  // Keep the nominal HTTP/1.1 socket available beyond Android's 30 s idle pool lifetime.
  server.keepAliveTimeout = 60_000;
  // Reject excess headers ourselves instead of silently truncating duplicate credentials.
  server.maxHeadersCount = 0;
}
