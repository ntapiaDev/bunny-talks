import { describe, expect, it, vi } from 'vitest';
import { createInitialDeviceQualificationRuntime } from '../../../qualification/crypto/composition/initial-device-qualification-runtime';

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe('initial-device qualification runtime ownership', () => {
  it('keeps the action gate across screen remounts and allows lifecycle controls during work', () => {
    const runtime = createInitialDeviceQualificationRuntime(async () => undefined);
    expect(runtime.beginAction('initialization')).toBe(true);

    // A new screen observes the same host-owned gate after a hypothetical remount.
    expect(runtime.operationInProgress).toBe(true);
    expect(runtime.beginAction('login')).toBe(false);
    expect(runtime.beginAbandon()).toBe(true);
    expect(runtime.beginAbandon()).toBe(false);
    expect(runtime.operationInProgress).toBe(true);
    expect(runtime.beginAction('receipt')).toBe(false);

    runtime.finishAbandon();
    expect(runtime.operationInProgress).toBe(true);
    runtime.finishAction('initialization');
    expect(runtime.operationInProgress).toBe(false);
    expect(runtime.beginAction('receipt')).toBe(true);
  });

  it('keeps uncertain local closure terminal for actions but still allows explicit stop', async () => {
    const close = vi.fn(async () => undefined);
    const runtime = createInitialDeviceQualificationRuntime(close);
    runtime.markCloseUncertain();
    expect(runtime.closeUncertain).toBe(true);
    expect(runtime.beginAction('receipt')).toBe(false);
    expect(runtime.beginAbandon()).toBe(false);
    await runtime.stop();
    expect(close).toHaveBeenCalledOnce();
  });

  it('keeps stop single-flight and makes a failed close observable to every caller', async () => {
    const failure = new Error('close uncertain');
    const close = vi.fn(async () => {
      throw failure;
    });
    const runtime = createInitialDeviceQualificationRuntime(close);

    const first = runtime.stop();
    const second = runtime.stop();
    expect(second).toBe(first);
    expect(runtime.stopped).toBe(true);
    await expect(first).rejects.toBe(failure);
    await expect(runtime.stop()).rejects.toBe(failure);
    expect(close).toHaveBeenCalledOnce();
    expect(runtime.beginAction('login')).toBe(false);
  });

  it('waits for the same close while an already-started action remains owned', async () => {
    const closing = deferred<void>();
    const runtime = createInitialDeviceQualificationRuntime(() => closing.promise);
    expect(runtime.beginAction('registration')).toBe(true);

    const stop = runtime.stop();
    await Promise.resolve();
    expect(runtime.operationInProgress).toBe(true);
    expect(runtime.beginAction('login')).toBe(false);
    closing.resolve();
    await expect(stop).resolves.toBeUndefined();
    runtime.finishAction('registration');
    expect(runtime.operationInProgress).toBe(false);
  });

  it('reserves HTTPS synchronously and releases the shared gate after success or failure', async () => {
    const host = createInitialDeviceQualificationRuntime(async () => undefined);
    const request = deferred<void>();
    const run = vi.fn(() => request.promise);
    expect(host.beginAction('login')).toBe(true);
    expect(host.runHttpsDiagnostic(run)).toBeUndefined();
    host.finishAction('login');

    const diagnostic = host.runHttpsDiagnostic(run);
    expect(host.operationInProgress).toBe(true);
    expect(host.runHttpsDiagnostic(run)).toBeUndefined();
    expect(host.beginAction('login')).toBe(false);
    expect(run).not.toHaveBeenCalled();
    request.resolve();
    await diagnostic;
    expect(run).toHaveBeenCalledOnce();
    expect(host.operationInProgress).toBe(false);

    const failure = new Error('diagnostic failure');
    await expect(host.runHttpsDiagnostic(() => Promise.reject(failure))).rejects.toBe(failure);
    expect(host.operationInProgress).toBe(false);
  });

  it('cancels on abandon and keeps the owner busy until both activities settle', async () => {
    const host = createInitialDeviceQualificationRuntime(async () => undefined);
    const request = deferred<void>();
    const run = vi.fn<(signal: AbortSignal) => Promise<void>>(() => request.promise);
    const diagnostic = host.runHttpsDiagnostic(run);
    await Promise.resolve();
    expect(host.beginAbandon()).toBe(true);
    const cancelled = host.cancelHttpsDiagnostic();
    expect(run.mock.calls[0]?.[0].aborted).toBe(true);
    expect(host.operationInProgress).toBe(true);
    expect(host.beginAction('login')).toBe(false);
    request.resolve();
    await cancelled;
    await diagnostic;
    expect(host.operationInProgress).toBe(true);
    host.finishAbandon();
    expect(host.operationInProgress).toBe(false);
  });

  it('cancels a reserved diagnostic on unmount and updates the remounted subscriber', async () => {
    const host = createInitialDeviceQualificationRuntime(async () => undefined);
    const run = vi.fn(async () => undefined);
    const originalListener = vi.fn();
    const unsubscribe = host.subscribeToActivity(originalListener);
    const diagnostic = host.runHttpsDiagnostic(run);
    expect(originalListener).toHaveBeenCalledOnce();
    unsubscribe();
    const cancelled = host.cancelHttpsDiagnostic();
    const remountedListener = vi.fn(() => host.operationInProgress);
    host.subscribeToActivity(remountedListener);
    expect(host.operationInProgress).toBe(true);
    await cancelled;
    await diagnostic;
    expect(run).not.toHaveBeenCalled();
    expect(originalListener).toHaveBeenCalledOnce();
    expect(remountedListener).toHaveReturnedWith(false);
    expect(host.beginAction('login')).toBe(true);
  });

  it('stop interrupts the series and waits for settlement before the close that may fail', async () => {
    const failure = new Error('close failed');
    const close = vi.fn(() => Promise.reject(failure));
    const host = createInitialDeviceQualificationRuntime(close);
    const request = deferred<void>();
    const run = vi.fn<(signal: AbortSignal) => Promise<void>>(() => request.promise);
    const diagnostic = host.runHttpsDiagnostic(run);
    await Promise.resolve();

    const stop = host.stop();
    expect(host.stop()).toBe(stop);
    expect(run.mock.calls[0]?.[0].aborted).toBe(true);
    expect(host.operationInProgress).toBe(true);
    expect(host.beginAction('login')).toBe(false);
    expect(host.runHttpsDiagnostic(run)).toBeUndefined();
    await Promise.resolve();
    expect(close).not.toHaveBeenCalled();
    request.reject(new Error('cancelled'));
    await expect(diagnostic).rejects.toThrow('cancelled');
    await expect(stop).rejects.toBe(failure);
    expect(close).toHaveBeenCalledOnce();
    expect(host.operationInProgress).toBe(false);
    expect(host.beginAbandon()).toBe(false);
  });

  it('does not let a stale presenter cleanup remove the current presenter', async () => {
    const runtime = createInitialDeviceQualificationRuntime(async () => undefined);
    const presenter = vi.fn(async () => null);
    const releaseFirst = runtime.registerConfirmationPresenter(presenter);
    runtime.registerConfirmationPresenter(presenter);
    releaseFirst();

    const input = {
      account: 'synthetic-account',
      vaultId: 'AQEBAQEBAQEBAQEBAQEBAQ',
      publicationDigest: 'public-digest',
      signal: new AbortController().signal,
    };
    await runtime.presentRecoveryConfirmation(input);
    expect(presenter).toHaveBeenCalledOnce();
  });

  it('removes the active confirmation presenter when its screen owner releases it', async () => {
    const runtime = createInitialDeviceQualificationRuntime(async () => undefined);
    const release = runtime.registerConfirmationPresenter(vi.fn(async () => null));
    release();

    const input = {
      account: 'synthetic-account',
      vaultId: 'AQEBAQEBAQEBAQEBAQEBAQ',
      publicationDigest: 'public-digest',
      signal: new AbortController().signal,
    };
    await expect(runtime.presentRecoveryConfirmation(input)).resolves.toBeNull();
  });
});
