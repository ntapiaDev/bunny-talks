import { randomUUID } from 'expo-crypto';
import { useEffect, useRef, useState } from 'react';
import { isReservedProfileHandle, profileHandleSchema } from '@bunny-talks/validation';
import type { ProfileAccess } from './profile-access';

type Availability = 'available' | 'unavailable' | 'cannotCheck';

function suggestHandle(nickname: string) {
  return nickname
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-/, '')
    .slice(0, 24)
    .replace(/-$/, '');
}

export function useProfileHandle(check: ProfileAccess['checkHandle'], lifetime?: AbortSignal) {
  const [candidate, setCandidate] = useState({ value: '' });
  const [observation, setObservation] = useState<{
    candidate: typeof candidate;
    status?: Availability;
  }>();
  const request = useRef<{ value: string; abort: () => void } | undefined>(undefined);
  const manual = useRef(false);
  const fallback = useRef<string | undefined>(undefined);
  const { value } = candidate;
  const valid = profileHandleSchema.safeParse(value).success;
  const reserved = valid && isReservedProfileHandle(value);
  const observed = observation?.candidate === candidate ? observation : undefined;
  const canCheck = valid && !reserved && !observed;
  const status: Availability | 'checking' | undefined = reserved
    ? 'unavailable'
    : (observed?.status ?? (canCheck && lifetime && !lifetime.aborted ? 'checking' : undefined));

  useEffect(() => {
    if (!canCheck || !lifetime || lifetime.aborted) return;
    const controller = new AbortController();
    const abort = () => controller.abort();
    request.current = { value: candidate.value, abort };
    lifetime.addEventListener('abort', abort, { once: true });
    scheduleHandleAvailability(candidate.value, controller.signal, check, (status) => {
      setObservation({ candidate, status });
    });
    return () => {
      abort();
      request.current = undefined;
      lifetime.removeEventListener('abort', abort);
    };
  }, [candidate, canCheck, check, lifetime]);

  function update(value: string) {
    if (request.current?.value !== value) request.current?.abort();
    setCandidate((current) => (current.value === value ? current : { value }));
  }

  return {
    value,
    valid,
    status,
    suggestFrom(nickname: string) {
      if (manual.current) return;
      const suggestion = suggestHandle(nickname);
      if (suggestion.length >= 3) update(suggestion);
      else if (nickname.trim()) update((fallback.current ??= `bunny-${randomUUID().slice(0, 8)}`));
      else update('');
    },
    edit(text: string) {
      manual.current = true;
      update(text.replace(/^@/, '').toLowerCase());
    },
    pauseForSubmission() {
      request.current?.abort();
      setObservation((previous) => (previous?.candidate === candidate ? previous : { candidate }));
    },
    reportConflict() {
      setObservation({ candidate, status: 'unavailable' });
    },
  };
}

export function scheduleHandleAvailability(
  handle: string,
  signal: AbortSignal,
  check: ProfileAccess['checkHandle'],
  report: (status: 'available' | 'unavailable' | 'cannotCheck') => void,
): void {
  if (signal.aborted) return;
  const timer = setTimeout(() => {
    signal.removeEventListener('abort', cancel);
    void check(handle, signal).then(
      ({ available }) => {
        if (!signal.aborted) report(available ? 'available' : 'unavailable');
      },
      () => {
        if (!signal.aborted) report('cannotCheck');
      },
    );
  }, 300);
  const cancel = () => clearTimeout(timer);
  signal.addEventListener('abort', cancel, { once: true });
}
