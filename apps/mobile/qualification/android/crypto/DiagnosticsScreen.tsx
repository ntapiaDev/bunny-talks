import { useRef, useState } from 'react';
import { Button, ScrollView, Text, View } from 'react-native';
import type { DiagnosticEntry } from './diagnostic-entry';

type Report = (entry: DiagnosticEntry) => void;
type DiagnosticsScreenProps = {
  onActivityChange?: (active: boolean) => void;
  actions: readonly { label: string; run: (report: Report) => Promise<unknown> }[];
  canStart: () => boolean;
  observeNativeLifecycle: (report: Report, signal: AbortSignal) => Promise<void>;
  reloadNativeLifecycle?: () => Promise<void>;
};

export function DiagnosticsScreen(props: DiagnosticsScreenProps) {
  const { reloadNativeLifecycle } = props;
  const [entries, setEntries] = useState<DiagnosticEntry[]>([]);
  const [running, setRunning] = useState(false);
  const runningRef = useRef(false);
  const [lifecycleAttempt, setLifecycleAttempt] = useState<{
    controller: AbortController;
    selectable: boolean;
  }>();
  const runExclusive = async (action: (report: Report) => Promise<unknown>) => {
    if (runningRef.current || !props.canStart()) return;
    runningRef.current = true;
    setRunning(true);
    props.onActivityChange?.(true);
    setEntries([]);
    try {
      await action((entry) => setEntries((current) => [...current, entry]));
    } catch (error) {
      console.error(error);
      setEntries((current) => [...current, { label: 'Diagnostic interrompu', status: 'fail' }]);
    } finally {
      runningRef.current = false;
      setRunning(false);
      props.onActivityChange?.(false);
    }
  };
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
        <Text>Qualification native Argon2id</Text>
        <Button
          title="Observer une dérivation native"
          disabled={running}
          onPress={() => void startLifecycle()}
        />
        {lifecycleAttempt && reloadNativeLifecycle && (
          <>
            <Button
              title="Abandonner la dérivation et sonder l’admission"
              onPress={() => selectLifecycleAction(() => lifecycleAttempt.controller.abort())}
            />
            <Button
              title="Recharger le contexte pendant la dérivation"
              onPress={() =>
                selectLifecycleAction(() => {
                  void reloadNativeLifecycle().catch(() => {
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
        {props.actions.map(({ label, run }) => (
          <Button
            key={label}
            title={label}
            disabled={running}
            onPress={() => void runExclusive(run)}
          />
        ))}
        {entries.map((entry, index) => (
          <Text key={`${entry.label}-${index}`}>
            {entry.status === 'pass' ? 'OK' : entry.status === 'fail' ? 'Échec' : 'Info'} :{' '}
            {entry.label}
          </Text>
        ))}
      </ScrollView>
    </View>
  );
}
