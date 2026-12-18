import { bytesToHex, hexToBytes } from '@noble/hashes/utils.js';
import type { ReactNode } from 'react';
import { useCallback, useEffect, useReducer, useRef, useState } from 'react';
import { AppState, Button, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { generateVaultId } from '@bunny-talks/crypto-backup';
import { expoCryptographicRandomSource } from '../../../src/shared/crypto/random-provider';
import { validBootstrapVaultId } from '../../../src/vault/bootstrap/bootstrap-store-context';
import type {
  InitialDeviceProgress,
  InitialDeviceProgressObserver,
  LocalBootstrapDiscovery,
} from '../../../src/vault/bootstrap/initial-device-application';
import {
  codeOf,
  failureLabel,
  storeCloseFailure,
} from '../../initialization/initial-device-qualification-diagnostics';
import {
  initialDeviceQualificationHost,
  qualificationRegistrationDetails,
} from '../../initialization/initial-device-qualification-host';
import { recoveryConfirmation } from '../../initialization/initial-device-qualification-runtime';
import type { DiagnosticEntry } from '../crypto/diagnostic-entry';
import {
  initialDeviceQualificationReducer,
  initialDeviceQualificationState,
} from './initial-device-qualification-state';

function bytesFromHex(value: string): Uint8Array | undefined {
  if (!/^(?:[0-9a-fA-F]{2}){32}$/.test(value)) return undefined;
  return hexToBytes(value);
}

function outcomeLabel(value: unknown): string {
  if (!value || typeof value !== 'object' || !('status' in value)) return 'Résultat reçu';
  const result = value as { status: string; source?: string; code?: string };
  return [result.status, result.source, result.code].filter(Boolean).join(' · ');
}

function discoveryLabel(status: LocalBootstrapDiscovery['status']): string {
  switch (status) {
    case 'none':
      return 'Aucun contexte local observé';
    case 'reserved-pending':
      return 'Initialisation interrompue';
    case 'ready-without-operation':
      return 'Prêt sans opération';
    case 'operation-prepared-or-uncertain':
      return 'Opération préparée ou incertaine';
    case 'terminal-historical':
      return 'Résultat terminal historique';
    case 'partial':
      return 'État local partiel';
    case 'divergent':
      return 'État local divergent';
    case 'unavailable':
      return 'État local indisponible';
  }
}

function Section(props: { title: string; children: ReactNode }) {
  return (
    <View style={styles.section}>
      <Text style={styles.heading}>{props.title}</Text>
      {props.children}
    </View>
  );
}

export default function InitialDeviceQualificationApp(props: {
  readonly isActivePanel: () => boolean;
  readonly runHttpsDiagnostic: (
    report: (entry: DiagnosticEntry) => void,
    signal: AbortSignal,
  ) => Promise<void>;
}) {
  const host = initialDeviceQualificationHost;
  const { application } = host;
  const [form, dispatch] = useReducer(
    initialDeviceQualificationReducer,
    initialDeviceQualificationState,
  );
  const [result, setResult] = useState('Aucune action exécutée');
  const [passwordWarning, setPasswordWarning] = useState<'compromised' | 'unavailable'>();
  const [httpsEntries, setHttpsEntries] = useState<DiagnosticEntry[]>([]);
  const [controlResult, setControlResult] = useState('Aucune commande de cycle de vie exécutée');
  const [stopResult, setStopResult] = useState('Arrêt non demandé');
  const [confirming, setConfirming] = useState(false);
  const activeConfirmation = useRef<((value: boolean) => void) | undefined>(undefined);
  const mounted = useRef(false);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      void host.cancelHttpsDiagnostic();
    };
  }, [host]);

  const finishConfirmation = useCallback((confirmed: boolean) => {
    const finish = activeConfirmation.current;
    if (!finish) return;
    activeConfirmation.current = undefined;
    setConfirming(false);
    finish(confirmed);
  }, []);

  useEffect(() => {
    const release = host.registerConfirmationPresenter((input) => {
      const { signal } = input;
      if (signal.aborted) return Promise.resolve(null);
      return new Promise((resolve) => {
        const settle = (confirmed: boolean) => {
          signal.removeEventListener('abort', cancel);
          resolve(confirmed ? recoveryConfirmation(input) : null);
        };
        const cancel = () => finishConfirmation(false);
        activeConfirmation.current = settle;
        signal.addEventListener('abort', cancel, { once: true });
        setConfirming(true);
      });
    });
    return () => {
      finishConfirmation(false);
      release();
    };
  }, [finishConfirmation]);

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      if (state !== 'active') {
        application?.discardSensitiveInput();
        setPasswordWarning(undefined);
        dispatch({ type: 'clear-secrets' });
      }
    });
    if (AppState.currentState !== 'active') dispatch({ type: 'clear-secrets' });
    return () => {
      subscription.remove();
      application?.discardSensitiveInput();
    };
  }, [application]);

  const act = useCallback(
    async <T,>(
      label: string,
      work: (observe: InitialDeviceProgressObserver) => Promise<T>,
      after?: (value: T) => void,
      requiresApplication = true,
    ) => {
      if (
        !props.isActivePanel() ||
        (requiresApplication && !application) ||
        !host.beginAction(label)
      )
        return;
      setResult(`${label}…`);
      let progress: InitialDeviceProgress | undefined;
      try {
        const value = await work((observed) => {
          progress = observed;
        });
        after?.(value);
        setResult(`${label} : ${outcomeLabel(value)}`);
      } catch (error) {
        if (label === 'Validation de session') {
          dispatch({ type: 'session-validation-failed' });
        }
        const code = codeOf(error);
        if (code === storeCloseFailure) {
          host.markCloseUncertain();
          dispatch({ type: 'clear-secrets' });
        }
        setResult(`${label} : ${failureLabel(code, progress)}`);
      } finally {
        if (
          label === 'Initialisation' ||
          label === 'Reprise mot de passe' ||
          label === 'Reprise récupération' ||
          label === 'Activation' ||
          label === 'Rejeu'
        ) {
          dispatch({ type: 'password', value: '' });
        }
        host.finishAction(label);
      }
    },
    [application, host, props],
  );

  const disableLocalActions = host.operationInProgress || host.stopped || host.closeUncertain;
  const disableActions = disableLocalActions || !application;
  const finalizeRegistration = (retry?: { readonly confirmed: true }) =>
    act(
      retry ? 'Réémission de la finalisation' : 'Finalisation',
      () => {
        const input = { token: form.verificationToken, password: form.password };
        return retry
          ? application!.retryEmailVerification(input)
          : application!.completeEmailVerification({
              ...input,
              ...qualificationRegistrationDetails,
            });
      },
      (value) => {
        if (value.status === 'account-created') dispatch({ type: 'registration-completed' });
      },
    );
  const runHttpsCheck = async () => {
    if (!mounted.current || !props.isActivePanel()) return;
    const diagnostic = host.runHttpsDiagnostic((signal) =>
      props.runHttpsDiagnostic(
        (entry) => setHttpsEntries((current) => [...current, entry]),
        signal,
      ),
    );
    if (!diagnostic) return;
    setHttpsEntries([]);
    try {
      await diagnostic;
    } catch {
      if (mounted.current) {
        setHttpsEntries([{ label: 'Diagnostic HTTPS indisponible', status: 'fail' }]);
      }
    }
  };
  const context =
    form.account && form.device && validBootstrapVaultId(form.vaultId)
      ? { account: form.account, device: form.device, vaultId: form.vaultId }
      : undefined;

  const initialize = (mode: 'create' | 'resume-password' | 'resume-recovery', label: string) => {
    if (!context) return;
    void act(label, async (observe) => {
      const recoveryKey = mode === 'resume-password' ? undefined : bytesFromHex(form.recoveryKey);
      if (mode !== 'resume-password' && !recoveryKey) {
        throw Object.assign(new Error(), { code: 'QUALIFICATION_RECOVERY_KEY_REQUIRED' });
      }
      const operation = application!.initializeLocal(
        mode === 'resume-password'
          ? { context, mode, password: form.password }
          : { context, mode, recoveryKey: recoveryKey! },
        observe,
      );
      if (mode === 'resume-recovery' || (mode === 'create' && !form.generatedKeyVisible)) {
        dispatch({ type: 'clear-recovery-key' });
      }
      return operation;
    });
  };

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <Text style={styles.title}>Qualification d’initialisation du premier appareil</Text>
      <Text style={styles.notice}>
        Runtime Android de développement. Les opérations réseau restent indisponibles sans une
        origine HTTPS expérimentale explicitement configurée. N’utilisez que des comptes
        synthétiques.
      </Text>
      <Button
        disabled={disableLocalActions}
        title="Vérifier l’origine HTTPS"
        onPress={() => void runHttpsCheck()}
      />
      {httpsEntries.map((entry, index) => (
        <Text key={`${entry.label}-${index}`} style={styles.result}>
          {entry.status === 'pass' ? 'OK' : entry.status === 'info' ? 'À corroborer' : 'Échec'} :{' '}
          {entry.label}
        </Text>
      ))}
      <Text accessibilityRole="summary" style={styles.result}>
        {result}
      </Text>
      <Text style={styles.result}>
        {host.stopped || host.closeUncertain
          ? 'Parcours définitivement indisponible pour ce runtime'
          : application
            ? 'Transport HTTPS métier configuré'
            : 'Réseau indisponible : configuration HTTPS expérimentale absente ou invalide'}
      </Text>

      <Section title="Demande et finalisation d’inscription">
        <TextInput
          autoCapitalize="none"
          keyboardType="email-address"
          onChangeText={(value) => dispatch({ type: 'email', value })}
          placeholder="E-mail synthétique"
          style={styles.input}
          value={form.email}
        />
        <Button
          disabled={disableActions}
          title="Demander la vérification e-mail"
          onPress={() =>
            void act('Demande e-mail', () =>
              application!.requestEmailVerification({ email: form.email }),
            )
          }
        />
        <TextInput
          autoCapitalize="none"
          onChangeText={(value) => dispatch({ type: 'verification-token', value })}
          placeholder="Jeton de vérification (masqué)"
          editable={!disableActions}
          secureTextEntry
          style={styles.input}
          value={form.verificationToken}
        />
        <TextInput
          onChangeText={(value) => {
            application?.cancelPasswordCheck();
            setPasswordWarning(undefined);
            dispatch({ type: 'password', value });
          }}
          placeholder="Mot de passe synthétique"
          editable={!disableActions}
          secureTextEntry
          style={styles.input}
          value={form.password}
        />
        <Button
          disabled={disableActions}
          title="Vérifier cette saisie"
          onPress={() =>
            void act('Vérification du nouveau mot de passe', async () => {
              application!.cancelPasswordCheck();
              const status = await application!.checkNewPassword(form.password);
              setPasswordWarning(
                status === 'compromised' || status === 'unavailable' ? status : undefined,
              );
              return { status };
            })
          }
        />
        {passwordWarning && (
          <>
            <Text>
              {passwordWarning === 'compromised'
                ? 'Mot de passe compromis.'
                : 'Vérification indisponible.'}
            </Text>
            <Button
              disabled={disableActions}
              title="Continuer avec cette saisie"
              onPress={() => {
                if (application!.confirmNewPassword(form.password)) setPasswordWarning(undefined);
              }}
            />
          </>
        )}
        <Button
          disabled={disableActions}
          title="Finaliser l’inscription"
          onPress={() => void finalizeRegistration()}
        />
        <Button
          disabled={disableActions}
          title="Lire le reçu d’inscription"
          onPress={() =>
            void act(
              'Reçu d’inscription',
              () => application!.readEmailVerificationReceipt(form.verificationToken),
              (value) => {
                if (value.status === 'account-created')
                  dispatch({ type: 'registration-completed' });
              },
            )
          }
        />
        <Button
          disabled={disableActions}
          title="Réémettre la tentative avec le même mot de passe"
          onPress={() => void finalizeRegistration({ confirmed: true })}
        />
      </Section>

      <Section title="Connexion et session">
        <Button
          disabled={disableActions}
          title="Connexion"
          onPress={() =>
            void act(
              'Connexion',
              () => application!.login({ email: form.email, password: form.password }),
              (value) => dispatch({ type: 'login-result', value }),
            )
          }
        />
        <Button
          disabled={disableActions}
          testID="validate-session"
          title="Valider la session originale"
          onPress={() =>
            void act(
              'Validation de session',
              (observe) => application!.validateOriginalSession(observe),
              (value) => dispatch({ type: 'session-validation-result', value }),
            )
          }
        />
        <Text testID="session-status" style={styles.result}>
          Dernier état de session observé : {form.sessionStatus}
        </Text>
      </Section>

      <Section title="Découverte locale">
        <Button
          disabled={disableActions}
          testID="discover-local-context"
          title="Découvrir l’état local"
          onPress={() =>
            void act(
              'Découverte',
              () => application!.discoverLocalContext(),
              (value) => dispatch({ type: 'discovery-result', value }),
            )
          }
        />
        <Text style={styles.result}>
          {form.discoveryStatus ? discoveryLabel(form.discoveryStatus) : 'Découverte non exécutée'}
        </Text>
      </Section>

      <Section title="Initialisation ou reprise locale">
        <Button
          disabled={disableLocalActions}
          title="Générer un identifiant de coffre synthétique"
          onPress={() =>
            void act(
              'Identifiant de coffre',
              () => generateVaultId(expoCryptographicRandomSource),
              (value) => dispatch({ type: 'vault-id', value }),
              false,
            )
          }
        />
        <Text style={styles.notice}>
          Identifiant transmis uniquement à la création et aux reprises. Modifier ce champ ne change
          pas la tentative déjà ouverte. Format : 16 octets aléatoires encodés en base64url sans
          padding (22 caractères).
        </Text>
        <TextInput
          autoCapitalize="none"
          onChangeText={(value) => dispatch({ type: 'vault-id', value })}
          testID="vault-id"
          placeholder="Identifiant de coffre synthétique"
          style={styles.input}
          value={form.vaultId}
        />
        <TextInput
          onChangeText={(value) => dispatch({ type: 'password', value })}
          placeholder="Mot de passe du coffre synthétique"
          editable={!disableActions}
          secureTextEntry
          style={styles.input}
          value={form.password}
        />
        <Button
          disabled={disableActions}
          title="Générer une clé de récupération synthétique"
          onPress={() => {
            if (!application || host.operationInProgress || host.stopped || host.closeUncertain)
              return;
            const bytes = new Uint8Array(32);
            try {
              globalThis.crypto.getRandomValues(bytes);
              dispatch({ type: 'recovery-key-generated', value: bytesToHex(bytes) });
              setResult(
                'Clé générée avec le CSPRNG Expo. Elle est visible temporairement ci-dessous.',
              );
            } catch {
              setResult('Génération de clé indisponible : le CSPRNG Expo a échoué.');
            } finally {
              bytes.fill(0);
            }
          }}
        />
        {form.generatedKeyVisible ? (
          <>
            <Text selectable style={styles.key}>
              {form.recoveryKey}
            </Text>
            <Text style={styles.notice}>
              Notez cette clé hors de l’application. Effacer l’affichage ne garantit pas
              l’effacement de toutes les copies de chaîne en mémoire. Elle sera aussi masquée si
              l’application passe en arrière-plan.
            </Text>
            <Button
              disabled={host.stopped}
              title="J’ai sauvegardé cette clé indépendamment — effacer l’affichage"
              onPress={() => dispatch({ type: 'clear-recovery-key' })}
            />
          </>
        ) : null}
        <TextInput
          autoCapitalize="none"
          onChangeText={(value) => dispatch({ type: 'recovery-key-input', value })}
          testID="recovery-key"
          placeholder="Clé de récupération hexadécimale (64 caractères)"
          editable={!disableActions}
          secureTextEntry
          style={styles.input}
          value={form.generatedKeyVisible ? '' : form.recoveryKey}
        />
        <Button
          disabled={disableActions || !context}
          testID="initialize-local"
          title="Créer et initialiser le coffre"
          onPress={() => initialize('create', 'Initialisation')}
        />
        <Button
          disabled={disableActions || !context}
          title="Reprendre avec le mot de passe"
          onPress={() => initialize('resume-password', 'Reprise mot de passe')}
        />
        <Button
          disabled={disableActions || !context}
          title="Reprendre avec la clé de récupération"
          onPress={() => initialize('resume-recovery', 'Reprise récupération')}
        />
        <Button
          disabled={!application || host.stopped || host.closeUncertain || host.abandoning}
          title="Abandonner la tentative locale (attend la résolution en cours)"
          onPress={async () => {
            if (!props.isActivePanel() || !application || !host.beginAbandon()) return;
            setControlResult('Abandon demandé. Attente de la tentative engagée.');
            dispatch({ type: 'clear-secrets' });
            try {
              const diagnostic = host.cancelHttpsDiagnostic();
              if (diagnostic) {
                await diagnostic;
                if (host.stopped) {
                  setControlResult('Arrêt demandé pendant l’abandon.');
                  return;
                }
              }
              await application.abandonLocalAttempt();
              setControlResult('Abandon terminé.');
            } catch (error) {
              host.markCloseUncertain();
              setControlResult(`Abandon incertain : ${codeOf(error)}`);
            } finally {
              host.finishAbandon();
            }
          }}
        />
      </Section>

      <Section title="Activation, reçu et rejeu explicites">
        <TextInput
          onChangeText={(value) => dispatch({ type: 'password', value })}
          testID="activation-password"
          placeholder="Mot de passe pour la reprise ou le rejeu"
          editable={!disableActions}
          secureTextEntry
          style={styles.input}
          value={form.password}
        />
        <Button
          disabled={disableActions}
          testID="activate-device"
          title="Activer le premier appareil"
          onPress={() =>
            void act('Activation', async () => {
              const key = bytesFromHex(form.recoveryKey);
              if (!key)
                throw Object.assign(new Error(), { code: 'QUALIFICATION_RECOVERY_KEY_REQUIRED' });
              const operation = application!.activate({
                password: form.password,
                recoveryKey: key,
              });
              dispatch({ type: 'clear-recovery-key' });
              return operation;
            })
          }
        />
        <Button
          disabled={disableActions}
          testID="recover-receipt"
          title="Récupérer le reçu à chaud ou à froid"
          onPress={() => void act('Reçu', () => application!.recoverReceipt())}
        />
        <Button
          disabled={disableActions}
          testID="replay-activation"
          title="Rejouer explicitement l’activation"
          onPress={() =>
            void act('Rejeu', () => application!.replayActivation({ password: form.password }))
          }
        />
      </Section>

      {confirming ? (
        <View accessibilityRole="alert" style={styles.confirmation}>
          <Text style={styles.heading}>Confirmation indépendante de sauvegarde</Text>
          <Text>
            Confirmez seulement si la clé de récupération a été conservée hors de cet appareil, de
            façon indépendante. Cette action est distincte de son affichage et de l’activation.
          </Text>
          <Button
            testID="confirm-recovery-backup"
            title="Oui, j’ai sauvegardé la clé indépendamment"
            onPress={() => finishConfirmation(true)}
          />
          <Button
            testID="cancel-activation"
            title="Annuler l’activation"
            onPress={() => {
              setControlResult('Confirmation de sauvegarde annulée; activation refusée.');
              finishConfirmation(false);
            }}
          />
        </View>
      ) : null}

      <Text style={styles.result}>{controlResult}</Text>
      <Text style={styles.result}>{stopResult}</Text>
      <Button
        disabled={host.stopped}
        testID="stop-application"
        title="Arrêter la façade et attendre les opérations engagées"
        onPress={() => {
          if (!props.isActivePanel() || host.stopped) return;
          dispatch({ type: 'clear-secrets' });
          setStopResult('Arrêt demandé; la façade attend les opérations déjà engagées.');
          void initialDeviceQualificationHost.stop().then(
            () => setStopResult('Façade arrêtée; aucune recréation ne sera tentée.'),
            (error: unknown) =>
              setStopResult(`Arrêt incertain : ${codeOf(error)}. La façade reste inutilisable.`),
          );
        }}
      />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { padding: 16, gap: 12 },
  title: { fontSize: 22, fontWeight: '700' },
  heading: { fontSize: 18, fontWeight: '600' },
  section: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderColor: '#777',
    paddingTop: 12,
    gap: 8,
  },
  input: {
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: '#777',
    borderRadius: 6,
    padding: 10,
  },
  result: { fontSize: 14 },
  notice: { fontSize: 13, color: '#8a4b08' },
  key: { fontFamily: 'monospace', fontSize: 14, userSelect: 'text' },
  confirmation: { borderWidth: 1, borderColor: '#8a4b08', padding: 12, gap: 8 },
});
