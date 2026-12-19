import type { CreateProfile, SocialProfile } from '@bunny-talks/validation';
import {
  profileAvailabilitySchema,
  readProfileSchema,
  socialProfileSchema,
} from '@bunny-talks/validation';
import type { AuthenticatedContext, createAuthentication } from '../auth/authentication';
import type { createSessionWorkflow } from '../auth/sessions/session-workflow';
import type { createApplicationHttpClient } from '../shared/http/application-http';
import { hasHttpPublicCode, isHttpRequestNotSent } from '../shared/http/application-http';

type ProfileState =
  SocialProfile | 'unobserved' | 'loading' | 'unavailable' | 'missing' | 'uncertain';
type SubmissionResult = 'handle-unavailable' | 'not-sent' | 'refused' | 'missing-after-check';
type Scope = {
  context: AuthenticatedContext;
  controller: AbortController;
  localIdentityVerified: boolean;
  loading?: { consumers: Set<AbortSignal>; result: Promise<void> };
  submitting?: true;
};
type ProfileRuntime = {
  http: Pick<ReturnType<typeof createApplicationHttpClient>, 'request'>;
  sessions: Pick<
    ReturnType<typeof createSessionWorkflow>,
    'waitForSessionOperation' | 'withValidatedSession'
  >;
};
const path = '/v1/me/profile';

function matches(left: AuthenticatedContext, right?: AuthenticatedContext): boolean {
  return (
    left.accountId === right?.accountId &&
    left.deviceId === right?.deviceId &&
    left.sessionId === right?.sessionId
  );
}

export function createProfileAccess(
  auth: Pick<ReturnType<typeof createAuthentication>, 'getSnapshot' | 'subscribe'>,
  openAuthentication: () => Promise<ProfileRuntime> | undefined,
  verifyLocalIdentity: (
    context: AuthenticatedContext,
    signal: AbortSignal,
    assertNeeded: () => void,
  ) => Promise<boolean>,
) {
  let scope: Scope | undefined;
  let state: ProfileState = 'unobserved';
  const listeners = new Set<() => void>();

  function publish(next: ProfileState) {
    if (state === next) return;
    state = next;
    for (const listener of listeners) listener();
  }

  function authorizedContext() {
    const { session } = auth.getSnapshot();
    return session.status === 'active' && session.deviceState === 'authorized'
      ? session.context
      : undefined;
  }

  auth.subscribe(() => {
    if (!scope || matches(scope.context, authorizedContext())) return;
    const previous = scope;
    scope = undefined;
    previous.controller.abort();
    publish('unobserved');
  });

  async function authenticated<T>(
    current: Scope,
    signal: AbortSignal,
    send: (http: ProfileRuntime['http'], bearerToken: string) => Promise<T>,
    assertNeeded?: () => void,
  ) {
    const assertCurrent = () => {
      assertNeeded?.();
      if (scope !== current || signal.aborted) throw new Error('Profile access cancelled');
    };
    assertCurrent();
    const composition = await openAuthentication();
    if (!composition) throw new Error('Profile access unavailable');
    const { sessions, http } = composition;
    const previous = sessions.waitForSessionOperation();
    if (previous) await previous;
    assertCurrent();
    return sessions.withValidatedSession(async ({ session, sessionToken }, requireRevalidation) => {
      if (session.deviceState !== 'authorized' || !matches(current.context, session))
        throw new Error('Profile access unavailable');
      try {
        return await send(http, sessionToken);
      } catch (error) {
        if (hasHttpPublicCode(error, 'UNAUTHORIZED')) requireRevalidation();
        throw error;
      }
    }, assertCurrent);
  }

  function read(current: Scope, signal: AbortSignal, assertNeeded?: () => void) {
    return authenticated(
      current,
      signal,
      async (http, bearerToken) => {
        const result = await http.request({
          path,
          method: 'GET',
          bearerToken,
          expectedStatuses: [200],
          uniqueJsonKeys: true,
          signal,
        });
        return readProfileSchema.parse(result).profile ?? 'missing';
      },
      assertNeeded,
    );
  }

  return {
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    getSnapshot: () =>
      scope && matches(scope.context, authorizedContext()) ? state : 'unobserved',
    open(consumer: AbortSignal) {
      const context = authorizedContext();
      if (!context || consumer.aborted) return;
      const current = (scope ??= {
        context,
        controller: new AbortController(),
        localIdentityVerified: false,
      });
      if (!matches(current.context, context)) return;
      if (current.loading) {
        current.loading.consumers.add(consumer);
        return current.loading.result;
      }
      if (current.submitting || (state !== 'unobserved' && state !== 'unavailable')) return;

      const { signal } = current.controller;
      const consumers = new Set([consumer]);
      const noDemand = new Error('Profile observation no longer needed');
      const needed = () => {
        if (signal.aborted) return false;
        for (const demand of consumers) if (!demand.aborted) return true;
        return false;
      };
      const assertNeeded = () => {
        if (!needed()) throw noDemand;
      };
      async function load(): Promise<void> {
        let next: ProfileState;
        try {
          assertNeeded();
          if (!current.localIdentityVerified)
            current.localIdentityVerified = await verifyLocalIdentity(
              current.context,
              signal,
              assertNeeded,
            );
          if (!current.localIdentityVerified) throw new Error('Local identity unavailable');
          next = await read(current, signal, assertNeeded);
        } catch (error) {
          if (scope === current && error === noDemand && needed()) return load();
          next = error === noDemand ? 'unobserved' : 'unavailable';
        }
        delete current.loading;
        if (scope === current) publish(next);
      }
      const result = Promise.resolve().then(load);
      current.loading = { consumers, result };
      publish('loading');
      return result;
    },
    checkHandle(handle: string, signal: AbortSignal) {
      const current = scope;
      if (!current?.localIdentityVerified || state !== 'missing' || current.submitting)
        return Promise.reject(new Error('Profile access unavailable'));
      return authenticated(current, signal, async (http, bearerToken) => {
        const result = profileAvailabilitySchema.parse(
          await http.request({
            path: `${path}/handle-availability`,
            method: 'POST',
            bearerToken,
            body: { handle },
            expectedStatuses: [200],
            uniqueJsonKeys: true,
            signal,
          }),
        );
        if (scope !== current || signal.aborted) throw new Error('Profile access cancelled');
        return result;
      });
    },
    async submit(
      input: CreateProfile | undefined,
      signal: AbortSignal,
    ): Promise<SubmissionResult | undefined> {
      const current = scope;
      if (
        !current?.localIdentityVerified ||
        current.submitting ||
        signal.aborted ||
        (state !== 'missing' && state !== 'uncertain')
      )
        return undefined;
      current.submitting = true;
      try {
        if (state === 'missing') {
          if (!input) return undefined;
          const result = await authenticated(current, signal, async (http, bearerToken) => {
            try {
              return socialProfileSchema.parse(
                await http.request({
                  path,
                  method: 'POST',
                  bearerToken,
                  body: input,
                  expectedStatuses: [201],
                  uniqueJsonKeys: true,
                }),
              );
            } catch (error) {
              if (hasHttpPublicCode(error, 'UNAUTHORIZED')) throw error;
              if (isHttpRequestNotSent(error)) return 'not-sent' as const;
              if (hasHttpPublicCode(error, 'PROFILE_HANDLE_UNAVAILABLE'))
                return 'handle-unavailable' as const;
              if (
                hasHttpPublicCode(
                  error,
                  'BAD_REQUEST',
                  'FORBIDDEN',
                  'PAYLOAD_TOO_LARGE',
                  'UNSUPPORTED_MEDIA_TYPE',
                  'TOO_MANY_REQUESTS',
                )
              )
                return 'refused' as const;
              return hasHttpPublicCode(error, 'CONFLICT')
                ? ('already-exists' as const)
                : ('uncertain' as const);
            }
          }).catch(() => 'not-sent' as const);
          if (scope !== current) return undefined;
          if (result === 'handle-unavailable' || result === 'not-sent' || result === 'refused')
            return signal.aborted ? undefined : result;
          publish(result === 'already-exists' ? 'unavailable' : result);
          if (typeof result === 'object' || signal.aborted) return undefined;
        }
        try {
          const result = await read(current, signal);
          if (scope !== current) return undefined;
          publish(result);
          if (result === 'missing') return 'missing-after-check';
        } catch {
          // The previous evidence survives an unsuccessful read.
        }
      } finally {
        delete current.submitting;
      }
      return undefined;
    },
  };
}

export type ProfileAccess = ReturnType<typeof createProfileAccess>;
