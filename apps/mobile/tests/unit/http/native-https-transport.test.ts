import { describe, expect, it, vi } from 'vitest';
import type { HttpTransport } from '../../../src/shared/http/application-http';
import { createApplicationHttpClient } from '../../../src/shared/http/application-http';
import {
  createNativeHttpsTransport,
  createNativePasswordRangeTransport,
} from '../../../src/shared/http/native-https-transport';

const fixturePost = '{"message":"fixture 🐰"}';
const fixtureText = '{"message":"Bonjour 🐰 — 日本語 — العربية"}';

const request = {
  url: 'https://fixture.invalid/v1/json',
  method: 'POST',
  headers: { 'Content-Type': 'application/json', Authorization: 'Bearer fixture-only' },
  body: '{"fixture":true}',
  maxResponseBytes: 50,
  timeoutMs: 5000,
  redirect: 'error',
  credentials: 'omit',
  retry: 'never',
} satisfies Omit<Parameters<HttpTransport>[0], 'signal'>;

function setup() {
  let complete!: (value: unknown) => void;
  const pending = new Promise<unknown>((resolve) => {
    complete = resolve;
  });
  const native = {
    reserve: vi.fn<(timeoutMs: number) => string | null>(() => 'fixture-id'),
    execute: vi.fn(() => pending),
    cancel: vi.fn(),
  };
  const loadNative = vi.fn(() => native);
  const controller = new AbortController();
  const transport = createNativeHttpsTransport(loadNative);
  return {
    controller,
    native,
    loadNative,
    complete,
    transport,
    send: () => transport({ ...request, signal: controller.signal }),
  };
}

describe('native HTTPS transport adapter', () => {
  it('uses the dedicated reservation and exposes only the prefix to the password-range bridge', async () => {
    vi.useFakeTimers({ toFake: ['performance', 'setTimeout', 'clearTimeout'] });
    try {
      const { native, controller } = setup();
      const reservePasswordRange = vi.fn(() => 'range-id');
      const executePasswordRange = vi.fn(() => new Promise<never>(() => {}));
      const lookup = createNativePasswordRangeTransport(() => ({
        ...native,
        reservePasswordRange,
        executePasswordRange,
      }));
      const pending = lookup('ABCDE', controller.signal);
      expect(reservePasswordRange).toHaveBeenCalledExactlyOnceWith();
      expect(executePasswordRange).toHaveBeenCalledExactlyOnceWith('range-id', 'ABCDE');
      expect(native.reserve).not.toHaveBeenCalled();
      expect(native.execute).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(2000);
      await expect(pending).resolves.toEqual({ ok: false, kind: 'timeout' });
      expect(native.cancel).toHaveBeenCalledExactlyOnceWith('range-id');
    } finally {
      vi.useRealTimers();
    }
  });

  it.each([new Uint8Array([42]), new Uint8Array([42]).buffer])(
    'passes request policy and returns the complete byte array without a copy',
    async (bytes) => {
      const { native, complete, send } = setup();
      const result = send();
      expect(native.reserve).toHaveBeenCalledWith(expect.any(Number));
      expect(native.execute).toHaveBeenCalledWith(
        'fixture-id',
        request.url,
        request.method,
        request.headers,
        request.body,
        50,
      );
      complete({ ok: true, status: 200, contentType: 'application/json', bytes });
      const response = await result;
      expect(response).toMatchObject({ ok: true, status: 200, body: new Uint8Array([42]) });
      if (response.ok)
        expect(response.body.buffer).toBe(bytes instanceof Uint8Array ? bytes.buffer : bytes);
    },
  );

  it('does not load or reserve the native module for an already aborted signal', async () => {
    const { controller, loadNative, send } = setup();
    controller.abort();
    await expect(send()).resolves.toEqual({ ok: false, kind: 'network' });
    expect(loadNative).not.toHaveBeenCalled();
  });

  it('cancels a reservation if a signal aborts during synchronous native start', async () => {
    const { controller, native, send } = setup();
    native.reserve.mockImplementationOnce(() => {
      controller.abort();
      return 'fixture-id';
    });
    await expect(send()).resolves.toEqual({ ok: false, kind: 'network' });
    expect(native.cancel).toHaveBeenCalledExactlyOnceWith('fixture-id');
    expect(native.execute).not.toHaveBeenCalled();
  });

  it('cancels native work and discards a response when abort wins delivery', async () => {
    const { controller, native, complete, send } = setup();
    const result = send();
    complete({ ok: true, status: 204, contentType: null, bytes: new ArrayBuffer(0) });
    controller.abort();
    await expect(result).resolves.toEqual({ ok: false, kind: 'network' });
    expect(native.cancel).toHaveBeenCalledExactlyOnceWith('fixture-id');
  });

  it('cancels when the bridge has not delivered by the deadline', async () => {
    vi.useFakeTimers({ toFake: ['performance', 'setTimeout', 'clearTimeout'] });
    try {
      const { native, send } = setup();
      const result = send();
      await vi.advanceTimersByTimeAsync(request.timeoutMs);
      await expect(result).resolves.toEqual({ ok: false, kind: 'timeout' });
      expect(native.cancel).toHaveBeenCalledExactlyOnceWith('fixture-id');
    } finally {
      vi.useRealTimers();
    }
  });

  it('refuses busy calls before allocating a native execution', async () => {
    const { native, send } = setup();
    native.reserve.mockReturnValueOnce(null);
    await expect(send()).resolves.toEqual({ ok: false, kind: 'network' });
    expect(native.execute).not.toHaveBeenCalled();
    expect(native.cancel).not.toHaveBeenCalled();
  });

  it.each(['network', 'timeout', 'redirect', 'response', 'size'])(
    'returns only the public category %s',
    async (kind) => {
      const { complete, send } = setup();
      const result = send();
      complete({ ok: false, kind, details: 'native fixture information' });
      await expect(result).resolves.toEqual({ ok: false, kind });
    },
  );

  it.each([
    null,
    { ok: true, status: 200, contentType: null, bytes: [42] },
    { ok: true, status: 200, contentType: null, bytes: new DataView(new ArrayBuffer(1)) },
    { ok: true, status: 200, contentType: 42, bytes: new Uint8Array([42]) },
    { ok: true, status: 200, contentType: null },
    { ok: false, kind: 'response', bytes: new Uint8Array([42]) },
  ])('returns only the public response failure for a malformed result', async (nativeResult) => {
    const { complete, send } = setup();
    const result = send();
    complete(nativeResult);
    await expect(result).resolves.toEqual({ ok: false, kind: 'response' });
  });
});

describe('standard fixture through the application client', () => {
  it('sends the nominal POST with its exact multibyte JSON and explicit authorization', async () => {
    const { native, complete, transport } = setup();
    const client = createApplicationHttpClient({
      origin: 'https://fixture.invalid',
      timeoutMs: 6000,
      maxResponseBytes: 1024,
      transport,
    });
    const path = '/v1/request-body';
    const result = client.request({
      method: 'POST',
      path,
      expectedStatuses: [200],
      bearerToken: 'fixture-only',
      body: JSON.parse(fixturePost) as unknown,
    });
    complete({
      ok: true,
      status: 200,
      contentType: 'application/json',
      bytes: Uint8Array.from(Buffer.from(fixtureText)),
    });
    await expect(result).resolves.toEqual(JSON.parse(fixtureText));
    expect(native.execute).toHaveBeenCalledExactlyOnceWith(
      'fixture-id',
      'https://fixture.invalid' + path,
      'POST',
      {
        Accept: 'application/json',
        'Content-Type': 'application/json',
        Authorization: 'Bearer fixture-only',
      },
      fixturePost,
      1024,
    );
  });

  it('passes intact invalid UTF-8 through the adapter and refuses it in the client decoder', async () => {
    const { complete, transport } = setup();
    const bytes = Uint8Array.from([0x22, 0xc0, 0x22]);
    let delivered: Awaited<ReturnType<HttpTransport>> | undefined;
    const client = createApplicationHttpClient({
      origin: 'https://fixture.invalid',
      timeoutMs: 6000,
      maxResponseBytes: 1024,
      transport: async (request) => (delivered = await transport(request)),
    });
    const result = client.request({
      method: 'GET',
      path: '/v1/invalid-utf8',
      expectedStatuses: [200],
    });
    complete({ ok: true, status: 200, contentType: 'application/json', bytes });
    await expect(result).rejects.toMatchObject({ kind: 'response' });
    expect(delivered).toEqual({
      ok: true,
      status: 200,
      contentType: 'application/json',
      body: bytes,
    });
  });
});
