import { useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';
import { Button, ScreenHeading, spacing } from '@bunny-talks/bunny-ui';

export default function NotFound() {
  const router = useRouter();
  const { t } = useTranslation();
  return (
    <View style={styles.content}>
      <ScreenHeading>{t(($) => $.errors.notFound)}</ScreenHeading>
      <Button
        variant="neutral"
        label={t(($) => $.common.returnHome)}
        onPress={() => router.replace('/')}
      />
    </View>
  );
}

const styles = StyleSheet.create({ content: { gap: spacing.lg, padding: spacing.lg } });
