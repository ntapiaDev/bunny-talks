import { Redirect, useRouter } from 'expo-router';
import { useEffect, useSyncExternalStore } from 'react';
import { useTranslation } from 'react-i18next';
import { Button, Screen, spacing, Text } from '@bunny-talks/bunny-ui';
import { useAccessLifetime } from '../access/use-access-lifetime';
import { reportAuthenticationFailure } from '../auth/authentication';
import { authentication, isAuthenticationForeground } from '../auth/product-authentication';
import { HomeScreen } from '../home/HomeScreen';
import { profile } from '../profile/product-profile';

export default function Index() {
  const router = useRouter();
  const { t } = useTranslation();
  const { session, operation, notice } = useSyncExternalStore(
    authentication.subscribe,
    authentication.getSnapshot,
  );
  const observed = useSyncExternalStore(profile.subscribe, profile.getSnapshot);
  const { signal: lifetime } = useAccessLifetime();
  const authorized = session.status === 'active' && session.deviceState === 'authorized';
  const context = authorized ? session.context : undefined;
  const foreground = isAuthenticationForeground();

  useEffect(() => {
    const state = profile.getSnapshot();
    if (context && foreground && lifetime && (state === 'unobserved' || state === 'loading'))
      void profile.open(lifetime);
  }, [context, foreground, lifetime]);

  if (authorized && typeof observed !== 'string') {
    return (
      <HomeScreen nickname={observed.nickname} onPreferences={() => router.push('/preferences')} />
    );
  }
  if (!operation && foreground) {
    if (session.status === 'signedOut' || session.status === 'disabled')
      return <Redirect href="/welcome" />;
    if (session.status === 'registrationPending') return <Redirect href="/signup" />;
    if (!authorized && session.status !== 'unverified') return <Redirect href="/login" />;
    if (authorized && (observed === 'missing' || observed === 'uncertain'))
      return <Redirect href="/identity" />;
  }

  const sessionProblem = !operation && session.status === 'unverified' && notice;
  const profileProblem = !operation && authorized && observed === 'unavailable';
  const message = sessionProblem
    ? t(($) => $.access.loginNotice[sessionProblem])
    : profileProblem
      ? t(($) => $.profile.loadFailed)
      : t(($) => (authorized && !operation ? $.profile.loading : $.access.checkingSession));

  return (
    <Screen gap={spacing.md}>
      <Text variant="screenHeading">{t(($) => $.home.title)}</Text>
      <Text accessibilityLiveRegion="polite">{message}</Text>
      {(sessionProblem || profileProblem) && (
        <Button
          variant="neutral"
          label={t(($) => $.common.retry)}
          onPress={() => {
            if (!lifetime || lifetime.aborted || !isAuthenticationForeground()) return;
            if (profileProblem) void profile.open(lifetime);
            else authentication.check().catch(reportAuthenticationFailure);
          }}
        />
      )}
      {profileProblem && (
        <Button
          variant="neutral"
          label={t(($) => $.profile.backToLogin)}
          onPress={() => router.push('/login')}
        />
      )}
    </Screen>
  );
}
