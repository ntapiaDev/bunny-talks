import { Pressable, StyleSheet, Text, View } from 'react-native';
import { iconSize, touchTargetSize } from '../styles/layout';
import { spacing } from '../styles/spacing';
import { useTheme } from '../styles/theme';
import { typography } from '../styles/typography';
import { Icon } from './Icon';

export function Checkbox({
  label,
  accessibilityLabel = label,
  checked,
  disabled = false,
  onChange,
}: (
  { label: string; accessibilityLabel?: string } | { label?: never; accessibilityLabel: string }
) & {
  checked: boolean;
  disabled?: boolean;
  onChange: (checked: boolean) => void;
}) {
  const { colors } = useTheme();
  const markColors = disabled
    ? { borderColor: colors.disabledOutline, backgroundColor: colors.surfaceMuted }
    : checked
      ? { borderColor: colors.primary, backgroundColor: colors.primary }
      : { borderColor: colors.textSecondary, backgroundColor: colors.surface };

  return (
    <Pressable
      role="checkbox"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ checked }}
      disabled={disabled}
      onPress={() => onChange(!checked)}
      style={({ pressed }) => [
        styles.checkbox,
        !label && styles.markOnly,
        pressed && !disabled && { backgroundColor: colors.surfaceMuted },
      ]}
    >
      <View style={[styles.mark, markColors]}>
        {checked && <Icon name="check" tone={disabled ? 'textSecondary' : 'onPrimary'} />}
      </View>
      {label && (
        <Text
          style={[
            typography.body,
            styles.label,
            { color: disabled ? colors.textSecondary : colors.text },
          ]}
        >
          {label}
        </Text>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  checkbox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    minHeight: touchTargetSize,
    minWidth: touchTargetSize,
  },
  markOnly: { justifyContent: 'center' },
  mark: {
    width: iconSize,
    height: iconSize,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderRadius: spacing.xs,
  },
  label: { flexShrink: 1 },
});
