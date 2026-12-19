import { useTranslation } from 'react-i18next';
import { Image, StyleSheet, View } from 'react-native';
import {
  IconButton,
  radii,
  Screen,
  spacing,
  Stack,
  Text,
  touchTargetSize,
  useTheme,
} from '@bunny-talks/bunny-ui';
import { homeIllustration, homeWelcomeIllustration } from '@bunny-talks/bunny-ui/home-illustration';
import { horizontalWordmark } from '@bunny-talks/bunny-ui/wordmark';

export function HomeScreen({
  nickname,
  onPreferences,
}: {
  nickname: string;
  onPreferences: () => void;
}) {
  const { t, i18n } = useTranslation();
  const { mode, colors } = useTheme();
  const initial = Array.from(nickname.trim().normalize('NFC'))[0]?.toLocaleUpperCase(
    i18n.resolvedLanguage,
  );

  return (
    <Screen gap={spacing.lg}>
      <View style={styles.header}>
        <Image
          accessible
          accessibilityLabel="Bunny Talks"
          source={horizontalWordmark[mode]}
          resizeMode="contain"
          fadeDuration={0}
          style={styles.wordmark}
        />
        <IconButton
          icon="settings"
          label={t(($) => $.common.preferences)}
          onPress={onPreferences}
        />
        {initial && (
          <View
            importantForAccessibility="no-hide-descendants"
            accessibilityElementsHidden
            style={[styles.initial, { backgroundColor: colors.surfaceMuted }]}
          >
            <Text variant="emphasizedBody" align="center">
              {initial}
            </Text>
          </View>
        )}
      </View>
      <Image
        accessible={false}
        importantForAccessibility="no"
        source={homeIllustration[mode]}
        resizeMode="contain"
        fadeDuration={0}
        style={styles.banner}
      />
      <Stack gap={spacing.md} style={[styles.card, { backgroundColor: colors.surface }]}>
        <Image
          accessible={false}
          importantForAccessibility="no"
          source={homeWelcomeIllustration.source}
          resizeMode="contain"
          fadeDuration={0}
          style={styles.welcomeIllustration}
        />
        <Text variant="screenHeading">{t(($) => $.home.greeting, { nickname })}</Text>
        <Text tone="textSecondary">{t(($) => $.home.comingSoon)}</Text>
        <Text variant="emphasizedBody">{t(($) => $.home.findSomeone)}</Text>
        <Text variant="emphasizedBody">{t(($) => $.home.discoverPeople)}</Text>
      </Stack>
    </Screen>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  wordmark: {
    width: 168,
    aspectRatio: horizontalWordmark.aspectRatio,
    flexShrink: 1,
    marginEnd: 'auto',
  },
  initial: {
    minWidth: touchTargetSize,
    minHeight: touchTargetSize,
    padding: spacing.sm,
    justifyContent: 'center',
    borderRadius: touchTargetSize,
  },
  card: { padding: spacing.lg, borderRadius: radii.lg },
  banner: {
    width: '100%',
    maxWidth: 280,
    aspectRatio: homeIllustration.aspectRatio,
    alignSelf: 'center',
    borderRadius: radii.md,
  },
  welcomeIllustration: {
    width: '100%',
    maxWidth: 240,
    aspectRatio: homeWelcomeIllustration.aspectRatio,
    alignSelf: 'center',
  },
});
