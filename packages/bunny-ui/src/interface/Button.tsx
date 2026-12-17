import { Pressable, StyleSheet, Text } from 'react-native';
import { touchTargetSize } from '../styles/layout';
import { radii } from '../styles/shapes';
import { spacing } from '../styles/spacing';
import { useTheme } from '../styles/theme';
import { typography } from '../styles/typography';

export type ButtonAction =
  { disabled: true; onPress?: never } | { disabled?: boolean; onPress: () => void };

type ButtonProps = ButtonAction & {
  label: string;
  variant: 'primary' | 'secondary' | 'neutral';
};

const buttonColors = {
  primary: { background: 'primary', pressed: 'text', disabled: 'surfaceMuted', label: 'onPrimary' },
  secondary: {
    background: 'background',
    pressed: 'surfaceMuted',
    disabled: 'background',
    label: 'primary',
  },
  neutral: { background: 'surfaceMuted', pressed: 'surface', disabled: 'surface', label: 'text' },
} as const;

export function Button({ label, variant, disabled = false, onPress }: ButtonProps) {
  const { colors } = useTheme();
  const appearance = buttonColors[variant];
  const background = disabled ? appearance.disabled : appearance.background;
  const labelColor = disabled ? colors.textSecondary : colors[appearance.label];
  const borderColor = disabled ? colors.disabledOutline : colors.primary;

  return (
    <Pressable
      accessible
      role="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        variant === 'neutral' ? styles.neutral : styles.centered,
        variant === 'secondary' && { borderWidth: 1, borderColor },
        { backgroundColor: colors[pressed && !disabled ? appearance.pressed : background] },
      ]}
    >
      <Text
        style={[
          typography.button,
          variant !== 'neutral' && styles.centeredLabel,
          { color: labelColor },
        ]}
      >
        {label}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    justifyContent: 'center',
    minHeight: touchTargetSize,
    minWidth: touchTargetSize,
    paddingVertical: spacing.md,
  },
  neutral: { paddingHorizontal: spacing.md, borderRadius: radii.sm },
  centered: { alignItems: 'center', paddingHorizontal: spacing.lg, borderRadius: radii.xl },
  centeredLabel: { textAlign: 'center' },
});
