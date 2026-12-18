import type { ComponentRef } from 'react';
import { useRef, useState, useSyncExternalStore } from 'react';
import { useTranslation } from 'react-i18next';
import type { TextInput } from 'react-native';
import { Keyboard, StyleSheet, View } from 'react-native';
import { Button, FormLink, PasswordField, Text, TextField } from '@bunny-talks/bunny-ui';
import { loginEmailSchema, loginSchema } from '@bunny-talks/validation';
import { accessProgress } from './access-progress';
import { AccessFormScreen } from './AccessFormScreen';
import { acceptsCredentials, reportAuthenticationFailure } from './authentication';
import { emailInput } from './email-input';
import { authentication } from './product-authentication';

export function LoginScreen({
  onBack,
  onSignup,
  onboarding = false,
}: {
  onBack: () => void;
  onSignup: () => void;
  onboarding?: boolean;
}) {
  const { t } = useTranslation();
  const emailField = useRef<ComponentRef<typeof TextInput>>(null);
  const passwordField = useRef<ComponentRef<typeof TextInput>>(null);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showErrors, setShowErrors] = useState(false);

  const snapshot = useSyncExternalStore(authentication.subscribe, authentication.getSnapshot);
  const { session, operation, notice } = snapshot;
  const { status } = session;
  const acceptsInput = acceptsCredentials(session);
  const canSubmit = acceptsInput && operation === undefined;
  const showForm = acceptsInput || status === 'disabled';
  const invalidEmail = !loginEmailSchema.safeParse(email).success;
  const invalidPassword = !loginSchema.shape.password.safeParse(password).success;
  const confirmation =
    status === 'renewalPending'
      ? { label: t(($) => $.access.retryRenewal), press: authentication.retryRenewal }
      : status === 'logoutPending'
        ? { label: t(($) => $.access.finishLogout), press: authentication.finishLogout }
        : undefined;
  const canCheck =
    status === 'validationRequired' ||
    status === 'loginPending' ||
    status === 'unverified' ||
    (status === 'active' && session.deviceState === 'pending');
  const message = notice
    ? t(($) => $.access.loginNotice[notice])
    : status === 'registrationPending'
      ? t(
          ($) =>
            $.access.registrationStatus[
              session.stage === 'email-proof' ? 'email-proof' : 'completion'
            ],
        )
      : status === 'active' || status === 'signedOut'
        ? undefined
        : t(($) => $.access.loginStatus[status]);

  function submit() {
    if (!canSubmit) return;
    setShowErrors(invalidEmail || invalidPassword);
    if (invalidEmail) emailField.current?.focus();
    else if (invalidPassword) passwordField.current?.focus();
    else {
      Keyboard.dismiss();
      authentication.login({ email, password }).catch(reportAuthenticationFailure);
      setPassword('');
    }
  }

  return (
    <AccessFormScreen
      illustration="login"
      title={t(($) => $.access.loginTitle)}
      onBack={onBack}
      {...(onboarding
        ? {
            progress: {
              current: accessProgress.firstDevice,
              total: accessProgress.total,
            },
          }
        : {})}
      alternateAction={
        status === 'signedOut' || status === 'disabled'
          ? {
              prompt: t(($) => $.access.noAccount),
              label: t(($) => $.access.signupTitle),
              onPress: onSignup,
            }
          : status === 'registrationPending'
            ? {
                label: t(($) => $.registration.resume),
                onPress: onSignup,
              }
            : undefined
      }
    >
      {message && (
        <Text accessibilityLiveRegion="polite" variant="secondary" tone="textSecondary">
          {message}
        </Text>
      )}
      {status === 'registrationPending' && session.stage === 'email-proof' && (
        <Button
          variant="neutral"
          label={t(($) => $.registration.leaveToSignIn)}
          disabled={operation !== undefined}
          onPress={() => {
            authentication.abandonRegistration().catch(reportAuthenticationFailure);
          }}
        />
      )}
      {status === 'active' && (
        <>
          <Text accessibilityLiveRegion="polite">{t(($) => $.access.accountAuthenticated)}</Text>
          <Text>{t(($) => $.access.deviceState[session.deviceState])}</Text>
          <Text tone="textSecondary">{t(($) => $.access.localIdentityUnverified)}</Text>
        </>
      )}
      {showForm && (
        <>
          <TextField
            ref={emailField}
            label={t(($) => $.access.email)}
            placeholder={t(($) => $.access.emailPlaceholder)}
            {...emailInput}
            autoComplete="username"
            onSubmitEditing={() => passwordField.current?.focus()}
            value={email}
            editable={canSubmit}
            onChangeText={(value) => {
              setEmail(value);
              authentication.clearCredentialNotice();
            }}
            error={showErrors && invalidEmail ? t(($) => $.access.emailError) : undefined}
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
              editable={canSubmit}
              onChangeText={(value) => {
                setPassword(value);
                authentication.clearCredentialNotice();
              }}
              error={showErrors && invalidPassword ? t(($) => $.access.passwordError) : undefined}
            />
            <View style={styles.reset}>
              <FormLink label={t(($) => $.access.forgotPassword)} disabled />
            </View>
          </View>
          <Button
            variant="primary"
            label={
              operation === 'login' ? t(($) => $.access.signingIn) : t(($) => $.welcome.signIn)
            }
            endIcon="arrowRight"
            busy={operation === 'login'}
            disabled={!canSubmit}
            onPress={submit}
          />
        </>
      )}
      {confirmation && (
        <Button
          variant="primary"
          label={confirmation.label}
          busy={operation === 'retryRenewal' || operation === 'finishLogout'}
          disabled={operation !== undefined}
          onPress={() => {
            confirmation.press().catch(reportAuthenticationFailure);
          }}
        />
      )}
      {canCheck && (
        <Button
          variant="neutral"
          label={t(($) =>
            operation === 'check' ? $.access.checkingSession : $.access.checkSession,
          )}
          busy={operation === 'check'}
          disabled={operation !== undefined}
          onPress={() => {
            authentication.check().catch(reportAuthenticationFailure);
          }}
        />
      )}
    </AccessFormScreen>
  );
}

const styles = StyleSheet.create({
  reset: { alignSelf: 'flex-end' },
});
