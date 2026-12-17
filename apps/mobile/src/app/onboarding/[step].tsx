import { Redirect, useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Image, StyleSheet, Text, View } from 'react-native';
import {
  Button,
  Icon,
  IconButton,
  ProgressIndicator,
  radii,
  Screen,
  ScreenHeading,
  spacing,
  typography,
  useTheme,
} from '@bunny-talks/bunny-ui';
import { onboardingIllustrations } from '@bunny-talks/bunny-ui/onboarding-illustrations';
import { registrationProgress } from '../../registration/steps';

const slides = {
  discover: { icon: 'compass', accent: 'sage' },
  correspond: { icon: 'mail', accent: 'pink' },
  share: { icon: 'layers', accent: 'lavender' },
} as const;

const illustrationRatio = 3 / 4;
const minimumIllustrationHeight = 128;
const medallionSize = 48;
const medallionRadius = medallionSize / 2;

export default function Onboarding() {
  const { step } = useLocalSearchParams<{ step: string }>();
  const router = useRouter();
  const { t } = useTranslation();
  const { colors, mode } = useTheme();
  const [illustrationSlot, setIllustrationSlot] = useState({ width: 0, height: 0 });
  const { introduction, total } = registrationProgress;
  const index = introduction.findIndex((entry) => entry === step);
  const active = introduction[index];

  if (!active) {
    return (
      <Redirect href={{ pathname: '/onboarding/[step]', params: { step: introduction[0] } }} />
    );
  }

  const slide = slides[active];
  const current = index + 1;
  const next = introduction[current];
  const illustrationWidth = Math.min(
    illustrationSlot.width,
    illustrationSlot.height * illustrationRatio,
  );

  return (
    <Screen key={active} maxWidth={480} fillViewport>
      <View style={styles.navigation}>
        <IconButton
          icon="chevronLeft"
          label={t(($) => $.onboarding.back)}
          onPress={() => {
            if (router.canGoBack()) router.back();
            else router.replace('/');
          }}
        />
        <View style={styles.progress}>
          <ProgressIndicator
            current={current}
            total={total}
            label={t(($) => $.onboarding.progress, { current, total })}
          />
        </View>
        <Button variant="text" label={t(($) => $.onboarding.skip)} disabled />
      </View>
      <View
        style={[
          styles.illustrationSlot,
          illustrationSlot.width > 0 && { maxHeight: illustrationSlot.width / illustrationRatio },
        ]}
        onLayout={({ nativeEvent: { layout } }) => {
          setIllustrationSlot({ width: layout.width, height: layout.height });
        }}
      >
        {illustrationWidth > 0 && (
          <Image
            accessible={false}
            importantForAccessibility="no"
            source={onboardingIllustrations[active][mode]}
            resizeMode="contain"
            fadeDuration={0}
            style={[
              styles.image,
              { width: illustrationWidth, height: illustrationWidth / illustrationRatio },
            ]}
          />
        )}
      </View>
      <View style={styles.details}>
        <View style={[styles.medallion, { backgroundColor: colors.accents[slide.accent] }]}>
          <Icon name={slide.icon} />
        </View>
        <ScreenHeading centered>{t(($) => $.onboarding[active].title)}</ScreenHeading>
        <Text style={[typography.body, styles.description, { color: colors.text }]}>
          {t(($) => $.onboarding[active].description)}
        </Text>
        {next ? (
          <Button
            variant="primary"
            label={t(($) => $.onboarding.next)}
            endIcon="arrowRight"
            onPress={() =>
              router.navigate({ pathname: '/onboarding/[step]', params: { step: next } })
            }
          />
        ) : (
          <Button
            variant="primary"
            label={t(($) => $.onboarding.createAccount)}
            endIcon="arrowRight"
            disabled
          />
        )}
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  navigation: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    marginBottom: spacing.lg,
  },
  progress: { flex: 1 },
  illustrationSlot: {
    flexGrow: 1,
    flexBasis: 0,
    minHeight: minimumIllustrationHeight,
    alignItems: 'center',
    justifyContent: 'center',
  },
  image: { borderRadius: radii.lg },
  details: {
    paddingTop: medallionRadius + spacing.sm,
    gap: spacing.md,
  },
  medallion: {
    position: 'absolute',
    top: 0,
    alignSelf: 'center',
    transform: [{ translateY: -medallionRadius }],
    width: medallionSize,
    height: medallionSize,
    borderRadius: medallionRadius,
    alignItems: 'center',
    justifyContent: 'center',
  },
  description: { textAlign: 'center' },
});
