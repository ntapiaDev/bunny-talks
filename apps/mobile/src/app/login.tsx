import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { LoginScreen } from '../auth/LoginScreen';
import { authentication } from '../auth/product-authentication';

export default function Login() {
  const router = useRouter();
  const { onboarding } = useLocalSearchParams<{ onboarding?: string }>();
  useFocusEffect(authentication.observeSession);

  return (
    <LoginScreen
      onboarding={onboarding === '1'}
      onBack={() => (router.canGoBack() ? router.back() : router.replace('/'))}
      onSignup={() => router.replace('/signup')}
    />
  );
}
