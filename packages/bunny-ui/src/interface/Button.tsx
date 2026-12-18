import { Pressable, StyleSheet, Text } from 'react-native';
import { touchTargetSize } from '../styles/layout';
import { radii } from '../styles/shapes';
import { spacing } from '../styles/spacing';
import { useTheme } from '../styles/theme';
import { typography } from '../styles/typography';
import type { IconName } from './Icon';
import { Icon } from './Icon';
import type { PressAction } from './PressAction';

type ButtonProps = PressAction & {
  label: string;
  variant: 'primary' | 'secondary' | 'neutral' | 'text';
  endIcon?: IconName;
  busy?: boolean;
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
  text: { background: null, pressed: 'surfaceMuted', disabled: null, label: 'primary' },
} as const;

export function Button({
  label,
  variant,
  endIcon,
  disabled = false,
  busy = false,
  onPress,
}: ButtonProps) {
  const { colors } = useTheme();
  const appearance = buttonColors[variant];
  const inactive = disabled || busy;
  const background = inactive ? appearance.disabled : appearance.background;
  const labelTone = inactive ? 'textSecondary' : appearance.label;
  const borderColor = inactive ? colors.disabledOutline : colors.primary;

  return (
    <Pressable
      role="button"
      accessibilityLabel={label}
      accessibilityState={busy ? { busy: true, disabled: true } : undefined}
      disabled={inactive}
      onPress={onPress}
      style={({ pressed }) => {
        const backgroundTone = pressed && !inactive ? appearance.pressed : background;
        return [
          styles.button,
          variant === 'neutral' ? styles.neutral : styles.centered,
          variant === 'text' && styles.textButton,
          endIcon !== undefined && styles.withIcon,
          variant === 'secondary' && { borderWidth: 1, borderColor },
          { backgroundColor: backgroundTone === null ? 'transparent' : colors[backgroundTone] },
        ];
      }}
    >
      <Text
        style={[
          typography.button,
          variant !== 'neutral' && styles.centeredLabel,
          endIcon !== undefined && styles.iconLabel,
          { color: colors[labelTone] },
        ]}
      >
        {label}
      </Text>
      {endIcon !== undefined && <Icon name={endIcon} tone={labelTone} />}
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
  textButton: { paddingHorizontal: spacing.sm },
  withIcon: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  iconLabel: { flexShrink: 1 },
});
