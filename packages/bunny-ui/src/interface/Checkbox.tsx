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
  onChange,
}: {
  label: string;
  accessibilityLabel?: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  const { colors } = useTheme();

  return (
    <Pressable
      role="checkbox"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ checked }}
      onPress={() => onChange(!checked)}
      style={({ pressed }) => [
        styles.checkbox,
        pressed && { backgroundColor: colors.surfaceMuted },
      ]}
    >
      <View
        style={[
          styles.mark,
          {
            borderColor: checked ? colors.primary : colors.textSecondary,
            backgroundColor: checked ? colors.primary : colors.surface,
          },
        ]}
      >
        {checked && <Icon name="check" tone="onPrimary" />}
      </View>
      <Text style={[typography.body, styles.label, { color: colors.text }]}>{label}</Text>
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
