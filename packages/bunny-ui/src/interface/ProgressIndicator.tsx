import { StyleSheet, Text, View } from 'react-native';
import { radii } from '../styles/shapes';
import { spacing } from '../styles/spacing';
import { useTheme } from '../styles/theme';
import { typography } from '../styles/typography';

export function ProgressIndicator({
  current,
  total,
  label,
}: {
  current: number;
  total: number;
  label: string;
}) {
  const { colors } = useTheme();
  if (
    !Number.isSafeInteger(total) ||
    total < 1 ||
    !Number.isSafeInteger(current) ||
    current < 0 ||
    current > total
  ) {
    return null;
  }
  const fill = `${(current / total) * 100}%` as const;

  return (
    <View
      accessible
      role="progressbar"
      accessibilityLabel={label}
      accessibilityValue={{ min: 0, max: total, now: current }}
      style={styles.indicator}
    >
      <View style={[styles.track, { backgroundColor: colors.surfaceMuted }]}>
        <View style={[styles.fill, { width: fill, backgroundColor: colors.primary }]} />
      </View>
      <Text
        accessible={false}
        importantForAccessibility="no"
        style={[typography.label, { color: colors.text }]}
      >
        {current}/{total}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  indicator: { gap: spacing.xs, alignItems: 'center' },
  track: { height: spacing.xs, alignSelf: 'stretch', borderRadius: radii.sm, overflow: 'hidden' },
  fill: { height: '100%', borderRadius: radii.sm },
});
