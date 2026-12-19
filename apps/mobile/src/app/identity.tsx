import { useNavigation, useRouter } from 'expo-router';
import type { NavigationProp } from 'expo-router/react-navigation';
import { useEffect, useSyncExternalStore } from 'react';
import { useAccessLifetime } from '../access/use-access-lifetime';
import { authentication, isAuthenticationForeground } from '../auth/product-authentication';
import { profile } from '../profile/product-profile';
import { ProfileScreen } from '../profile/ProfileScreen';

export default function Identity() {
  const router = useRouter();
  const navigation = useNavigation<NavigationProp<{ index: undefined }>>();
  const { session } = useSyncExternalStore(authentication.subscribe, authentication.getSnapshot);
  const { signal: lifetime } = useAccessLifetime();
  const context =
    session.status === 'active' && session.deviceState === 'authorized'
      ? session.context
      : undefined;
  const foreground = isAuthenticationForeground();

  useEffect(() => {
    if (context && foreground && lifetime) void profile.open(lifetime);
  }, [context, foreground, lifetime]);

  return (
    <ProfileScreen
      key={context?.sessionId}
      access={profile}
      lifetime={lifetime}
      authorized={context !== undefined}
      foreground={foreground}
      retry={() => {
        if (context && lifetime && isAuthenticationForeground()) void profile.open(lifetime);
      }}
      onBack={() => (router.canGoBack() ? router.back() : router.replace('/login'))}
      onContinue={() => {
        if (
          lifetime &&
          !lifetime.aborted &&
          isAuthenticationForeground() &&
          typeof profile.getSnapshot() !== 'string'
        ) {
          navigation.reset({ index: 0, routes: [{ name: 'index' }] });
        }
      }}
    />
  );
}
