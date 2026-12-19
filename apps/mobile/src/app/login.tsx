import { useLocalSearchParams, useNavigation, useRouter } from 'expo-router';
import type { NavigationProp } from 'expo-router/react-navigation';
import { useCallback, useRef, useState, useSyncExternalStore } from 'react';
import type { LoginInput } from '@bunny-talks/validation';
import { useAccessLifetime } from '../access/use-access-lifetime';
import { reportAuthenticationFailure } from '../auth/authentication';
import { LoginScreen } from '../auth/LoginScreen';
import { authentication, isAuthenticationForeground } from '../auth/product-authentication';
import { FirstDeviceAccessScreen } from '../vault/bootstrap/FirstDeviceAccessScreen';
import type { DeviceAccess } from '../vault/bootstrap/product-bootstrap';
import {
  accessAfterDiscovery,
  inspectProductDevice,
  prepareFirstDevice,
} from '../vault/bootstrap/product-bootstrap';

export default function Login() {
  const router = useRouter();
  const navigation = useNavigation<NavigationProp<{ index: undefined }>>();
  const params = useLocalSearchParams<{ onboarding?: string }>();
  const onboarding = params.onboarding === '1';
  const snapshot = useSyncExternalStore(authentication.subscribe, authentication.getSnapshot);
  const { session } = snapshot;
  const [device, setDevice] = useState<DeviceAccess>();
  const [busy, setBusy] = useState(false);
  const running = useRef(false);
  const clearDevice = useCallback((reason: 'suspend' | 'blur') => {
    setDevice((previous) =>
      reason === 'suspend' && previous && 'discovery' in previous ? previous : undefined,
    );
  }, []);
  const { signal: lifetime, currentSignal, renew } = useAccessLifetime(clearDevice);

  async function run(action: (scope: AbortSignal) => Promise<DeviceAccess | undefined>) {
    const signal = currentSignal();
    if (running.current || !signal || signal.aborted || !isAuthenticationForeground()) return;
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

  function continueToApp() {
    const { session: current, operation } = authentication.getSnapshot();
    const signal = currentSignal();
    if (
      signal &&
      !signal.aborted &&
      isAuthenticationForeground() &&
      !running.current &&
      !operation &&
      current.status === 'active' &&
      current.deviceState === 'authorized'
    )
      navigation.reset({ index: 0, routes: [{ name: 'index' }] });
  }

  if (device && !('notice' in device) && lifetime) {
    return (
      <FirstDeviceAccessScreen
        phase={device}
        onBack={() => {
          renew();
          clearDevice('blur');
        }}
        lifetime={lifetime}
        deviceState={session.status === 'active' ? session.deviceState : undefined}
        eligible={session.status === 'active' && session.firstDeviceBootstrapEligible}
        checkingSession={snapshot.operation !== undefined}
        refreshAuthorization={authentication.check}
        continueToApp={continueToApp}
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
      lifetime={lifetime}
      deviceNotice={device && 'notice' in device ? device.notice : undefined}
      onBack={() => (router.canGoBack() ? router.back() : router.replace('/welcome'))}
      onSignup={() => router.replace('/signup')}
      {...(session.status === 'active' &&
        session.deviceState === 'authorized' && { continueToApp })}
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
