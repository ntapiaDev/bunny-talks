import type { ComponentRef } from 'react';
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { TextInput } from 'react-native';
import { Keyboard, View } from 'react-native';
import {
  Button,
  Checkbox,
  DateField,
  FormLink,
  Inline,
  PasswordField,
  spacing,
  Stack,
  Text,
  TextField,
} from '@bunny-talks/bunny-ui';
import { loginEmailSchema } from '@bunny-talks/validation';
import { AccessFormScreen } from '../auth/AccessFormScreen';
import { emailInput } from '../auth/email-input';
import { evaluateNewPassword } from '../auth/password-policy';
import { checkBirthDate } from './birth-date';
import { registrationProgress } from './steps';

export function SignupScreen({ onBack, onLogin }: { onBack: () => void; onLogin: () => void }) {
  const { t } = useTranslation();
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

  function clearSubmissionNotice() {
    if (submission === 'unavailable') setSubmission('idle');
  }

  function submit() {
    setSubmission(
      invalidEmail || invalidPassword || birthStatus !== 'valid' || !acceptedTerms
        ? 'invalid'
        : 'unavailable',
    );
    if (invalidEmail) emailField.current?.focus();
    else if (invalidPassword) passwordField.current?.focus();
    else if (birthStatus !== 'valid') birthField.current?.focus();
    else Keyboard.dismiss();
  }

  return (
    <AccessFormScreen
      illustration="registration"
      title={t(($) => $.access.signupTitle)}
      progress={{
        current: registrationProgress.introduction.length + 1,
        total: registrationProgress.total,
      }}
      onBack={onBack}
      alternateAction={{
        prompt: t(($) => $.access.haveAccount),
        label: t(($) => $.welcome.signIn),
        onPress: onLogin,
      }}
    >
      <TextField
        ref={emailField}
        label={t(($) => $.access.email)}
        placeholder={t(($) => $.access.emailPlaceholder)}
        {...emailInput}
        autoComplete="email"
        onSubmitEditing={() => passwordField.current?.focus()}
        value={email}
        onChangeText={(value) => {
          setEmail(value);
          clearSubmissionNotice();
        }}
        error={submission === 'invalid' && invalidEmail ? t(($) => $.access.emailError) : undefined}
      />
      <Stack gap={spacing.xs}>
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
          onChangeText={(value) => {
            setPassword(value);
            clearSubmissionNotice();
          }}
          hint={t(($) => $.access.passwordRules)}
          error={
            submission === 'invalid' && invalidPassword
              ? t(($) => $.access.newPasswordError)
              : undefined
          }
        />
        {password.length > 0 && (
          <Text variant="secondary" tone="textSecondary">
            {t(($) => $.access.passwordCriteria, { met, total })}
            {'\n'}
            {t(($) => $.access.passwordAdvice)}
          </Text>
        )}
      </Stack>
      <DateField
        ref={birthField}
        label={t(($) => $.access.birthDate)}
        placeholder={t(($) => $.access.birthPlaceholder)}
        autoComplete="birthdate-full"
        returnKeyType="done"
        value={birthDate}
        onChangeText={(value) => {
          setBirthDate(value);
          clearSubmissionNotice();
        }}
        hint={t(($) => $.access.birthHint)}
        error={
          submission === 'invalid' && birthStatus !== 'valid'
            ? t(($) => (birthStatus === 'underage' ? $.access.underage : $.access.birthError))
            : undefined
        }
      />
      <View>
        <Inline gap={spacing.xs}>
          <Checkbox
            label={t(($) => $.access.accept)}
            accessibilityLabel={t(($) => $.access.acceptTerms)}
            checked={acceptedTerms}
            onChange={(checked) => {
              setAcceptedTerms(checked);
              clearSubmissionNotice();
            }}
          />
          <FormLink label={t(($) => $.access.terms)} disabled />
        </Inline>
        {submission === 'invalid' && !acceptedTerms && (
          <Text accessibilityLiveRegion="polite" variant="secondary" tone="errorText">
            {t(($) => $.access.termsError)}
          </Text>
        )}
      </View>
      {submission === 'unavailable' && (
        <Text accessibilityLiveRegion="polite" variant="secondary" tone="textSecondary">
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
