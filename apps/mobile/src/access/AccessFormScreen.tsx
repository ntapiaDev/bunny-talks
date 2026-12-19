import type { ReactNode } from 'react';
import { Image, StyleSheet, View } from 'react-native';
import { FormLink, Screen, spacing, Stack, Text, useTheme } from '@bunny-talks/bunny-ui';
import { accessIllustrations } from '@bunny-talks/bunny-ui/access-illustrations';
import { AccessHeader } from './AccessHeader';
import { introductionActionInsets } from './introduction-layout';

export function AccessFormScreen({
  illustration,
  title,
  progress,
  onBack,
  alternateAction,
  children,
}: {
  illustration: keyof typeof accessIllustrations;
  title: string;
  progress?: { current: number; total: number };
  onBack: () => void;
  alternateAction?: { prompt?: string | undefined; label: string; onPress: () => void } | undefined;
  children: ReactNode;
}) {
  const { mode, colors } = useTheme();
  const artwork = accessIllustrations[illustration];
  return (
    <Screen keyboard="form" edgeToEdge>
      <View style={styles.hero}>
        <View pointerEvents="none" style={{ aspectRatio: artwork.aspectRatio }}>
          <Image
            accessible={false}
            importantForAccessibility="no"
            source={artwork[mode]}
            resizeMode="contain"
            fadeDuration={0}
            style={styles.artwork}
          />
          <View
            style={[
              styles.formFade,
              { backgroundImage: `linear-gradient(transparent, ${colors.background})` },
            ]}
          />
        </View>
        <View
          pointerEvents="none"
          style={[
            styles.navigationFade,
            { backgroundImage: `linear-gradient(${colors.background} 42%, transparent)` },
          ]}
        />
        <View style={styles.navigation}>
          <AccessHeader progress={progress} onBack={onBack} />
        </View>
      </View>
      <Stack gap={spacing.lg} style={styles.form}>
        <Text variant="screenHeading" align="center">
          {title}
        </Text>
        {children}
        {alternateAction && (
          <FormLink
            prompt={alternateAction.prompt}
            label={alternateAction.label}
            onPress={alternateAction.onPress}
          />
        )}
      </Stack>
    </Screen>
  );
}

const styles = StyleSheet.create({
  hero: { paddingTop: spacing.xl },
  artwork: { width: '100%', height: '100%' },
  navigationFade: { position: 'absolute', top: 0, left: 0, right: 0, height: 112 },
  navigation: { position: 'absolute', top: spacing.md, left: spacing.lg, right: spacing.lg },
  formFade: { position: 'absolute', bottom: 0, left: 0, right: 0, height: '16%' },
  form: { ...introductionActionInsets, paddingTop: spacing.md },
});
