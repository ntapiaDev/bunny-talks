import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useRef, useState, useSyncExternalStore } from 'react';
import type { LoginInput } from '@bunny-talks/validation';
import { reportAuthenticationFailure } from '../auth/authentication';
import { LoginScreen } from '../auth/LoginScreen';
import {
  authentication,
  isAuthenticationForeground,
  observeFocusedAccess,
} from '../auth/product-authentication';
import { FirstDeviceAccessScreen } from '../vault/bootstrap/FirstDeviceAccessScreen';
import type { DeviceAccess } from '../vault/bootstrap/product-bootstrap';
import {
  accessAfterDiscovery,
  inspectProductDevice,
  prepareFirstDevice,
} from '../vault/bootstrap/product-bootstrap';

export default function Login() {
  const router = useRouter();
  const params = useLocalSearchParams<{ onboarding?: string }>();
  const onboarding = params.onboarding === '1';
  const snapshot = useSyncExternalStore(authentication.subscribe, authentication.getSnapshot);
  const { session } = snapshot;
  const [device, setDevice] = useState<DeviceAccess>();
  const [lifetime, setLifetime] = useState(() => new AbortController());
  const scope = useRef(lifetime);
  const [busy, setBusy] = useState(false);
  const running = useRef(false);
  const focused = useRef(false);

  const reset = useCallback((leaveDevice: boolean) => {
    scope.current.abort();
    scope.current = new AbortController();
    setLifetime(scope.current);
    setDevice((previous) =>
      !leaveDevice && previous && 'discovery' in previous ? previous : undefined,
    );
  }, []);

  useFocusEffect(
    useCallback(() => {
      focused.current = true;
      const stop = authentication.observeSession(isAuthenticationForeground);
      const unbind = observeFocusedAccess(() => reset(false));
      return () => {
        focused.current = false;
        unbind();
        stop();
        reset(true);
      };
    }, [reset]),
  );

  async function run(action: (scope: AbortSignal) => Promise<DeviceAccess | undefined>) {
    if (running.current || !focused.current || !isAuthenticationForeground()) return;
    const signal = scope.current.signal;
    running.current = true;
    setBusy(true);
    setDevice(undefined);
    try {
      const next = await action(signal);
      if (!signal.aborted) setDevice(next);
    } catch {
      if (!signal.aborted) setDevice({ notice: 'unavailable' });
    } finally {
      running.current = false;
      setBusy(false);
    }
  }

  function signIn(input: LoginInput) {
    return run(async (signal) => {
      const current = authentication.getSnapshot().session;
      if (current.status === 'active' && !current.firstDeviceBootstrapEligible) return;
      const confirm = current.status === 'active';
      const before = confirm ? await inspectProductDevice(signal) : undefined;
      if (signal.aborted) return;
      if (before && before.local.status !== 'none')
        return accessAfterDiscovery(before.local, authentication.getSnapshot().session);
      const result = await (confirm
        ? authentication.confirmCurrentLogin(input, signal)
        : authentication.login(input, signal));
      if (!result) return;
      const prepared = await prepareFirstDevice(result, signal, before);
      if (!prepared || signal.aborted) return;
      return prepared.draft
        ? { draft: prepared.draft }
        : accessAfterDiscovery(prepared.local, authentication.getSnapshot().session);
    });
  }

  if (device && !('notice' in device)) {
    return (
      <FirstDeviceAccessScreen
        phase={device}
        onboarding={onboarding}
        onBack={() => reset(true)}
        lifetime={lifetime.signal}
        deviceState={session.status === 'active' ? session.deviceState : undefined}
        eligible={session.status === 'active' && session.firstDeviceBootstrapEligible}
        checkingSession={snapshot.operation !== undefined}
        refreshAuthorization={authentication.check}
      />
    );
  }
  return (
    <LoginScreen
      onboarding={onboarding}
      authentication={authentication}
      snapshot={snapshot}
      onSignIn={signIn}
      busy={busy}
      lifetime={lifetime.signal}
      deviceNotice={device?.notice}
      onBack={() => (router.canGoBack() ? router.back() : router.replace('/'))}
      onSignup={() => router.replace('/signup')}
      {...(session.status === 'active' && {
        inspectDevice: () => {
          run(async (signal) => {
            const local = await inspectProductDevice(signal);
            if (!local || signal.aborted) return;
            return accessAfterDiscovery(local.local, authentication.getSnapshot().session);
          }).catch(reportAuthenticationFailure);
        },
      })}
    />
  );
}
