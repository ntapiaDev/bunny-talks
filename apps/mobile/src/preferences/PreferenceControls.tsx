import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { radii, spacing, typography, useTheme } from '@bunny-talks/bunny-ui';

export function PreferenceGroup({ title, children }: { title: string; children: ReactNode }) {
  const { colors } = useTheme();
  return (
    <View style={[styles.group, { backgroundColor: colors.surface }]}>
      <Text role="heading" style={[typography.sectionHeading, { color: colors.text }]}>
        {title}
      </Text>
      {children}
    </View>
  );
}

export function PreferenceButton({
  label,
  selected,
  disabled = false,
  onPress,
}: {
  label: string;
  selected?: boolean;
  disabled?: boolean;
  onPress: () => void;
}) {
  const { colors } = useTheme();
  return (
    <Pressable
      role={selected === undefined ? 'button' : 'radio'}
      accessibilityLabel={label}
      accessibilityState={selected === undefined ? { disabled } : { disabled, checked: selected }}
      disabled={disabled}
      onPress={onPress}
      style={[styles.button, { backgroundColor: selected ? colors.primary : colors.surfaceMuted }]}
    >
      <Text
        style={[
          selected === undefined ? typography.button : typography.label,
          selected && typography.selectedLabel,
          { color: selected ? colors.onPrimary : colors.text },
        ]}
      >
        {label}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  group: { gap: spacing.sm, padding: spacing.md, borderRadius: radii.md },
  button: { minHeight: 48, justifyContent: 'center', padding: spacing.md, borderRadius: radii.sm },
});
