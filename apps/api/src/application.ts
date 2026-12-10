import 'reflect-metadata';
import type { Server } from 'node:http';
import type { NestInterceptor } from '@nestjs/common';
import type { NestApplicationOptions } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module.js';
import type { HttpConfig } from './config.js';
import { configureHttpTransport } from './http-transport.js';
import { Database } from './shared/database/database.js';
import { databaseFailure, diagnostics } from './shared/observability/diagnostics.js';

export async function createHttpApplication(
  config: HttpConfig,
  httpsOptions?: NonNullable<NestApplicationOptions['httpsOptions']>,
  interceptor?: NestInterceptor,
): Promise<NestExpressApplication<Server>> {
  const app = await NestFactory.create<NestExpressApplication<Server>>(AppModule.register(config), {
    logger: false,
    abortOnError: false,
    bodyParser: false,
    ...(httpsOptions ? { httpsOptions } : {}),
  });
  try {
    configureHttpTransport(app, config.provenance);
    if (interceptor) app.useGlobalInterceptors(interceptor);
    await app.init();
    // Startup checks connectivity; liveness deliberately makes no database query.
    try {
      await app.get(Database).client.$queryRaw`SELECT 1`;
    } catch (error) {
      diagnostics.emit('ERROR', { event: 'database.error', reason: databaseFailure(error) });
      throw error;
    }
    return app;
  } catch {
    await app.close();
    throw new Error('HTTP server initialization failed');
  }
}
