import { useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { Button, Screen, spacing, Text } from '@bunny-talks/bunny-ui';
import { AppearanceSettings } from '../preferences/AppearanceSettings';
import { LanguageSettings } from '../preferences/LanguageSettings';

export default function Preferences() {
  const router = useRouter();
  const { t } = useTranslation();

  return (
    <Screen gap={spacing.lg}>
      <Text variant="screenHeading">{t(($) => $.common.preferences)}</Text>
      <LanguageSettings />
      <AppearanceSettings />
      <Button
        variant="neutral"
        label={t(($) => $.common.returnHome)}
        onPress={() => {
          if (router.canGoBack()) router.back();
          else router.replace('/');
        }}
      />
    </Screen>
  );
}
