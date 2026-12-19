import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Keyboard } from 'react-native';
import {
  Button,
  Checkbox,
  PasswordField,
  radii,
  spacing,
  Text,
  useTheme,
} from '@bunny-talks/bunny-ui';
import { decodeFixedBase64Url } from '@bunny-talks/crypto-backup/base64url';
import { loginSchema } from '@bunny-talks/validation';
import { accessProgress } from '../../access/access-progress';
import { AccessFormScreen } from '../../access/AccessFormScreen';
import { reportAuthenticationFailure } from '../../auth/authentication';
import type { InitialBootstrapOutcome } from './initial-device-bootstrap-workflow';
import type { FirstDevicePhase } from './product-bootstrap';
import { openProductBootstrap, resumeProductDevice } from './product-bootstrap';

type Message = InitialBootstrapOutcome['status'] | 'unavailable';

export function FirstDeviceAccessScreen({
  onBack,
  phase,
  lifetime,
  deviceState,
  eligible,
  checkingSession,
  refreshAuthorization,
  continueToApp,
}: {
  onBack: () => void;
  phase: FirstDevicePhase;
  lifetime: AbortSignal;
  deviceState: 'pending' | 'authorized' | undefined;
  eligible: boolean;
  checkingSession: boolean;
  refreshAuthorization: () => Promise<void>;
  continueToApp: () => void;
}) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const current = 'draft' in phase ? phase.draft : undefined;
  const discovery = 'discovery' in phase ? phase.discovery : undefined;
  const [message, setMessage] = useState<Message>();
  const [busy, setBusy] = useState(false);
  const [password, setPassword] = useState('');
  const [recovery, setRecovery] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const [localIdentityVerified, setLocalIdentityVerified] = useState(false);
  const running = useRef(false);

  useEffect(() => {
    function clear() {
      setPassword('');
      setRecovery('');
      setConfirmed(false);
      setLocalIdentityVerified(false);
    }
    if (lifetime.aborted) clear();
    else lifetime.addEventListener('abort', clear, { once: true });
    return () => lifetime.removeEventListener('abort', clear);
  }, [lifetime]);

  async function run(work: (signal: AbortSignal) => Promise<void>) {
    if (running.current || lifetime.aborted || !deviceState || checkingSession) return;
    running.current = true;
    setBusy(true);
    setMessage(undefined);
    try {
      await work(lifetime);
    } catch {
      if (!lifetime.aborted) setMessage('unavailable');
    } finally {
      running.current = false;
      setBusy(false);
    }
  }

  async function presentOutcome(status: InitialBootstrapOutcome['status'], localOpened = false) {
    if (lifetime.aborted) return;
    setMessage(status);
    if (status === 'committed') {
      setLocalIdentityVerified(localOpened);
      if (deviceState !== 'authorized') await refreshAuthorization();
    }
  }

  function submitBackup() {
    run(async (signal) => {
      if (!confirmed || (!current && !discovery)) return;
      const key = current ? undefined : decodeFixedBase64Url(recovery, 32);
      if (!current && (!key || !loginSchema.shape.password.safeParse(password).success)) {
        key?.fill(0);
        setMessage('unavailable');
        return;
      }

      setPassword('');
      setRecovery('');
      setConfirmed(false);
      Keyboard.dismiss();
      const result = current
        ? await current.confirm()
        : await resumeProductDevice(discovery!.context, password, key!, signal);
      if (result) await presentOutcome(result.status, true);
    }).catch(reportAuthenticationFailure);
  }

  const terminal = message === 'committed' || message === 'rejected' || message === 'conflict';
  const recoveryCode = eligible && !lifetime.aborted ? current?.recoveryCode() : undefined;
  const showBackup = recoveryCode !== undefined;
  const resumeVault =
    eligible &&
    (message === undefined || message === 'unavailable') &&
    (discovery?.status === 'reserved-pending' || discovery?.status === 'ready-without-operation');
  const checkReceipt =
    !terminal &&
    (discovery?.status === 'operation-prepared-or-uncertain' ||
      discovery?.status === 'terminal-historical');
  const replay =
    !terminal &&
    message !== 'divergent' &&
    discovery?.status === 'operation-prepared-or-uncertain' &&
    discovery.replayOnThisSession;
  const disabled = busy || checkingSession || deviceState === undefined;
  const needsInspection = discovery && !checkReceipt && !terminal && !resumeVault && message;
  const backupStep = showBackup || resumeVault;

  return (
    <AccessFormScreen
      title={t(($) => (backupStep ? $.bootstrap.backupTitle : $.bootstrap.title))}
      illustration={backupStep ? 'backup' : 'vault'}
      onBack={onBack}
      progress={{ current: accessProgress.firstDevice, total: accessProgress.total }}
    >
      {deviceState ? (
        <>
          <Text>{t(($) => $.access.accountAuthenticated)}</Text>
          <Text>{t(($) => $.access.deviceState[deviceState])}</Text>
        </>
      ) : (
        <>
          <Text>{t(($) => $.access.loginStatus.validationRequired)}</Text>
          <Button
            variant="neutral"
            label={t(($) => $.access.checkSession)}
            busy={checkingSession}
            disabled={busy || checkingSession}
            onPress={() => {
              refreshAuthorization().catch(reportAuthenticationFailure);
            }}
          />
        </>
      )}
      {message && (
        <Text
          accessibilityLiveRegion="polite"
          variant="secondary"
          tone={message === 'unavailable' ? 'errorText' : 'textSecondary'}
        >
          {t(($) => $.bootstrap[message])}
        </Text>
      )}
      {message === 'committed' && (
        <Text>
          {t(($) =>
            localIdentityVerified
              ? $.bootstrap.localIdentityVerified
              : $.access.localIdentityUnverified,
          )}
        </Text>
      )}
      {message === 'committed' && deviceState === 'authorized' && (
        <Button
          variant="primary"
          label={t(($) => $.access.continue)}
          onPress={continueToApp}
          disabled={disabled}
        />
      )}
      {showBackup && (
        <>
          <Text align="center">{t(($) => $.bootstrap.backupInstructions)}</Text>
          <Text
            align="center"
            variant="emphasizedBody"
            style={{
              backgroundColor: colors.surface,
              borderRadius: radii.md,
              padding: spacing.md,
            }}
          >
            {recoveryCode}
          </Text>
        </>
      )}
      {(resumeVault || replay) && (
        <PasswordField
          label={t(($) => $.access.password)}
          showLabel={t(($) => $.access.showPassword)}
          hideLabel={t(($) => $.access.hidePassword)}
          autoComplete="current-password"
          editable={!disabled}
          value={password}
          onChangeText={setPassword}
        />
      )}
      {resumeVault && (
        <PasswordField
          label={t(($) => $.bootstrap.savedKey)}
          showLabel={t(($) => $.bootstrap.showKey)}
          hideLabel={t(($) => $.bootstrap.hideKey)}
          autoComplete="off"
          editable={!disabled}
          value={recovery}
          onChangeText={(text) => {
            setRecovery(text);
            setConfirmed(false);
          }}
        />
      )}
      {(showBackup || resumeVault) && (
        <>
          <Checkbox
            label={t(($) => $.bootstrap.confirmBackup)}
            checked={confirmed}
            disabled={disabled}
            onChange={setConfirmed}
          />
          <Button
            variant="primary"
            label={t(($) => $.bootstrap.activate)}
            disabled={disabled || !confirmed || (resumeVault && (!password || !recovery))}
            onPress={submitBackup}
          />
        </>
      )}
      {checkReceipt && (
        <Button
          variant="neutral"
          label={t(($) => $.bootstrap.checkReceipt)}
          disabled={disabled}
          onPress={() => {
            run(async (signal) => {
              const app = await openProductBootstrap();
              if (signal.aborted) return;
              const result = await app.recoverReceipt(discovery.context);
              await presentOutcome(result.status);
            }).catch(reportAuthenticationFailure);
          }}
        />
      )}
      {replay && (
        <Button
          variant="neutral"
          label={t(($) => $.bootstrap.replay)}
          disabled={disabled || !loginSchema.shape.password.safeParse(password).success}
          onPress={() => {
            const submitted = password;
            setPassword('');
            Keyboard.dismiss();
            run(async (signal) => {
              const app = await openProductBootstrap();
              if (signal.aborted) return;
              const result = await app.replayActivation({
                context: discovery.context,
                password: submitted,
                signal,
              });
              await presentOutcome(result.status);
            }).catch(reportAuthenticationFailure);
          }}
        />
      )}
      {busy && <Text accessibilityLiveRegion="polite">{t(($) => $.bootstrap.working)}</Text>}
      {((current && !showBackup) || needsInspection) && !busy && (
        <Button variant="neutral" label={t(($) => $.access.continue)} onPress={onBack} />
      )}
    </AccessFormScreen>
  );
}
