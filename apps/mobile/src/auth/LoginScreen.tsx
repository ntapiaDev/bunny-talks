import type { ComponentRef } from 'react';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { TextInput } from 'react-native';
import { Keyboard, StyleSheet, View } from 'react-native';
import { Button, FormLink, PasswordField, Text, TextField } from '@bunny-talks/bunny-ui';
import type { LoginInput } from '@bunny-talks/validation';
import { loginEmailSchema, loginSchema } from '@bunny-talks/validation';
import { accessProgress } from '../access/access-progress';
import { AccessFormScreen } from '../access/AccessFormScreen';
import { acceptsCredentials, reportAuthenticationFailure } from './authentication';
import { emailInput } from './email-input';
import type { authentication as productAuthentication } from './product-authentication';

export function LoginScreen({
  onBack,
  onSignup,
  onboarding = false,
  onSignIn,
  inspectDevice,
  continueToApp,
  busy = false,
  authentication,
  snapshot,
  lifetime,
  deviceNotice,
}: {
  onBack: () => void;
  onSignup: () => void;
  onboarding?: boolean;
  onSignIn: (input: LoginInput) => Promise<unknown>;
  inspectDevice?: () => void;
  continueToApp?: () => void;
  busy?: boolean;
  snapshot: ReturnType<typeof productAuthentication.getSnapshot>;
  authentication: Pick<
    typeof productAuthentication,
    'check' | 'retryRenewal' | 'finishLogout' | 'abandonRegistration' | 'clearCredentialNotice'
  >;
  lifetime: AbortSignal | undefined;
  deviceNotice?:
    'freshRequired' | 'ineligible' | 'localIdentityMissing' | 'unavailable' | undefined;
}) {
  const { t } = useTranslation();
  const emailField = useRef<ComponentRef<typeof TextInput>>(null);
  const passwordField = useRef<ComponentRef<typeof TextInput>>(null);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  useEffect(() => {
    if (!lifetime) return;
    const clear = () => setPassword('');
    if (lifetime.aborted) clear();
    else lifetime.addEventListener('abort', clear, { once: true });
    return () => lifetime.removeEventListener('abort', clear);
  }, [lifetime]);
  const [showErrors, setShowErrors] = useState(false);

  const { session, operation, notice } = snapshot;
  const { status } = session;
  const acceptsInput =
    acceptsCredentials(session) ||
    (session.status === 'active' && session.firstDeviceBootstrapEligible);
  const canSubmit =
    acceptsInput && operation === undefined && !busy && Boolean(lifetime && !lifetime.aborted);
  const showForm = acceptsInput || status === 'disabled';
  const firstDevice =
    onboarding || (session.status === 'active' && session.firstDeviceBootstrapEligible);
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
      onSignIn({ email, password }).catch(reportAuthenticationFailure);
      setPassword('');
    }
  }

  return (
    <AccessFormScreen
      illustration={firstDevice ? 'vault' : 'login'}
      title={t(($) => (firstDevice ? $.bootstrap.title : $.access.loginTitle))}
      onBack={onBack}
      {...(firstDevice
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
      {firstDevice && acceptsInput && (
        <Text align="center">{t(($) => $.bootstrap.introduction)}</Text>
      )}
      {deviceNotice && (
        <Text accessibilityLiveRegion="polite">{t(($) => $.bootstrap[deviceNotice])}</Text>
      )}
      {message && (
        <Text accessibilityLiveRegion="polite" variant="secondary" tone="textSecondary">
          {message}
        </Text>
      )}
      {status === 'registrationPending' && session.stage === 'email-proof' && (
        <Button
          variant="neutral"
          label={t(($) => $.registration.leaveToSignIn)}
          disabled={operation !== undefined || busy}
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
      {inspectDevice && status === 'active' && (
        <Button
          variant="neutral"
          label={t(($) => $.bootstrap.inspect)}
          disabled={operation !== undefined || busy}
          onPress={inspectDevice}
        />
      )}
      {continueToApp && (
        <Button
          variant="primary"
          label={t(($) => $.access.continue)}
          busy={busy}
          disabled={operation !== undefined || busy}
          onPress={continueToApp}
        />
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
          disabled={operation !== undefined || busy}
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
          disabled={operation !== undefined || busy}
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
