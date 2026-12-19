import { useFocusEffect } from 'expo-router';
import type { ComponentRef } from 'react';
import { useCallback, useRef, useState, useSyncExternalStore } from 'react';
import { useTranslation } from 'react-i18next';
import type { TextInput } from 'react-native';
import { Keyboard } from 'react-native';
import {
  Button,
  FormLink,
  Inline,
  PasswordField,
  spacing,
  Text,
  TextField,
} from '@bunny-talks/bunny-ui';
import {
  loginEmailSchema,
  registrationAgeStatus,
  registrationProofInputSchema,
  syntheticRegistrationTermsVersion,
} from '@bunny-talks/validation';
import { accessProgress } from '../access/access-progress';
import { AccessFormScreen } from '../access/AccessFormScreen';
import type { RegistrationOutcome } from '../auth/authentication';
import { reportAuthenticationFailure } from '../auth/authentication';
import { emailInput } from '../auth/email-input';
import { acceptsNewPassword, evaluateNewPassword } from '../auth/password-policy';
import {
  authentication,
  createSignupPasswordCheck,
  isAuthenticationForeground,
  qualificationRegistrationAvailable,
} from '../auth/product-authentication';
import { SignupDetails } from './SignupDetails';

const termsVersion = syntheticRegistrationTermsVersion;

type Message =
  | 'registrationExpired'
  | 'invalidVerification'
  | 'passwordCompromised'
  | 'passwordCheckUnavailable'
  | 'unavailable';

export function SignupScreen({
  onBack,
  onLogin,
}: {
  onBack: () => void;
  onLogin: (afterRegistration?: boolean) => void;
}) {
  const { t, i18n } = useTranslation();
  const emailField = useRef<ComponentRef<typeof TextInput>>(null);
  const passwordField = useRef<ComponentRef<typeof TextInput>>(null);
  const birthField = useRef<ComponentRef<typeof TextInput>>(null);
  const focusVersion = useRef(0);
  const proofVersion = useRef(0);
  const passwordVersion = useRef(0);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [birthInput, setBirthInput] = useState('');
  const [terms, setTerms] = useState<{ version: string; rejected?: true }>();
  const [fieldError, setFieldError] = useState<
    'email' | 'password' | 'underage' | 'birthError' | 'terms'
  >();
  const [detailsSubmitted, setDetailsSubmitted] = useState(false);
  const [editingAddress, setEditingAddress] = useState(false);
  const [token, setToken] = useState('');
  const [missingFor, setMissingFor] = useState<string>();
  const [receiptOnlyFor, setReceiptOnlyFor] = useState<string>();
  const [progress, setProgress] = useState<
    Extract<RegistrationOutcome, { status: 'accepted' }> | 'created'
  >();
  const [message, setMessage] = useState<Message>();
  const [passwordCheck] = useState(createSignupPasswordCheck);
  const clearProof = useCallback((value = '') => {
    proofVersion.current++;
    setToken(value);
    setMissingFor(undefined);
  }, []);
  const clearSecrets = useCallback(() => {
    passwordVersion.current++;
    passwordCheck.cancel();
    setPassword('');
    clearProof();
  }, [clearProof, passwordCheck]);
  useFocusEffect(
    useCallback(() => {
      const stop = authentication.observeSession(isAuthenticationForeground);
      return () => {
        stop();
        focusVersion.current++;
        clearSecrets();
        setMessage(undefined);
      };
    }, [clearSecrets]),
  );

  const { session, operation } = useSyncExternalStore(
    authentication.subscribe,
    authentication.getSnapshot,
  );
  const pending = session.status === 'registrationPending' ? session : undefined;
  const prepared = pending && pending.stage !== 'email-proof' ? pending : undefined;
  const verifying = pending && (prepared || !editingAddress);
  const phase = progress === 'created' ? 'created' : verifying ? 'verification' : 'details';
  const busy = operation !== undefined;
  const enabled = qualificationRegistrationAvailable && !busy;
  const canRequest =
    enabled && (session.status === 'signedOut' || pending?.stage === 'email-proof');
  const termsOutdated = terms?.rejected === true && terms.version === termsVersion;
  const receiptOnly =
    prepared &&
    (termsOutdated || prepared.stage === 'historical' || prepared.preparationId === receiptOnlyFor);
  const replayId =
    prepared && !receiptOnly && prepared.preparationId === missingFor ? missingFor : undefined;
  const verificationAction = replayId ? 'retryFinalization' : prepared ? 'receipt' : 'verify';
  const validProof = registrationProofInputSchema.safeParse({ token }).success;
  const verificationEnabled = enabled && validProof;
  const passwordWarning =
    message === 'passwordCompromised' || message === 'passwordCheckUnavailable';
  const acceptedTerms = terms?.rejected ? undefined : terms?.version;
  const showDetails =
    phase === 'details' || (phase === 'verification' && !prepared && !detailsSubmitted);
  const showPassword = phase !== 'created' && verificationAction !== 'receipt';
  const criteria = phase === 'details' && password ? evaluateNewPassword(password) : undefined;

  function apply(
    command: Promise<RegistrationOutcome | undefined>,
    { forProof = false, afterAbandon }: { forProof?: boolean; afterAbandon?: () => void } = {},
  ) {
    const focus = focusVersion.current;
    const proof = proofVersion.current;
    const passwordInputVersion = passwordVersion.current;
    command
      .then((result) => {
        if (!result || result.status === 'interrupted') return;
        const sameFocus = focus === focusVersion.current;
        const sameProof = proof === proofVersion.current;
        switch (result.status) {
          case 'accepted':
            setMessage(undefined);
            setProgress(result);
            break;
          case 'abandoned':
          case 'account-created':
          case 'expired':
            clearSecrets();
            setProgress(result.status === 'account-created' ? 'created' : undefined);
            setMessage(result.status === 'expired' ? 'registrationExpired' : undefined);
            if (result.status === 'expired') {
              break;
            }
            setBirthInput('');
            setTerms(undefined);
            setDetailsSubmitted(false);
            if (result.status === 'abandoned' && sameFocus) afterAbandon?.();
            break;
          case 'missing':
            if (sameProof) {
              setMissingFor(result.preparationId);
              setMessage(undefined);
            }
            break;
          case 'termsVersionOutdated':
            setMessage(undefined);
            setDetailsSubmitted(false);
            setTerms(prepared ? undefined : { version: termsVersion, rejected: true });
            if (prepared) setReceiptOnlyFor(prepared.preparationId);
            break;
          case 'passwordCompromised':
          case 'passwordCheckUnavailable':
            if (sameProof && passwordInputVersion === passwordVersion.current)
              setMessage(result.status);
            break;
          case 'invalidVerification':
          case 'unavailable':
            if (!sameFocus || (forProof && !sameProof)) break;
            if (result.status === 'invalidVerification') setMissingFor(undefined);
            setMessage(result.status);
            break;
        }
      })
      .catch(reportAuthenticationFailure);
  }

  function request(address: string) {
    clearProof();
    apply(
      authentication.requestRegistration({
        email: address,
        emailLanguage: i18n.resolvedLanguage === 'fr' ? 'fr' : 'en',
      }),
    );
  }

  function validateDetails() {
    const birthDate = birthInput.split('/').reverse().join('-');
    const age = registrationAgeStatus(birthDate, new Date().toISOString().slice(0, 10));
    if (age !== 'valid') {
      setFieldError(age === 'underage' ? 'underage' : 'birthError');
      if (showDetails) birthField.current?.focus();
      setDetailsSubmitted(false);
      return undefined;
    }
    if (acceptedTerms !== termsVersion) {
      setFieldError('terms');
      return undefined;
    }
    setFieldError(undefined);
    return birthDate;
  }

  function submitDetails() {
    if (!loginEmailSchema.safeParse(email).success) {
      setFieldError('email');
      emailField.current?.focus();
    } else if (!criteria?.valid) {
      setFieldError('password');
      passwordField.current?.focus();
    } else if (validateDetails()) {
      Keyboard.dismiss();
      setDetailsSubmitted(true);
      setEditingAddress(false);
      request(email);
    }
  }

  function finalize() {
    if (!verificationEnabled) return;
    if (!acceptsNewPassword(password)) {
      setFieldError('password');
      passwordField.current?.focus();
      return;
    }
    Keyboard.dismiss();
    setFieldError(undefined);
    if (replayId) {
      apply(authentication.retryRegistration({ token, password }, passwordCheck, replayId), {
        forProof: true,
      });
      return;
    }
    const birthDate = validateDetails();
    if (birthDate && acceptedTerms) {
      apply(
        authentication.completeRegistration(
          {
            token,
            password,
            birthDate,
            termsVersion: acceptedTerms,
          },
          passwordCheck,
        ),
        { forProof: true },
      );
    }
  }

  function readReceipt() {
    if (!verificationEnabled) return;
    Keyboard.dismiss();
    apply(authentication.checkRegistrationReceipt({ token }), { forProof: true });
  }

  function abandon(afterAbandon: () => void) {
    apply(authentication.abandonRegistration(), { afterAbandon });
  }

  const passwordInput = showPassword && (
    <PasswordField
      ref={passwordField}
      label={t(($) => $.access.password)}
      showLabel={t(($) => $.access.showPassword)}
      hideLabel={t(($) => $.access.hidePassword)}
      autoComplete="new-password"
      returnKeyType={showDetails ? 'next' : 'done'}
      submitBehavior={showDetails ? 'submit' : 'blurAndSubmit'}
      onSubmitEditing={showDetails ? () => birthField.current?.focus() : undefined}
      value={password}
      editable={!busy}
      onChangeText={(value) => {
        passwordVersion.current++;
        passwordCheck.cancel();
        if (passwordWarning) setMessage(undefined);
        if (fieldError === 'password') setFieldError(undefined);
        setPassword(value);
      }}
      hint={t(($) => $.access.passwordRules)}
      error={fieldError === 'password' ? t(($) => $.access.newPasswordError) : undefined}
    />
  );
  const details = showDetails && (
    <SignupDetails
      t={t}
      birthField={birthField}
      birthInput={birthInput}
      onBirthChange={(value) => {
        if (fieldError === 'birthError' || fieldError === 'underage') setFieldError(undefined);
        setBirthInput(value);
      }}
      birthError={fieldError === 'birthError' || fieldError === 'underage' ? fieldError : undefined}
      accepted={acceptedTerms === termsVersion}
      onAccept={(accepted) => {
        if (fieldError === 'terms') setFieldError(undefined);
        setTerms(accepted ? { version: termsVersion } : undefined);
      }}
      showTermsError={fieldError === 'terms' && !termsOutdated}
      enabled={canRequest && !termsOutdated}
      busy={busy || !qualificationRegistrationAvailable}
    />
  );

  return (
    <AccessFormScreen
      illustration={phase === 'details' ? 'registration' : 'verification'}
      title={t(($) =>
        phase === 'created'
          ? $.registration.created
          : phase === 'verification'
            ? $.registration.verifyTitle
            : $.access.signupTitle,
      )}
      progress={{
        current: phase === 'details' ? accessProgress.details : accessProgress.verification,
        total: accessProgress.total,
      }}
      onBack={onBack}
      alternateAction={
        prepared || busy
          ? undefined
          : {
              prompt: phase === 'created' ? undefined : t(($) => $.access.haveAccount),
              label: t(($) => $.welcome.signIn),
              onPress: () => (pending ? abandon(() => onLogin()) : onLogin(phase === 'created')),
            }
      }
    >
      {qualificationRegistrationAvailable && (
        <Text variant="secondary" tone="textSecondary">
          {t(($) => $.registration.syntheticNotice)}
        </Text>
      )}
      {message && (
        <Text accessibilityLiveRegion="polite" tone="errorText">
          {t(($) => $.registration[message])}
        </Text>
      )}
      {termsOutdated && !prepared && phase !== 'created' && (
        <Text accessibilityLiveRegion="polite" tone="errorText">
          {t(($) => $.registration.termsVersionOutdated)}
        </Text>
      )}
      {phase === 'created' ? (
        <Text accessibilityLiveRegion="polite">{t(($) => $.registration.createdDescription)}</Text>
      ) : phase === 'verification' ? (
        <>
          {!prepared && (
            <>
              <Text align="center">
                {t(($) =>
                  progress && progress !== 'created' && progress.email === pending?.email
                    ? $.registration.requestAccepted
                    : $.registration.awaitingProof,
                )}
              </Text>
              <Text align="center" variant="emphasizedBody">
                {pending?.email}
              </Text>
            </>
          )}
          {receiptOnly ? (
            <Text accessibilityLiveRegion="polite">
              {t(($) => $.registration.registrationReceiptOnly)}
            </Text>
          ) : replayId ? (
            <Text accessibilityLiveRegion="polite">
              {t(($) => $.registration.registrationReceiptMissing)}
            </Text>
          ) : null}
          <TextField
            label={t(($) => $.registration.proof)}
            hint={t(($) => $.registration.proofHint)}
            error={token && !validProof ? t(($) => $.registration.invalidVerification) : undefined}
            value={token}
            onChangeText={(value) => {
              clearProof(value);
              if (passwordWarning || message === 'invalidVerification' || message === 'unavailable')
                setMessage(undefined);
            }}
            editable={!busy}
            autoCapitalize="none"
            autoCorrect={false}
            secureTextEntry
          />
          {passwordInput}
          {details}
          <Button
            variant="primary"
            label={t(($) => $.registration[verificationAction])}
            endIcon="arrowRight"
            busy={busy}
            disabled={
              !verificationEnabled ||
              (verificationAction === 'verify' && termsOutdated) ||
              (verificationAction !== 'receipt' && passwordWarning)
            }
            onPress={verificationAction === 'receipt' ? readReceipt : finalize}
          />
          {verificationAction === 'retryFinalization' && (
            <Button
              variant="neutral"
              label={t(($) => $.registration.receipt)}
              disabled={!verificationEnabled}
              onPress={readReceipt}
            />
          )}
          {verificationAction !== 'receipt' && passwordWarning && (
            <>
              <Button
                variant="neutral"
                label={t(($) => $.registration.continueAfterWarning)}
                disabled={!verificationEnabled}
                onPress={() => {
                  if (passwordCheck.confirm(password)) {
                    setMessage(undefined);
                    finalize();
                  }
                }}
              />
              {message === 'passwordCheckUnavailable' && (
                <Button
                  variant="neutral"
                  label={t(($) => $.registration.retryPasswordCheck)}
                  disabled={!verificationEnabled}
                  onPress={() => {
                    passwordCheck.cancel();
                    setMessage(undefined);
                    finalize();
                  }}
                />
              )}
            </>
          )}
          {!prepared && canRequest && pending && (
            <Inline gap={spacing.xs} centered>
              <FormLink
                label={t(($) => $.registration.resend)}
                onPress={() => request(pending.email)}
              />
              <FormLink
                label={t(($) => $.registration.changeEmail)}
                onPress={() => {
                  setEmail(pending.email);
                  setEditingAddress(true);
                  clearProof();
                  setMessage(undefined);
                }}
              />
              <FormLink label={t(($) => $.registration.abandon)} onPress={() => abandon(onBack)} />
            </Inline>
          )}
        </>
      ) : (
        <>
          <TextField
            ref={emailField}
            label={t(($) => $.access.email)}
            placeholder={t(($) => $.access.emailPlaceholder)}
            {...emailInput}
            autoComplete="email"
            onSubmitEditing={() => passwordField.current?.focus()}
            value={email}
            editable={!busy}
            onChangeText={(value) => {
              if (fieldError === 'email') setFieldError(undefined);
              setEmail(value);
            }}
            error={fieldError === 'email' ? t(($) => $.access.emailError) : undefined}
          />
          {passwordInput}
          {password.length > 0 && criteria && (
            <Text variant="secondary" tone="textSecondary">
              {t(($) => $.access.passwordCriteria, { met: criteria.met, total: criteria.total })}
              {'\n'}
              {t(($) => $.access.passwordAdvice)}
            </Text>
          )}
          {details}
          {qualificationRegistrationAvailable && session.status === 'unverified' && !busy && (
            <Button
              variant="neutral"
              label={t(($) => $.access.checkSession)}
              onPress={() => authentication.check().catch(reportAuthenticationFailure)}
            />
          )}
          {!qualificationRegistrationAvailable && (
            <Text variant="secondary">{t(($) => $.access.signupUnavailable)}</Text>
          )}
          <Button
            variant="primary"
            label={t(($) => $.access.continue)}
            endIcon="arrowRight"
            busy={busy}
            disabled={!canRequest || termsOutdated}
            onPress={submitDetails}
          />
        </>
      )}
    </AccessFormScreen>
  );
}
