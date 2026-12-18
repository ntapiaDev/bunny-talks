import { useFocusEffect, useRouter } from 'expo-router';
import { LoginScreen } from '../auth/LoginScreen';
import { authentication } from '../auth/product-authentication';

export default function Login() {
  const router = useRouter();
  useFocusEffect(authentication.observeSession);

  return (
    <LoginScreen
      onBack={() => (router.canGoBack() ? router.back() : router.replace('/'))}
      onSignup={() => router.replace('/signup')}
    />
  );
}
