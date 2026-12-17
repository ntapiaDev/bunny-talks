import { Pressable, StyleSheet, Text } from 'react-native';
import { touchTargetSize } from '../styles/layout';
import { radii } from '../styles/shapes';
import { spacing } from '../styles/spacing';
import { useTheme } from '../styles/theme';
import { typography } from '../styles/typography';
import type { ButtonAction } from './Button';

export function FormLink({ label, disabled = false, onPress }: ButtonAction & { label: string }) {
  const { colors } = useTheme();

  return (
    <Pressable
      accessible
      role="link"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.control,
        pressed && !disabled && { backgroundColor: colors.surfaceMuted },
      ]}
    >
      <Text
        style={[
          typography.label,
          styles.label,
          { color: disabled ? colors.textSecondary : colors.primary },
        ]}
      >
        {label}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  control: {
    borderRadius: radii.sm,
    minWidth: touchTargetSize,
    minHeight: touchTargetSize,
    maxWidth: '100%',
    justifyContent: 'center',
    paddingHorizontal: spacing.xs,
  },
  label: { textDecorationLine: 'underline' },
});
