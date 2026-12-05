import { writeSync } from 'node:fs';
import process from 'node:process';

import { loadLocalEnv } from './local-env.mjs';

function fatal(detail) {
  try {
    writeSync(
      2,
      JSON.stringify({
        time: new Date().toISOString(),
        service: 'api',
        level: 'FATAL',
        ...detail,
      }) + '\n',
    );
  } catch {
    // The failure still terminates the process when the output is unavailable.
  }
}

process.once('uncaughtException', (_error, origin) => {
  fatal({
    event: 'runtime.failure',
    reason: origin === 'unhandledRejection' ? 'unhandled_rejection' : 'uncaught_exception',
  });
  process.exit(1);
});

try {
  loadLocalEnv();
  const server = await import('../dist/src/main.js');
  try {
    await server.startHttpServer();
  } catch {
    // Startup emits its own closed diagnostic before releasing the application.
    process.exitCode = 1;
  }
} catch {
  fatal({ event: 'api.start_failed', phase: 'configuration' });
  process.exitCode = 1;
}
