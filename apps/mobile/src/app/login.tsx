import { useRouter } from 'expo-router';
import type { ComponentRef } from 'react';
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { TextInput } from 'react-native';
import { Keyboard, StyleSheet, View } from 'react-native';
import { Button, FormLink, PasswordField, Text, TextField } from '@bunny-talks/bunny-ui';
import { loginEmailSchema, loginSchema } from '@bunny-talks/validation';
import { AccessFormScreen } from '../registration/AccessFormScreen';
import { emailInput } from '../registration/email-input';

export default function Login() {
  const { t } = useTranslation();
  const router = useRouter();
  const emailField = useRef<ComponentRef<typeof TextInput>>(null);
  const passwordField = useRef<ComponentRef<typeof TextInput>>(null);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submission, setSubmission] = useState<'idle' | 'invalid' | 'unavailable'>('idle');
  const invalidEmail = !loginEmailSchema.safeParse(email).success;
  const invalidPassword = !loginSchema.shape.password.safeParse(password).success;

  function clearSubmissionNotice() {
    if (submission === 'unavailable') setSubmission('idle');
  }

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
        {...emailInput}
        autoComplete="username"
        onSubmitEditing={() => passwordField.current?.focus()}
        value={email}
        onChangeText={(value) => {
          setEmail(value);
          clearSubmissionNotice();
        }}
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
          onChangeText={(value) => {
            setPassword(value);
            clearSubmissionNotice();
          }}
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
      {submission === 'unavailable' && (
        <Text accessibilityLiveRegion="polite" variant="secondary" tone="textSecondary">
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
