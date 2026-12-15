import { ScrollView, StyleSheet } from 'react-native';
import { ScreenHeading, spacing } from '@bunny-talks/bunny-ui';
import { AppearanceSettings } from '../preferences/AppearanceSettings';

export default function Index() {
  return (
    <ScrollView contentContainerStyle={styles.content}>
      <ScreenHeading>Bunny Talks</ScreenHeading>
      <AppearanceSettings />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { gap: spacing.lg, padding: spacing.lg },
});
