import type { StyleProp, ViewStyle } from 'react-native';
import { Pressable, StyleSheet } from 'react-native';
import { touchTargetSize } from '../styles/layout';
import { radii } from '../styles/shapes';
import { useTheme } from '../styles/theme';
import type { ButtonAction } from './Button';
import type { IconName } from './Icon';
import { Icon } from './Icon';

type IconButtonProps = ButtonAction & {
  icon: IconName;
  label: string;
  style?: StyleProp<ViewStyle>;
};

export function IconButton({ icon, label, disabled = false, onPress, style }: IconButtonProps) {
  const { colors } = useTheme();

  return (
    <Pressable
      accessible
      role="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        style,
        styles.button,
        { backgroundColor: pressed || disabled ? colors.surfaceMuted : colors.surface },
      ]}
    >
      <Icon name={icon} tone={disabled ? 'textSecondary' : 'text'} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    width: touchTargetSize,
    height: touchTargetSize,
    borderRadius: radii.xl,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
