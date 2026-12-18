import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';
import { Button, IconButton, ProgressIndicator, spacing } from '@bunny-talks/bunny-ui';

export function AccessHeader({
  progress,
  onBack,
  onSkip,
}: {
  progress?: { current: number; total: number } | undefined;
  onBack: () => void;
  onSkip?: () => void;
}) {
  const { t } = useTranslation();

  return (
    <View style={styles.navigation}>
      <IconButton icon="chevronLeft" label={t(($) => $.onboarding.back)} onPress={onBack} />
      {progress && (
        <View style={styles.progress}>
          <ProgressIndicator {...progress} label={t(($) => $.onboarding.progress, progress)} />
        </View>
      )}
      {onSkip && <Button variant="text" label={t(($) => $.onboarding.skip)} onPress={onSkip} />}
    </View>
  );
}

const styles = StyleSheet.create({
  navigation: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    marginBottom: spacing.lg,
  },
  progress: { flex: 1 },
});
