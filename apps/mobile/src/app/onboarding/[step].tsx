import { Redirect, useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Image, StyleSheet, View } from 'react-native';
import { Button, Icon, radii, Screen, spacing, Text, useTheme } from '@bunny-talks/bunny-ui';
import {
  onboardingIllustrationRatio,
  onboardingIllustrations,
} from '@bunny-talks/bunny-ui/onboarding-illustrations';
import { AccessHeader } from '../../auth/AccessHeader';
import { registrationProgress } from '../../registration/steps';

const slides = {
  discover: { icon: 'compass', accent: 'sage' },
  correspond: { icon: 'mail', accent: 'pink' },
  share: { icon: 'layers', accent: 'lavender' },
} as const;

const minimumIllustrationHeight = 128;
const medallionSize = 48;
const medallionRadius = medallionSize / 2;

export default function Onboarding() {
  const { step } = useLocalSearchParams<{ step: string }>();
  const router = useRouter();
  const { t } = useTranslation();
  const { colors, mode } = useTheme();
  const [illustrationSlot, setIllustrationSlot] = useState({ width: 0, height: 0 });
  const { introduction } = registrationProgress;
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
    illustrationSlot.height * onboardingIllustrationRatio,
  );

  return (
    <Screen key={active} fillViewport>
      <AccessHeader
        progress={{ current, total: registrationProgress.total }}
        onBack={() => (router.canGoBack() ? router.back() : router.replace('/'))}
        onSkip={() => router.navigate('/signup')}
      />
      <View
        style={[
          styles.illustrationSlot,
          illustrationSlot.width > 0 && {
            maxHeight: illustrationSlot.width / onboardingIllustrationRatio,
          },
        ]}
        onLayout={({ nativeEvent: { layout } }) => {
          setIllustrationSlot((slot) =>
            slot.width === layout.width && slot.height === layout.height
              ? slot
              : { width: layout.width, height: layout.height },
          );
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
              { width: illustrationWidth, height: illustrationWidth / onboardingIllustrationRatio },
            ]}
          />
        )}
      </View>
      <View style={styles.details}>
        <View style={[styles.medallion, { backgroundColor: colors.accents[slide.accent] }]}>
          <Icon name={slide.icon} />
        </View>
        <Text variant="screenHeading" align="center">
          {t(($) => $.onboarding[active].title)}
        </Text>
        <Text align="center">{t(($) => $.onboarding[active].description)}</Text>
        <Button
          variant="primary"
          label={t(($) => (next ? $.onboarding.next : $.onboarding.createAccount))}
          endIcon="arrowRight"
          onPress={() =>
            router.navigate(
              next ? { pathname: '/onboarding/[step]', params: { step: next } } : '/signup',
            )
          }
        />
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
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
});
