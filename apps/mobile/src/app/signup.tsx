import { useRouter } from 'expo-router';
import type { ComponentRef } from 'react';
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { TextInput } from 'react-native';
import { Keyboard, StyleSheet, Text, View } from 'react-native';
import {
  Button,
  Checkbox,
  FormLink,
  PasswordField,
  spacing,
  TextField,
  typography,
  useTheme,
} from '@bunny-talks/bunny-ui';
import { loginEmailSchema } from '@bunny-talks/validation';
import { evaluateNewPassword } from '../auth/password-policy';
import { AccessFormScreen } from '../registration/AccessFormScreen';
import { checkBirthDate, formatBirthDate } from '../registration/birth-date';
import { registrationProgress } from '../registration/steps';

export default function Signup() {
  const { t } = useTranslation();
  const router = useRouter();
  const { colors } = useTheme();
  const emailField = useRef<ComponentRef<typeof TextInput>>(null);
  const passwordField = useRef<ComponentRef<typeof TextInput>>(null);
  const birthField = useRef<ComponentRef<typeof TextInput>>(null);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [birthDate, setBirthDate] = useState('');
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const [submission, setSubmission] = useState<'idle' | 'invalid' | 'unavailable'>('idle');
  const invalidEmail = !loginEmailSchema.safeParse(email).success;
  const { met, total, valid } = evaluateNewPassword(password);
  const invalidPassword = !valid;
  const birthStatus = checkBirthDate(birthDate, new Date());

  function submit() {
    setSubmission(
      invalidEmail || invalidPassword || birthStatus !== 'valid' || !acceptedTerms
        ? 'invalid'
        : 'unavailable',
    );
    if (invalidEmail) emailField.current?.focus();
    else if (invalidPassword) passwordField.current?.focus();
    else if (birthStatus !== 'valid') birthField.current?.focus();
    else if (acceptedTerms) Keyboard.dismiss();
  }

  return (
    <AccessFormScreen
      illustration="registration"
      title={t(($) => $.access.signupTitle)}
      current={registrationProgress.introduction.length + 1}
      alternateAction={{
        prompt: t(($) => $.access.haveAccount),
        label: t(($) => $.welcome.signIn),
        onPress: () => router.replace('/login'),
      }}
    >
      <TextField
        ref={emailField}
        label={t(($) => $.access.email)}
        placeholder={t(($) => $.access.emailPlaceholder)}
        inputMode="email"
        autoComplete="email"
        returnKeyType="next"
        submitBehavior="submit"
        onSubmitEditing={() => passwordField.current?.focus()}
        value={email}
        onChangeText={setEmail}
        error={submission === 'invalid' && invalidEmail ? t(($) => $.access.emailError) : undefined}
      />
      <View style={styles.password}>
        <PasswordField
          ref={passwordField}
          label={t(($) => $.access.password)}
          showLabel={t(($) => $.access.showPassword)}
          hideLabel={t(($) => $.access.hidePassword)}
          autoComplete="new-password"
          returnKeyType="next"
          submitBehavior="submit"
          onSubmitEditing={() => birthField.current?.focus()}
          value={password}
          onChangeText={setPassword}
          hint={t(($) => $.access.passwordRules)}
          error={
            submission === 'invalid' && invalidPassword
              ? t(($) => $.access.newPasswordError)
              : undefined
          }
        />
        {password.length > 0 && (
          <Text style={[typography.secondary, { color: colors.textSecondary }]}>
            {t(($) => $.access.passwordCriteria, { met, total })}
            {'\n'}
            {t(($) => $.access.passwordAdvice)}
          </Text>
        )}
      </View>
      <TextField
        ref={birthField}
        label={t(($) => $.access.birthDate)}
        placeholder={t(($) => $.access.birthPlaceholder)}
        inputMode="numeric"
        autoComplete="birthdate-full"
        returnKeyType="done"
        value={birthDate}
        onChangeText={setBirthDate}
        onEndEditing={({ nativeEvent }) => setBirthDate(formatBirthDate(nativeEvent.text))}
        hint={t(($) => $.access.birthHint)}
        error={
          submission === 'invalid' && birthStatus !== 'valid'
            ? t(($) => (birthStatus === 'underage' ? $.access.underage : $.access.birthError))
            : undefined
        }
      />
      <View>
        <View style={styles.terms}>
          <Checkbox
            label={t(($) => $.access.accept)}
            accessibilityLabel={t(($) => $.access.acceptTerms)}
            checked={acceptedTerms}
            onChange={setAcceptedTerms}
          />
          <FormLink label={t(($) => $.access.terms)} disabled />
        </View>
        {submission === 'invalid' && !acceptedTerms && (
          <Text
            accessibilityLiveRegion="polite"
            style={[typography.secondary, { color: colors.errorText }]}
          >
            {t(($) => $.access.termsError)}
          </Text>
        )}
      </View>
      {submission === 'unavailable' &&
        !invalidEmail &&
        !invalidPassword &&
        birthStatus === 'valid' &&
        acceptedTerms && (
          <Text
            accessibilityLiveRegion="polite"
            style={[typography.secondary, { color: colors.textSecondary }]}
          >
            {t(($) => $.access.signupUnavailable)}
          </Text>
        )}
      <Button
        variant="primary"
        label={t(($) => $.access.continue)}
        endIcon="arrowRight"
        onPress={submit}
      />
    </AccessFormScreen>
  );
}

const styles = StyleSheet.create({
  password: { gap: spacing.xs },
  terms: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: spacing.xs },
});
