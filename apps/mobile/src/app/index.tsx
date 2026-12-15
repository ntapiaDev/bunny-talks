import { ScrollView, StyleSheet } from 'react-native';
import { ScreenHeading, spacing } from '@bunny-talks/bunny-ui';
import { AppearanceSettings } from '../preferences/AppearanceSettings';
import { LanguageSettings } from '../preferences/LanguageSettings';

export default function Index() {
  return (
    <ScrollView contentContainerStyle={styles.content}>
      <ScreenHeading>Bunny Talks</ScreenHeading>
      <AppearanceSettings />
      <LanguageSettings />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { gap: spacing.lg, padding: spacing.lg },
});
