import process from 'node:process';
import { createHttpApplication } from './application.js';
import { readHttpConfig } from './config.js';
import { readQualificationTlsOptions } from './shared/http/qualification-tls.js';
import { diagnostics } from './shared/observability/diagnostics.js';
import { startMetrics } from './shared/observability/http-diagnostics.js';
import { attachLocalTelemetry } from './shared/observability/local-telemetry.js';

export async function startHttpServer(): Promise<void> {
  let phase: 'configuration' | 'tls' | 'initialization' | 'listen' = 'configuration';
  let app;
  let publishLocalMetrics: (() => void) | undefined;
  try {
    diagnostics.configure(process.env.API_LOG_LEVEL);
    const config = readHttpConfig(process.env);
    if (config.mode === 'development' && !config.tls && process.env.BUNNY_DEV_TELEMETRY_DIR) {
      try {
        publishLocalMetrics = await attachLocalTelemetry(process.env.BUNNY_DEV_TELEMETRY_DIR);
      } catch {
        diagnostics.emit('WARN', { event: 'metrics.unavailable' });
      }
    }
    phase = 'tls';
    const httpsOptions = config.tls ? readQualificationTlsOptions(config.tls) : undefined;
    phase = 'initialization';
    app = await createHttpApplication(config, httpsOptions);
    app.enableShutdownHooks(['SIGINT', 'SIGTERM']);
    phase = 'listen';
    await app.listen(config.port, config.host);
  } catch {
    diagnostics.emit('FATAL', { event: 'api.start_failed', phase });
    await app?.close();
    throw new Error('HTTP server startup failed');
  }
  diagnostics.emit('INFO', { event: 'api.started' });
  publishLocalMetrics?.();
  const metricsPort = process.env.API_METRICS_PORT;
  if (metricsPort !== undefined) {
    try {
      if (!/^[1-9][0-9]{0,4}$/.test(metricsPort) || Number(metricsPort) > 65535)
        throw new Error('Invalid diagnostic listener port');
      await startMetrics(Number(metricsPort));
      diagnostics.emit('INFO', { event: 'metrics.started' });
    } catch {
      diagnostics.emit('WARN', { event: 'metrics.unavailable' });
    }
  }
}
