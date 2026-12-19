import { useRouter } from 'expo-router';
import { SignupScreen } from '../registration/SignupScreen';

export default function Signup() {
  const router = useRouter();
  return (
    <SignupScreen
      onBack={() => (router.canGoBack() ? router.back() : router.replace('/welcome'))}
      onLogin={(afterRegistration) =>
        router.replace(
          afterRegistration ? { pathname: '/login', params: { onboarding: '1' } } : '/login',
        )
      }
    />
  );
}
