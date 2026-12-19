import { afterEach, expect, it, vi } from 'vitest';
import { scheduleHandleAvailability } from '../../../src/profile/use-profile-handle';

vi.mock('expo-crypto', () => ({}));
afterEach(() => vi.useRealTimers());

it('waits 300 ms, cancels changed input, and ignores a late response from an aborted request', async () => {
  vi.useFakeTimers();
  const report = vi.fn();
  const check = vi.fn<(handle: string, signal: AbortSignal) => Promise<{ available: boolean }>>();
  const first = new AbortController();
  scheduleHandleAvailability('alpha', first.signal, check, report);
  await vi.advanceTimersByTimeAsync(299);
  expect(check).not.toHaveBeenCalled();
  first.abort();

  let finishObsolete!: (value: { available: boolean }) => void;
  const obsolete = new Promise<{ available: boolean }>((resolve) => {
    finishObsolete = resolve;
  });
  check.mockReturnValueOnce(obsolete).mockResolvedValueOnce({ available: false });
  const second = new AbortController();
  scheduleHandleAvailability('bravo', second.signal, check, report);
  await vi.advanceTimersByTimeAsync(300);
  expect(check).toHaveBeenCalledExactlyOnceWith('bravo', second.signal);
  second.abort();

  const current = new AbortController();
  scheduleHandleAvailability('alpha', current.signal, check, report);
  await vi.advanceTimersByTimeAsync(300);
  finishObsolete({ available: true });
  await Promise.resolve();
  expect(check).toHaveBeenCalledTimes(2);
  expect(report).toHaveBeenCalledExactlyOnceWith('unavailable');
  expect(vi.getTimerCount()).toBe(0);
});
