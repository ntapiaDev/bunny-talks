import type { HttpTransport } from '../../../src/shared/http/application-http';
import type { DiagnosticEntry } from '../crypto/diagnostic-entry';

const responseLimit = 1024;
const timeoutMs = 5000;

type Transport = HttpTransport;

function exactHealthResponse(result: Awaited<ReturnType<Transport>>): boolean {
  if (!result.ok || result.status !== 200) return false;
  if (result.contentType?.split(';', 1)[0]?.trim().toLowerCase() !== 'application/json')
    return false;
  try {
    const body: unknown = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(result.body));
    return (
      typeof body === 'object' &&
      body !== null &&
      !Array.isArray(body) &&
      Object.keys(body).length === 1 &&
      'status' in body &&
      body.status === 'ok'
    );
  } catch {
    return false;
  }
}

function request(transport: Transport, url: string, signal: AbortSignal) {
  return transport({
    url,
    method: 'GET',
    headers: { accept: 'application/json' },
    maxResponseBytes: responseLimit,
    timeoutMs,
    signal,
    redirect: 'error',
    credentials: 'omit',
    retry: 'never',
  });
}

export function createInitializationHttpsDiagnostic(options: {
  qualificationEnabled: boolean;
  development: boolean;
  platform: string;
  origin: string | undefined;
  transport: Transport;
}) {
  return async (report: (entry: DiagnosticEntry) => void, signal: AbortSignal): Promise<void> => {
    if (signal.aborted) return;
    if (
      !options.qualificationEnabled ||
      options.platform !== 'android' ||
      options.origin !== 'https://10.0.2.2:30443'
    ) {
      report({ label: 'Transport HTTPS initialization indisponible', status: 'fail' });
      return;
    }
    report({
      label: `Mode JavaScript : __DEV__ = ${String(options.development)}`,
      status: 'info',
    });

    const scenarios = [
      {
        name: 'HTTPS réel : /health/live',
        url: `${options.origin}/health/live`,
        expected: (value: Awaited<ReturnType<Transport>>) => exactHealthResponse(value),
        fixtureOracle: false,
      },
      {
        name: 'Refus d’une autre origine HTTPS',
        url: 'https://10.0.2.2:30444/health/live',
        expected: (value: Awaited<ReturnType<Transport>>) => !value.ok && value.kind === 'network',
        fixtureOracle: true,
      },
      {
        name: 'Refus du HTTP en clair',
        url: 'http://10.0.2.2:30445/health/live',
        expected: (value: Awaited<ReturnType<Transport>>) => !value.ok && value.kind === 'network',
        fixtureOracle: true,
      },
    ] as const;

    for (const scenario of scenarios) {
      if (signal.aborted) return;
      try {
        const passed = scenario.expected(await request(options.transport, scenario.url, signal));
        if (signal.aborted) return;
        report({
          label: scenario.name,
          status: passed ? (scenario.fixtureOracle ? 'info' : 'pass') : 'fail',
        });
      } catch {
        if (signal.aborted) return;
        report({ label: scenario.name, status: 'fail' });
      }
    }
    if (signal.aborted) return;
    report({
      label: 'L’absence d’émission reste à confirmer côté destination',
      status: 'info',
    });
  };
}
