import type { StyleProp, ViewStyle } from 'react-native';
import { Pressable, StyleSheet } from 'react-native';
import { touchTargetSize } from '../styles/layout';
import { useTheme } from '../styles/theme';
import type { IconName } from './Icon';
import { Icon } from './Icon';
import type { PressAction } from './PressAction';

type IconButtonProps = PressAction & {
  icon: IconName;
  label: string;
  style?: StyleProp<ViewStyle>;
};

export function IconButton({ icon, label, disabled = false, onPress, style }: IconButtonProps) {
  const { colors } = useTheme();

  return (
    <Pressable
      role="button"
      accessibilityLabel={label}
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
    borderRadius: touchTargetSize / 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
