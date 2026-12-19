import { Pressable, StyleSheet, Text } from 'react-native';
import { touchTargetSize } from '../styles/layout';
import { radii } from '../styles/shapes';
import { spacing } from '../styles/spacing';
import { useTheme } from '../styles/theme';
import { typography } from '../styles/typography';
import type { PressAction } from './PressAction';

export function FormLink({
  label,
  prompt,
  onPromptPress,
  disabled = false,
  onPress,
}: PressAction & {
  label: string;
  prompt?: string | undefined;
  onPromptPress?: (() => void) | undefined;
}) {
  const { colors } = useTheme();
  const linkStyle = [styles.label, { color: disabled ? colors.textSecondary : colors.primary }];

  return (
    <Pressable
      role="link"
      accessibilityLabel={label}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.control,
        prompt !== undefined && styles.sentence,
        pressed && !disabled && { backgroundColor: colors.surfaceMuted },
      ]}
    >
      {prompt === undefined ? (
        <Text style={[typography.body, ...linkStyle]}>{label}</Text>
      ) : (
        <Text style={[typography.body, { color: colors.text }]}>
          {onPromptPress ? (
            <Text
              role="none"
              accessible={false}
              onPress={(event) => {
                event.stopPropagation();
                onPromptPress();
              }}
            >
              {prompt}
            </Text>
          ) : (
            prompt
          )}{' '}
          <Text style={linkStyle}>{label}</Text>
        </Text>
      )}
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
  sentence: { alignSelf: 'center', flexShrink: 1 },
  label: { textDecorationLine: 'underline' },
});
