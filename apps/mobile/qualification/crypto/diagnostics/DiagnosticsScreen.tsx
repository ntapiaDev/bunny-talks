import { useRef, useState } from 'react';
import { Button, SafeAreaView, ScrollView, Text, View } from 'react-native';
import type { DiagnosticEntry } from './diagnostic-entry';

type Report = (entry: DiagnosticEntry) => void;
type SharedProps = {
  onActivityChange?: (active: boolean) => void;
  createNativeVaultDiagnostics: () => {
    label: () => string;
    next: (report: Report) => Promise<void>;
    reopen: (report: Report) => Promise<void>;
  };
};
type DiagnosticsScreenProps = SharedProps & {
  runApiDiagnostic: (report: Report) => Promise<void>;
  runDiagnostics: (report: Report, mode?: 'migration') => Promise<void>;
  observeNativeAdmission: (report: Report) => Promise<void>;
  runVaultDiagnostics: (report: Report) => Promise<void>;
};

export function DiagnosticsScreen(
  props:
    | DiagnosticsScreenProps
    | (SharedProps & {
        initializationActions: readonly { label: string; run: (report: Report) => Promise<void> }[];
        canStart: () => boolean;
        observeNativeLifecycle: (report: Report, signal: AbortSignal) => Promise<void>;
        reloadNativeLifecycle: () => Promise<void>;
      }),
) {
  const [vaultDiagnostic] = useState(props.createNativeVaultDiagnostics);
  const [pulse, setPulse] = useState(0);
  const [entries, setEntries] = useState<DiagnosticEntry[]>([]);
  const [running, setRunning] = useState(false);
  const runningRef = useRef(false);
  const [lifecycleAttempt, setLifecycleAttempt] = useState<{
    controller: AbortController;
    selectable: boolean;
  }>();
  const runExclusive = async (action: (report: Report) => Promise<void>) => {
    if (runningRef.current || ('canStart' in props && !props.canStart())) return;
    runningRef.current = true;
    setRunning(true);
    props.onActivityChange?.(true);
    setEntries([]);
    try {
      await action(({ error, ...entry }) => {
        if (error !== undefined) console.log(error);
        setEntries((current) => [...current, entry]);
      });
    } catch (error) {
      console.error(error);
      setEntries((current) => [...current, { label: 'Diagnostic interrompu', status: 'fail' }]);
    } finally {
      runningRef.current = false;
      setRunning(false);
      props.onActivityChange?.(false);
    }
  };
  const vaultActions = (
    <>
      <Button
        title={vaultDiagnostic.label()}
        disabled={running}
        onPress={() => void runExclusive(vaultDiagnostic.next)}
      />
      <Button
        title="Réouvrir publication persistée"
        disabled={running}
        onPress={() => void runExclusive(vaultDiagnostic.reopen)}
      />
    </>
  );
  const feedback = (
    <>
      <Button title={`Réactivité : ${pulse}`} onPress={() => setPulse((value) => value + 1)} />
      {entries.map((entry, index) => (
        <Text key={`${entry.label}-${index}`}>
          {entry.status === 'pass' ? 'OK' : entry.status === 'fail' ? 'Échec' : 'Info'} :{' '}
          {entry.label}
          {entry.durationMs === undefined ? '' : ` (${entry.durationMs} ms)`}
        </Text>
      ))}
    </>
  );
  if ('initializationActions' in props) {
    const startLifecycle = () =>
      runExclusive(async (report) => {
        const attempt = { controller: new AbortController(), selectable: true };
        setLifecycleAttempt(attempt);
        try {
          await props.observeNativeLifecycle(report, attempt.controller.signal);
        } finally {
          attempt.selectable = false;
          setLifecycleAttempt(undefined);
        }
      });
    const selectLifecycleAction = (action: () => void) => {
      if (!lifecycleAttempt?.selectable) return;
      lifecycleAttempt.selectable = false;
      setLifecycleAttempt(undefined);
      action();
    };
    return (
      <View style={{ flex: 1, padding: 20 }}>
        <ScrollView>
          <Text>Qualification synthétique de l’initialisation locale</Text>
          <Button
            title="Observer une dérivation native"
            disabled={running}
            onPress={() => void startLifecycle()}
          />
          {lifecycleAttempt && (
            <>
              <Button
                title="Abandonner la dérivation et sonder l’admission"
                onPress={() => selectLifecycleAction(() => lifecycleAttempt.controller.abort())}
              />
              <Button
                title="Recharger le contexte pendant la dérivation"
                onPress={() =>
                  selectLifecycleAction(() => {
                    void props.reloadNativeLifecycle().catch(() => {
                      setEntries((current) => [
                        ...current,
                        { label: 'Rechargement du contexte', status: 'fail' },
                      ]);
                    });
                  })
                }
              />
            </>
          )}
          {vaultActions}
          {props.initializationActions.map(({ label, run }) => (
            <Button
              key={label}
              title={label}
              disabled={running}
              onPress={() => void runExclusive(run)}
            />
          ))}
          {feedback}
        </ScrollView>
      </View>
    );
  }
  const { runApiDiagnostic, runDiagnostics, runVaultDiagnostics } = props;
  const run = () => runExclusive(runDiagnostics);
  return (
    <SafeAreaView style={{ flex: 1, padding: 20 }}>
      <ScrollView>
        <Text>Diagnostic local OpenE2EE</Text>
        <Text>Les données de test restent dans des stores distincts sur cet appareil.</Text>
        <Button
          title="Tester connexion API"
          disabled={running}
          onPress={() => void runExclusive(runApiDiagnostic)}
        />
        <Button title="Exécuter le diagnostic" disabled={running} onPress={() => void run()} />
        <Button
          title="Comparer le témoin historique avant échange"
          disabled={running}
          onPress={() => void runExclusive((report) => runDiagnostics(report, 'migration'))}
        />
        <Button
          title="Contrôles rapides du coffre"
          disabled={running}
          onPress={() => void runExclusive(runVaultDiagnostics)}
        />
        <Button
          title="Sonder l’admission Argon2id native"
          disabled={running}
          onPress={() => void runExclusive(props.observeNativeAdmission)}
        />
        {vaultActions}
        {feedback}
      </ScrollView>
    </SafeAreaView>
  );
}
