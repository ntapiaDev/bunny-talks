import { useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';
import { Button, IconButton, ProgressIndicator, spacing } from '@bunny-talks/bunny-ui';
import { registrationProgress } from './steps';

export function AccessHeader({
  current,
  onSkip,
}: {
  current?: number | undefined;
  onSkip?: () => void;
}) {
  const router = useRouter();
  const { t } = useTranslation();
  const { total } = registrationProgress;

  return (
    <View style={styles.navigation}>
      <IconButton
        icon="chevronLeft"
        label={t(($) => $.onboarding.back)}
        onPress={() => {
          if (router.canGoBack()) router.back();
          else router.replace('/');
        }}
      />
      {current !== undefined && (
        <View style={styles.progress}>
          <ProgressIndicator
            current={current}
            total={total}
            label={t(($) => $.onboarding.progress, { current, total })}
          />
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
