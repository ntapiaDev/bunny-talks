import { useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { Button, Screen, spacing, Text } from '@bunny-talks/bunny-ui';

export default function NotFound() {
  const router = useRouter();
  const { t } = useTranslation();
  return (
    <Screen gap={spacing.lg}>
      <Text variant="screenHeading">{t(($) => $.errors.notFound)}</Text>
      <Button
        variant="neutral"
        label={t(($) => $.common.returnHome)}
        onPress={() => router.dismissTo('/')}
      />
    </Screen>
  );
}
