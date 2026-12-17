import { useEffect, useState } from 'react';
import { AccessibilityInfo, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { touchTargetSize } from '../styles/layout';
import { radii } from '../styles/shapes';
import { spacing } from '../styles/spacing';
import { useTheme } from '../styles/theme';
import { typography } from '../styles/typography';

export function FeedbackBanner({
  message,
  dismissLabel,
  dismissAfterMs,
}: {
  message: string;
  dismissLabel: string;
  dismissAfterMs?: number;
}) {
  const { colors } = useTheme();
  const [visible, setVisible] = useState(true);

  useEffect(() => {
    if (visible && Platform.OS === 'ios') {
      AccessibilityInfo.announceForAccessibilityWithOptions(message, { queue: true });
    }
  }, [message, visible]);

  useEffect(() => {
    if (!visible || dismissAfterMs === undefined) return;
    let active = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    async function scheduleDismissal(delay: number) {
      if (await AccessibilityInfo.isScreenReaderEnabled()) return;
      const timeout =
        Platform.OS === 'android'
          ? await AccessibilityInfo.getRecommendedTimeoutMillis(delay)
          : delay;
      if (active) timer = setTimeout(() => setVisible(false), Math.max(delay, timeout));
    }
    // Keep manual dismissal available if the accessibility settings cannot be read.
    void scheduleDismissal(dismissAfterMs).catch(() => undefined);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [dismissAfterMs, visible]);

  if (!visible) return null;
  return (
    <View style={[styles.banner, { backgroundColor: colors.errorBackground }]}>
      <Text accessibilityLiveRegion="polite" style={[styles.message, { color: colors.errorText }]}>
        {message}
      </Text>
      <Pressable
        role="button"
        onPress={() => setVisible(false)}
        style={({ pressed }) => [styles.dismiss, pressed && { backgroundColor: colors.errorText }]}
      >
        {({ pressed }) => (
          <Text
            style={[
              typography.label,
              { color: pressed ? colors.errorBackground : colors.errorText },
            ]}
          >
            {dismissLabel}
          </Text>
        )}
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  banner: {
    borderRadius: radii.sm,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
  },
  message: { ...typography.emphasizedBody, flex: 1 },
  dismiss: {
    borderRadius: radii.sm,
    minHeight: touchTargetSize,
    minWidth: touchTargetSize,
    flexShrink: 1,
    justifyContent: 'center',
  },
});
