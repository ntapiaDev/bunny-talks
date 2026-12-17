import { Image, ScrollView, StyleSheet } from 'react-native';
import { spacing, useTheme } from '@bunny-talks/bunny-ui';
import { wordmark } from '@bunny-talks/bunny-ui/wordmark';
import { AppearanceSettings } from '../preferences/AppearanceSettings';
import { LanguageSettings } from '../preferences/LanguageSettings';

export default function Index() {
  const { mode } = useTheme();

  return (
    <ScrollView contentContainerStyle={styles.content}>
      <Image
        accessible
        accessibilityLabel="Bunny Talks"
        role="heading"
        source={wordmark[mode]}
        resizeMode="contain"
        fadeDuration={0}
        style={styles.wordmark}
      />
      <AppearanceSettings />
      <LanguageSettings />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { gap: spacing.lg, padding: spacing.lg },
  wordmark: { width: 264, maxWidth: '100%', height: 'auto', aspectRatio: wordmark.aspectRatio },
});
