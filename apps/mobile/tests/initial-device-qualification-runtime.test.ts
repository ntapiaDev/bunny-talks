import { describe, expect, it, vi } from 'vitest';
import { createInitialDeviceQualificationRuntime } from '../qualification/crypto/composition/initial-device-qualification-runtime';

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
