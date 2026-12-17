import { Pressable, StyleSheet, Text } from 'react-native';
import { touchTargetSize } from '../styles/layout';
import { radii } from '../styles/shapes';
import { spacing } from '../styles/spacing';
import { useTheme } from '../styles/theme';
import { typography } from '../styles/typography';
import type { PressAction } from './PressAction';

export function Radio({
  label,
  selected,
  disabled = false,
  onPress,
}: PressAction & { label: string; selected: boolean }) {
  const { colors } = useTheme();
  const labelColor = disabled ? colors.textSecondary : selected ? colors.onPrimary : colors.text;
  const background = selected && !disabled ? colors.primary : colors.surfaceMuted;
  const pressedBackground = selected ? colors.text : colors.surface;
  return (
    <Pressable
      role="radio"
      accessibilityLabel={label}
      accessibilityState={{ checked: selected }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        { backgroundColor: pressed && !disabled ? pressedBackground : background },
        disabled &&
          selected && {
            borderWidth: 1,
            borderColor: colors.primary,
            padding: spacing.md - 1,
          },
      ]}
    >
      <Text style={[selected ? typography.selectedLabel : typography.label, { color: labelColor }]}>
        {label}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    minHeight: touchTargetSize,
    minWidth: touchTargetSize,
    justifyContent: 'center',
    padding: spacing.md,
    borderRadius: radii.sm,
  },
});
