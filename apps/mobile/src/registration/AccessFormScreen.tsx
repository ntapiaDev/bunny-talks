import type { ReactNode } from 'react';
import { Image, StyleSheet, View } from 'react-native';
import { FormLink, Inline, Screen, spacing, Stack, Text, useTheme } from '@bunny-talks/bunny-ui';
import { accessIllustrations } from '@bunny-talks/bunny-ui/access-illustrations';
import { AccessHeader } from './AccessHeader';

export function AccessFormScreen({
  illustration,
  title,
  current,
  alternateAction,
  children,
}: {
  illustration: keyof typeof accessIllustrations;
  title: string;
  current?: number;
  alternateAction: { prompt: string; label: string; onPress: () => void };
  children: ReactNode;
}) {
  const { mode, colors } = useTheme();
  const artwork = accessIllustrations[illustration];
  const edgeFade = [
    `linear-gradient(${colors.background}, transparent 6%, transparent 94%, ${colors.background})`,
    `linear-gradient(to right, ${colors.background}, transparent 4%, transparent 96%, ${colors.background})`,
  ].join(', ');

  return (
    <Screen keyboard="form">
      <AccessHeader current={current} />
      <View style={{ aspectRatio: artwork.aspectRatio }}>
        <Image
          accessible={false}
          importantForAccessibility="no"
          source={artwork[mode]}
          resizeMode="contain"
          fadeDuration={0}
          style={styles.artwork}
        />
        <View
          pointerEvents="none"
          style={[StyleSheet.absoluteFill, { backgroundImage: edgeFade }]}
        />
      </View>
      <Stack gap={spacing.md} style={styles.form}>
        <Text variant="screenHeading" align="center">
          {title}
        </Text>
        {children}
        <Inline gap={spacing.xs} centered>
          <Text align="center">{alternateAction.prompt}</Text>
          <FormLink label={alternateAction.label} onPress={alternateAction.onPress} />
        </Inline>
      </Stack>
    </Screen>
  );
}

const styles = StyleSheet.create({
  artwork: { width: '100%', height: '100%' },
  form: { marginTop: spacing.md },
});
