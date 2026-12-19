import { Redirect, useLocalSearchParams, useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { Image, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Button, Icon, spacing, Stack, Text, useTheme } from '@bunny-talks/bunny-ui';
import { onboardingIllustrations } from '@bunny-talks/bunny-ui/onboarding-illustrations';
import { welcomeIllustration } from '@bunny-talks/bunny-ui/welcome-illustration';
import { accessProgress } from '../../access/access-progress';
import { AccessHeader } from '../../access/AccessHeader';
import {
  introductionActionInsets,
  introductionColumnWidth,
  minimumWelcomeActionsHeight,
} from '../../access/introduction-layout';

const slides = {
  discover: { icon: 'compass', accent: 'sage' },
  correspond: { icon: 'mail', accent: 'pink' },
  share: { icon: 'layers', accent: 'lavender' },
} as const;

const curveRise = 30;
const curveHeight = 200;
const medallionSize = 56;

export default function Onboarding() {
  const { step } = useLocalSearchParams<{ step: string }>();
  const router = useRouter();
  const { t } = useTranslation();
  const { colors, mode } = useTheme();
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const { introduction } = accessProgress;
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
  const detailsBackground = mode === 'light' ? colors.surface : colors.background;
  const contentWidth = Math.min(width - insets.left - insets.right, introductionColumnWidth);
  const viewportHeight = height - insets.top - insets.bottom;
  const welcomeHeight =
    contentWidth / welcomeIllustration.aspectRatio + minimumWelcomeActionsHeight;

  return (
    <ScrollView
      key={active}
      style={[styles.viewport, { backgroundColor: detailsBackground }]}
      contentContainerStyle={{ minHeight: Math.min(viewportHeight, welcomeHeight) }}
    >
      <View style={styles.hero}>
        <View
          pointerEvents="none"
          importantForAccessibility="no-hide-descendants"
          style={StyleSheet.absoluteFill}
        >
          <Image
            accessible={false}
            source={onboardingIllustrations[active][mode]}
            resizeMode="cover"
            fadeDuration={0}
            style={styles.image}
          />
          <View
            style={[
              styles.navigationFade,
              { backgroundImage: `linear-gradient(${colors.background} 35%, transparent)` },
            ]}
          />
          <View style={[styles.curve, { backgroundColor: detailsBackground }]} />
          <View
            style={[
              styles.medallion,
              { borderColor: detailsBackground, backgroundColor: colors.accents[slide.accent] },
            ]}
          >
            <Icon name={slide.icon} />
          </View>
        </View>
        <AccessHeader
          progress={{ current, total: accessProgress.total }}
          onBack={() => (router.canGoBack() ? router.back() : router.replace('/welcome'))}
          onSkip={() => router.navigate('/signup')}
        />
      </View>
      <View style={styles.details}>
        <Stack gap={spacing.sm} style={styles.copy}>
          <Text variant="screenHeading" tone={`${slide.accent}Text`} align="center">
            {t(($) => $.onboarding[active].title)}
          </Text>
          <Text align="center">{t(($) => $.onboarding[active].description)}</Text>
        </Stack>
        <View style={styles.actions}>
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
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  viewport: { flex: 1, alignSelf: 'center', width: '100%', maxWidth: introductionColumnWidth },
  hero: {
    aspectRatio: 2 / 3,
    overflow: 'hidden',
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.md,
  },
  image: { width: '100%', height: '100%' },
  navigationFade: { position: 'absolute', top: 0, left: 0, right: 0, height: 144 },
  // The hero clips the ellipse at the seam with the solid panel.
  curve: {
    position: 'absolute',
    bottom: curveRise - curveHeight,
    left: '-20%',
    width: '140%',
    height: curveHeight,
    borderRadius: '50%',
  },
  medallion: {
    position: 'absolute',
    bottom: curveRise - medallionSize / 2,
    alignSelf: 'center',
    width: medallionSize,
    height: medallionSize,
    borderRadius: medallionSize / 2,
    borderWidth: spacing.xs,
    alignItems: 'center',
    justifyContent: 'center',
  },
  details: {
    flexGrow: 1,
    paddingHorizontal: introductionActionInsets.paddingHorizontal,
    paddingTop: spacing.sm,
  },
  copy: { alignSelf: 'center', width: '100%', maxWidth: 280 },
  actions: {
    marginTop: 'auto',
    paddingTop: spacing.xxl,
    paddingBottom: introductionActionInsets.paddingBottom,
  },
});
