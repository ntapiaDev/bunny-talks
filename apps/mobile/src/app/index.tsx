import { useRouter } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Image, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  Button,
  IconButton,
  spacing,
  touchTargetSize,
  typography,
  useTheme,
} from '@bunny-talks/bunny-ui';
import { welcomeIllustration } from '@bunny-talks/bunny-ui/welcome-illustration';
import { stackedWordmark } from '@bunny-talks/bunny-ui/wordmark';
import { registrationProgress } from '../registration/steps';

const actionsGap = spacing.sm;
const actionsOverlap = spacing.xxl + spacing.sm;
// Text can grow beyond this reservation inside the scrollable page.
const minimumActionsHeight = 2 * touchTargetSize + actionsGap + spacing.xl - actionsOverlap;
const skyFraction = 0.3;
// Below this point, both illustrations show the empty front of the desk.
const sceneFraction = 0.76;

export default function Index() {
  const router = useRouter();
  const { t } = useTranslation();
  const { mode, colors } = useTheme();
  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const [viewportHeight, setViewportHeight] = useState(0);
  const [introHeight, setIntroHeight] = useState(0);
  const contentWidth = Math.min(width - insets.left - insets.right, 480);
  // Keep the slogan centered in the clear part of the scene independently of its crop.
  const sloganWidth = Math.min(260, Math.max(contentWidth / 2, contentWidth - 150));
  const fullHeight = contentWidth / welcomeIllustration.aspectRatio;
  const availableHeight = viewportHeight - introHeight - minimumActionsHeight;
  // Keep the scene prominent on compact screens and let larger content scroll.
  const minimumHeight = fullHeight * 0.75;
  const illustrationHeight = Math.min(
    fullHeight,
    Math.max(minimumHeight, availableHeight / (sceneFraction - skyFraction)),
  );
  const illustrationWidth = illustrationHeight * welcomeIllustration.aspectRatio;
  const skyHeight = illustrationHeight * skyFraction;
  const visibleHeight = Math.min(
    illustrationHeight,
    Math.max(illustrationHeight * sceneFraction, availableHeight + skyHeight),
  );

  return (
    <ScrollView
      contentContainerStyle={styles.page}
      onLayout={(event) => setViewportHeight(event.nativeEvent.layout.height)}
    >
      <View style={{ width: contentWidth }}>
        <View
          onLayout={(event) => setIntroHeight(event.nativeEvent.layout.height)}
          style={[styles.intro, { minHeight: fullHeight * skyFraction }]}
        >
          <IconButton
            icon="settings"
            label={t(($) => $.common.preferences)}
            onPress={() => router.push('/preferences')}
            style={styles.preferences}
          />
          <Image
            accessible
            accessibilityLabel="Bunny Talks"
            role="heading"
            source={stackedWordmark[mode]}
            resizeMode="contain"
            fadeDuration={0}
            style={styles.wordmark}
          />
          <Text
            style={[
              typography.emphasizedBody,
              styles.slogan,
              { color: colors.text, maxWidth: sloganWidth },
            ]}
          >
            {t(($) => $.welcome.slogan)}
          </Text>
        </View>
        {/* Show the scene and actions once their position is known. */}
        {viewportHeight > 0 && introHeight > 0 && (
          <>
            <View
              style={[
                styles.artwork,
                {
                  width: illustrationWidth,
                  height: visibleHeight,
                  marginTop: -skyHeight,
                },
              ]}
              pointerEvents="none"
            >
              <Image
                accessible={false}
                source={welcomeIllustration[mode]}
                resizeMode="contain"
                fadeDuration={0}
                style={{ width: '100%', height: illustrationHeight }}
              />
              <View
                style={[
                  styles.skyFade,
                  {
                    height: skyHeight,
                    backgroundImage: `linear-gradient(${colors.background}, transparent 80%)`,
                  },
                ]}
              />
              <View
                style={[
                  styles.deskFade,
                  { backgroundImage: `linear-gradient(transparent, ${colors.background})` },
                ]}
              />
              {illustrationHeight < fullHeight && (
                <View
                  style={[
                    StyleSheet.absoluteFill,
                    {
                      backgroundImage: `linear-gradient(to right, ${colors.background}, transparent 12%, transparent 88%, ${colors.background})`,
                    },
                  ]}
                />
              )}
            </View>
            <View style={styles.actions}>
              <Button
                variant="primary"
                label={t(($) => $.welcome.start)}
                onPress={() =>
                  router.navigate({
                    pathname: '/onboarding/[step]',
                    params: { step: registrationProgress.introduction[0] },
                  })
                }
              />
              <Button
                variant="secondary"
                label={t(($) => $.welcome.signIn)}
                onPress={() => router.navigate('/login')}
              />
            </View>
          </>
        )}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  page: { alignItems: 'center' },
  intro: {
    alignItems: 'center',
    justifyContent: 'flex-end',
    zIndex: 1,
    paddingHorizontal: spacing.xl,
    paddingTop: spacing.xl,
    paddingBottom: spacing.lg,
    gap: spacing.md,
  },
  preferences: {
    position: 'absolute',
    top: spacing.xs,
    right: spacing.lg,
  },
  wordmark: {
    width: 124,
    maxWidth: '100%',
    height: 'auto',
    aspectRatio: stackedWordmark.aspectRatio,
  },
  slogan: { textAlign: 'center', width: '72%' },
  artwork: { alignSelf: 'center', overflow: 'hidden' },
  skyFade: { position: 'absolute', top: 0, left: 0, right: 0 },
  deskFade: { position: 'absolute', bottom: 0, left: 0, right: 0, height: '22%' },
  actions: {
    marginTop: -actionsOverlap,
    paddingHorizontal: spacing.xxl,
    paddingBottom: spacing.xl,
    gap: actionsGap,
  },
});
