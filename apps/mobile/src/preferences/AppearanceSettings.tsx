import { Pressable, StyleSheet, Text, View } from 'react-native';
import { FeedbackBanner, radii, spacing, typography, useTheme } from '@bunny-talks/bunny-ui';
import { useAppearanceSettings } from './AppearanceProvider';

const choices = [
  ['system', 'System'],
  ['light', 'Light'],
  ['dark', 'Dark'],
] as const;

export function AppearanceSettings() {
  const { colors } = useTheme();
  const { preference, writeStatus, choose, retry } = useAppearanceSettings();

  return (
    <View style={[styles.group, { backgroundColor: colors.surface }]}>
      <Text role="heading" style={[typography.sectionHeading, { color: colors.text }]}>
        Appearance
      </Text>
      {preference === null ? (
        <>
          <Text style={[typography.body, { color: colors.textSecondary }]}>
            Saved appearance is unavailable. The system appearance is active temporarily.
          </Text>
          <SettingButton label="Retry" onPress={retry} />
        </>
      ) : (
        <>
          {choices.map(([value, label]) => (
            <SettingButton
              key={value}
              label={label}
              selected={preference === value}
              disabled={writeStatus === 'pending'}
              onPress={() => choose(value)}
            />
          ))}
          {writeStatus === 'failed' && (
            <FeedbackBanner
              message="Could not save your appearance. Your previous choice is still selected."
              dismissLabel="Dismiss"
            />
          )}
        </>
      )}
    </View>
  );
}

function SettingButton({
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
