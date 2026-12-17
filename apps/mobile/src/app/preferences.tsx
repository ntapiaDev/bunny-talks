import { useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';
import { Button, Screen, ScreenHeading, spacing } from '@bunny-talks/bunny-ui';
import { AppearanceSettings } from '../preferences/AppearanceSettings';
import { LanguageSettings } from '../preferences/LanguageSettings';

export default function Preferences() {
  const router = useRouter();
  const { t } = useTranslation();

  return (
    <Screen>
      <View style={styles.content}>
        <ScreenHeading>{t(($) => $.common.preferences)}</ScreenHeading>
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
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  content: { gap: spacing.lg },
});
