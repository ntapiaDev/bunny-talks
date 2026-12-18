import { useRouter } from 'expo-router';
import { SignupScreen } from '../registration/SignupScreen';

export default function Signup() {
  const router = useRouter();
  return (
    <SignupScreen
      onBack={() => (router.canGoBack() ? router.back() : router.replace('/'))}
      onLogin={() => router.replace('/login')}
    />
  );
}
