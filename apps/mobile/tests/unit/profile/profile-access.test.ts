import { expect, it, vi } from 'vitest';
import type { createAuthentication } from '../../../src/auth/authentication';
import { createProfileAccess } from '../../../src/profile/profile-access';
import { ApplicationHttpError } from '../../../src/shared/http/application-http';

const input = { nickname: 'Zoë', handle: 'zoe-test', visibility: 'private' } as const;
const confirmed = { ...input, city: null, country: null, gender: null };
const context = {
  accountId: 'fixture-account',
  deviceId: 'fixture-device',
  sessionId: 'fixture-session',
};

function fixture() {
  type Snapshot = ReturnType<ReturnType<typeof createAuthentication>['getSnapshot']>;
  let snapshot: Snapshot = {
    session: {
      status: 'active',
      deviceState: 'authorized',
      context,
      firstDeviceBootstrapEligible: false,
    },
  };
  let update = () => {};
  let renewalFailure: Error | undefined;
  const verifyLocalIdentity = vi.fn(async () => true);
  const wait = vi.fn<() => Promise<undefined> | undefined>(() => undefined);
  const beforeValidation = vi.fn<() => void>();
  const validate = vi.fn();
  const request = vi.fn<(input: { method: string; signal?: AbortSignal }) => Promise<unknown>>();
  const owner = createProfileAccess(
    {
      getSnapshot: () => snapshot,
      subscribe(listener) {
        update = listener;
        return () => {};
      },
    },
    async () => ({
      http: { request },
      sessions: {
        waitForSessionOperation: wait,
        async withValidatedSession(work, assertCurrent) {
          beforeValidation();
          assertCurrent?.();
          validate();
          if (renewalFailure) {
            const error = renewalFailure;
            renewalFailure = undefined;
            throw error;
          }
          return work(
            {
              session: {
                ...context,
                deviceState: 'authorized',
                expiresAt: '2099-12-16T12:00:00.000Z',
                firstDeviceBootstrapEligible: false,
                credentialRevision: '1',
                credentialDescriptor: {
                  version: 1,
                  profile: 'argon2id-64m-t3-p4-v19',
                  salt: 'A'.repeat(22),
                },
              },
              sessionToken: 'fixture-bearer',
              installation: 'fixture-installation',
            },
            () => {},
          );
        },
      },
    }),
    verifyLocalIdentity,
  );
  return {
    owner,
    verifyLocalIdentity,
    wait,
    beforeValidation,
    validate,
    request,
    failRenewal(error: Error) {
      renewalFailure = error;
    },
    loseContext(beforeNotify: () => void) {
      snapshot = { session: { status: 'validationRequired' } };
      beforeNotify();
      update();
    },
  };
}

it('shares a pending observation and rejects its late result after context loss', async () => {
  const { owner, request, loseContext, verifyLocalIdentity } = fixture();
  let finish!: (value: unknown) => void;
  request.mockReturnValueOnce(
    new Promise((resolve) => {
      finish = resolve;
    }),
  );
  const first = owner.open(new AbortController().signal);
  expect(owner.open(new AbortController().signal)).toBe(first);
  await vi.waitFor(() => expect(request).toHaveBeenCalledOnce());
  const signal = request.mock.calls[0]![0].signal;
  loseContext(() => expect(owner.getSnapshot()).toBe('unobserved'));
  expect(owner.getSnapshot()).toBe('unobserved');
  expect(signal?.aborted).toBe(true);
  finish({ profile: confirmed });
  await first;
  expect(owner.getSnapshot()).toBe('unobserved');
  expect(verifyLocalIdentity).toHaveBeenCalledOnce();
});

it('resolves only ambiguous writes and never resends them while checking', async () => {
  const { owner, request, failRenewal } = fixture();
  request.mockResolvedValueOnce({ profile: null });
  await owner.open(new AbortController().signal);
  const signal = new AbortController().signal;
  failRenewal(new ApplicationHttpError('network'));
  await expect(owner.submit(input, signal)).resolves.toBe('not-sent');
  expect(request).toHaveBeenCalledOnce();
  for (const [error, outcome] of [
    [new ApplicationHttpError('request'), 'not-sent'],
    [new ApplicationHttpError('status', 400, 'BAD_REQUEST'), 'refused'],
    [new ApplicationHttpError('status', 409, 'PROFILE_HANDLE_UNAVAILABLE'), 'handle-unavailable'],
  ] as const) {
    request.mockRejectedValueOnce(error);
    await expect(owner.submit(input, signal)).resolves.toBe(outcome);
    expect(owner.getSnapshot()).toBe('missing');
  }
  expect(request.mock.calls.map(([call]) => call.method)).toEqual(['GET', 'POST', 'POST', 'POST']);

  request
    .mockRejectedValueOnce(new ApplicationHttpError('timeout'))
    .mockRejectedValueOnce(new ApplicationHttpError('network'));
  await owner.submit(input, signal);
  expect(owner.getSnapshot()).toBe('uncertain');
  request.mockResolvedValueOnce({ profile: confirmed });
  await owner.submit(input, signal);
  expect(owner.getSnapshot()).toEqual(confirmed);
  expect(request.mock.calls.slice(4).map(([call]) => call.method)).toEqual(['POST', 'GET', 'GET']);
});

it.each([false, true])(
  'checks remaining demand after waiting for the session, with another consumer: %s',
  async (otherConsumer) => {
    const { owner, request, verifyLocalIdentity, wait } = fixture();
    let release!: () => void;
    wait.mockReturnValueOnce(
      new Promise((resolve) => {
        release = () => resolve(undefined);
      }),
    );
    const abandoned = new AbortController();
    const first = owner.open(abandoned.signal);
    await vi.waitFor(() => expect(wait).toHaveBeenCalledOnce());
    if (otherConsumer) expect(owner.open(new AbortController().signal)).toBe(first);
    abandoned.abort();
    request.mockResolvedValueOnce({ profile: confirmed });
    let resumed: Promise<void> | undefined;
    const unsubscribe = owner.subscribe(() => {
      if (owner.getSnapshot() !== 'unobserved') return;
      expect(request).not.toHaveBeenCalled();
      resumed = owner.open(new AbortController().signal);
    });
    release();
    await first;
    if (!otherConsumer) {
      expect(resumed).toBeDefined();
      expect(resumed).not.toBe(first);
    }
    await resumed;
    unsubscribe();
    expect(owner.getSnapshot()).toEqual(confirmed);
    expect(verifyLocalIdentity).toHaveBeenCalledOnce();
    expect(request).toHaveBeenCalledOnce();
  },
);

it('skips local inspection when demand ends before starting', async () => {
  const { owner, request, verifyLocalIdentity } = fixture();
  const consumer = new AbortController();
  const observation = owner.open(consumer.signal);
  consumer.abort();
  await observation;
  expect(owner.getSnapshot()).toBe('unobserved');
  expect(verifyLocalIdentity).not.toHaveBeenCalled();
  expect(request).not.toHaveBeenCalled();
});

it.each(['availability', 'creation', 'uncertain creation lookup'] as const)(
  'checks cancellation inside the session guard before validation for %s',
  async (operation) => {
    const { owner, request, beforeValidation, validate } = fixture();
    const signal = new AbortController().signal;
    request.mockResolvedValueOnce({ profile: null });
    await owner.open(signal);
    if (operation === 'uncertain creation lookup') {
      request.mockRejectedValue(new ApplicationHttpError('timeout'));
      await owner.submit(input, signal);
      expect(owner.getSnapshot()).toBe('uncertain');
    }

    validate.mockClear();
    request.mockClear();
    const caller = new AbortController();
    beforeValidation.mockClear().mockImplementationOnce(() => caller.abort());
    if (operation === 'availability') {
      await expect(owner.checkHandle(input.handle, caller.signal)).rejects.toThrow('cancelled');
    } else {
      await expect(owner.submit(input, caller.signal)).resolves.toBeUndefined();
    }
    expect(beforeValidation).toHaveBeenCalledOnce();
    expect(validate).not.toHaveBeenCalled();
    expect(request).not.toHaveBeenCalled();
    expect(owner.getSnapshot()).toBe(
      operation === 'uncertain creation lookup' ? 'uncertain' : 'missing',
    );
  },
);

it('keeps the result of a creation already dispatched when the caller leaves', async () => {
  const { owner, request } = fixture();
  const caller = new AbortController();
  request.mockResolvedValueOnce({ profile: null });
  await owner.open(caller.signal);
  request.mockImplementationOnce(async ({ signal }) => {
    expect(signal).toBeUndefined();
    caller.abort();
    return confirmed;
  });
  await owner.submit(input, caller.signal);
  expect(owner.getSnapshot()).toEqual(confirmed);
  expect(request.mock.calls.map(([call]) => call.method)).toEqual(['GET', 'POST']);
});
