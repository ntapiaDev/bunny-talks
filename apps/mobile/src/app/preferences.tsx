import { useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { ScrollView, StyleSheet } from 'react-native';
import { ScreenHeading, spacing } from '@bunny-talks/bunny-ui';
import { AppearanceSettings } from '../preferences/AppearanceSettings';
import { LanguageSettings } from '../preferences/LanguageSettings';
import { PreferenceButton } from '../preferences/PreferenceControls';

export default function Preferences() {
  const router = useRouter();
  const { t } = useTranslation();

  return (
    <ScrollView contentContainerStyle={styles.content}>
      <ScreenHeading>{t(($) => $.common.preferences)}</ScreenHeading>
      <LanguageSettings />
      <AppearanceSettings />
      <PreferenceButton
        label={t(($) => $.common.returnHome)}
        onPress={() => {
          if (router.canGoBack()) router.back();
          else router.replace('/');
        }}
      />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { gap: spacing.lg, padding: spacing.lg },
});
