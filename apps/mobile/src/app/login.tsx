import { useRouter } from 'expo-router';
import type { ComponentRef } from 'react';
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { TextInput } from 'react-native';
import { Keyboard, StyleSheet, Text, View } from 'react-native';
import {
  Button,
  FormLink,
  PasswordField,
  TextField,
  typography,
  useTheme,
} from '@bunny-talks/bunny-ui';
import { loginSchema } from '@bunny-talks/validation';
import { AccessFormScreen } from '../registration/AccessFormScreen';

export default function Login() {
  const { t } = useTranslation();
  const router = useRouter();
  const { colors } = useTheme();
  const emailField = useRef<ComponentRef<typeof TextInput>>(null);
  const passwordField = useRef<ComponentRef<typeof TextInput>>(null);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submission, setSubmission] = useState<'idle' | 'invalid' | 'unavailable'>('idle');
  const invalidEmail = !loginSchema.shape.email.safeParse(email).success;
  const invalidPassword = !loginSchema.shape.password.safeParse(password).success;

  function submit() {
    setSubmission(invalidEmail || invalidPassword ? 'invalid' : 'unavailable');
    if (invalidEmail) emailField.current?.focus();
    else if (invalidPassword) passwordField.current?.focus();
    else Keyboard.dismiss();
  }

  return (
    <AccessFormScreen
      illustration="login"
      title={t(($) => $.access.loginTitle)}
      alternateAction={{
        prompt: t(($) => $.access.noAccount),
        label: t(($) => $.access.signupTitle),
        onPress: () => router.replace('/signup'),
      }}
    >
      <TextField
        ref={emailField}
        label={t(($) => $.access.email)}
        placeholder={t(($) => $.access.emailPlaceholder)}
        inputMode="email"
        autoComplete="username"
        returnKeyType="next"
        submitBehavior="submit"
        onSubmitEditing={() => passwordField.current?.focus()}
        value={email}
        onChangeText={setEmail}
        error={submission === 'invalid' && invalidEmail ? t(($) => $.access.emailError) : undefined}
      />
      <View>
        <PasswordField
          ref={passwordField}
          label={t(($) => $.access.password)}
          showLabel={t(($) => $.access.showPassword)}
          hideLabel={t(($) => $.access.hidePassword)}
          autoComplete="current-password"
          returnKeyType="go"
          submitBehavior="submit"
          onSubmitEditing={submit}
          value={password}
          onChangeText={setPassword}
          error={
            submission === 'invalid' && invalidPassword
              ? t(($) => $.access.passwordError)
              : undefined
          }
        />
        <View style={styles.reset}>
          <FormLink label={t(($) => $.access.forgotPassword)} disabled />
        </View>
      </View>
      {submission === 'unavailable' && !invalidEmail && !invalidPassword && (
        <Text
          accessibilityLiveRegion="polite"
          style={[typography.secondary, { color: colors.textSecondary }]}
        >
          {t(($) => $.access.loginUnavailable)}
        </Text>
      )}
      <Button
        variant="primary"
        label={t(($) => $.welcome.signIn)}
        endIcon="arrowRight"
        onPress={submit}
      />
    </AccessFormScreen>
  );
}

const styles = StyleSheet.create({
  reset: { alignSelf: 'flex-end' },
});
