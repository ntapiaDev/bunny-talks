import { describe, expect, it, vi } from 'vitest';
import { createInitializationHttpsDiagnostic } from '../../../qualification/android/initialization/initialization-https-diagnostics';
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
  it('probes the configured HTTPS API and refuses other origins without credentials', async () => {
    transport.mockResolvedValueOnce(success);
    for (let index = 0; index < 2; index++) transport.mockResolvedValueOnce(failure);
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
      'https://10.0.2.2:30444/health/live',
      'http://10.0.2.2:30445/health/live',
    ]);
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
    expect(report).toHaveBeenCalledWith({
      label: 'Refus d’une autre origine HTTPS',
      status: 'info',
    });
    expect(report).toHaveBeenCalledWith({ label: 'Refus du HTTP en clair', status: 'info' });
    expect(report).toHaveBeenCalledWith({
      label: 'L’absence d’émission reste à confirmer côté destination',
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
    for (let index = 0; index < 3; index++) transport.mockResolvedValueOnce(success);
    const report = vi.fn();
    await createInitializationHttpsDiagnostic({
      qualificationEnabled: true,
      development: true,
      platform: 'android',
      origin: 'https://10.0.2.2:30443',
      transport,
    })(report, new AbortController().signal);

    expect(report).toHaveBeenCalledWith({ label: 'HTTPS réel : /health/live', status: 'pass' });
    for (const label of ['Refus d’une autre origine HTTPS', 'Refus du HTTP en clair']) {
      expect(report).toHaveBeenCalledWith({ label, status: 'fail' });
    }
  });
});
