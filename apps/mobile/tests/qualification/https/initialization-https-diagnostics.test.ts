import { describe, expect, it, vi } from 'vitest';
import { createInitializationHttpsDiagnostic } from '../../../qualification/crypto/diagnostics/initialization-https-diagnostics';
import { prefix, probes } from '../../../qualification/https/standard-json-scenarios';
import type { HttpTransport } from '../../../src/shared/http/application-http';

const success = {
  ok: true as const,
  status: 200,
  contentType: 'application/json; charset=utf-8',
  body: new TextEncoder().encode('{"status":"ok"}'),
};
const failure = { ok: false as const, kind: 'network' as const };
const transport = vi.fn<HttpTransport>();

describe('initialization OkHttp diagnostics', () => {
  it('uses only the configured HTTPS API and isolated negative fixtures without credentials', async () => {
    transport.mockResolvedValueOnce(success);
    for (let index = 0; index < 3; index++) transport.mockResolvedValueOnce(failure);
    transport.mockResolvedValueOnce({ ok: false, kind: 'redirect' });
    const report = vi.fn();
    await createInitializationHttpsDiagnostic({
      qualificationEnabled: true,
      development: false,
      platform: 'android',
      origin: 'https://10.0.2.2:30443',
      transport,
    })(report, new AbortController().signal);

    expect(transport.mock.calls.map(([request]) => request.url)).toEqual([
      'https://10.0.2.2:30443/health/live',
      'https://10.0.2.2:29446/destination',
      'https://10.0.2.2:29447/destination',
      'http://10.0.2.2:29445/destination',
      `https://10.0.2.2:29443${prefix}/redirect/307/host`,
    ]);
    expect(probes.some(({ path }) => path === '/redirect/307/host')).toBe(true);
    for (const [request] of transport.mock.calls) {
      expect(request.method).toBe('GET');
      expect(request.headers).toEqual({ accept: 'application/json' });
      expect(request.redirect).toBe('error');
      expect(request.credentials).toBe('omit');
      expect(request.retry).toBe('never');
      expect(request.url).not.toContain('@');
    }
    expect(report).toHaveBeenCalledWith({ label: 'HTTPS réel : /health/live', status: 'pass' });
    expect(report).toHaveBeenCalledWith({
      label: 'Mode JavaScript : __DEV__ = false',
      status: 'info',
    });
    expect(report).toHaveBeenCalledWith({ label: 'Refus d’une autorité inconnue', status: 'info' });
    expect(report).toHaveBeenCalledWith({ label: 'Refus d’un nom incorrect', status: 'info' });
    expect(report).toHaveBeenCalledWith({ label: 'Refus du HTTP en clair', status: 'info' });
    expect(report).toHaveBeenCalledWith({
      label: 'Rejet client d’une redirection HTTPS',
      status: 'info',
    });
    expect(report).toHaveBeenCalledWith({
      label: 'Les essais négatifs restent à confirmer dans l’oracle fixture',
      status: 'info',
    });
  });

  it.each([
    [false, false, 'android', 'https://10.0.2.2:30443'],
    [false, true, 'android', 'https://10.0.2.2:30443'],
    [true, true, 'ios', 'https://10.0.2.2:30443'],
    [true, true, 'android', 'http://10.0.2.2:30443'],
    [true, true, 'android', 'https://10.0.2.2:3000'],
  ])(
    'does not send requests for an invalid profile/runtime %s %s %s %s',
    async (qualificationEnabled, development, platform, origin) => {
      transport.mockClear();
      const report = vi.fn();
      await createInitializationHttpsDiagnostic({
        qualificationEnabled,
        development,
        platform,
        origin,
        transport,
      })(report, new AbortController().signal);
      expect(transport).not.toHaveBeenCalled();
      expect(report).toHaveBeenCalledWith({
        label: 'Transport HTTPS initialization indisponible',
        status: 'fail',
      });
    },
  );

  it('stops dispatch after interruption while a request is pending', async () => {
    const controller = new AbortController();
    const report = vi.fn();
    let finish!: (value: typeof success) => void;
    const request = vi.fn<HttpTransport>(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    const run = createInitializationHttpsDiagnostic({
      qualificationEnabled: true,
      development: true,
      platform: 'android',
      origin: 'https://10.0.2.2:30443',
      transport: request,
    })(report, controller.signal);
    expect(request.mock.calls[0]?.[0].signal).toBe(controller.signal);
    controller.abort();
    finish(success);
    await run;
    expect(request).toHaveBeenCalledOnce();
    expect(report).toHaveBeenCalledExactlyOnceWith({
      label: 'Mode JavaScript : __DEV__ = true',
      status: 'info',
    });
  });

  it('fails negative scenarios when the transport returns a successful response', async () => {
    transport.mockReset();
    for (let index = 0; index < 5; index++) transport.mockResolvedValueOnce(success);
    const report = vi.fn();
    await createInitializationHttpsDiagnostic({
      qualificationEnabled: true,
      development: true,
      platform: 'android',
      origin: 'https://10.0.2.2:30443',
      transport,
    })(report, new AbortController().signal);

    expect(report).toHaveBeenCalledWith({ label: 'HTTPS réel : /health/live', status: 'pass' });
    for (const label of [
      'Refus d’une autorité inconnue',
      'Refus d’un nom incorrect',
      'Refus du HTTP en clair',
      'Rejet client d’une redirection HTTPS',
    ]) {
      expect(report).toHaveBeenCalledWith({ label, status: 'fail' });
    }
  });
});
