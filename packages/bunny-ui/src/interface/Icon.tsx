import { Image } from 'react-native';
import { icons } from '../assets/icons/catalog';
import { iconSize } from '../styles/layout';
import { useTheme } from '../styles/theme';

export type IconName = keyof typeof icons;

type IconProps = {
  name: IconName;
  tone?: 'text' | 'textSecondary' | 'primary' | 'onPrimary';
  label?: string;
};

export function Icon({ name, tone = 'text', label }: IconProps) {
  const { colors } = useTheme();

  return (
    <Image
      source={icons[name]}
      accessible={Boolean(label)}
      importantForAccessibility={label ? 'auto' : 'no'}
      accessibilityRole="image"
      accessibilityLabel={label}
      resizeMode="contain"
      fadeDuration={0}
      style={{ width: iconSize, height: iconSize, tintColor: colors[tone] }}
    />
  );
}
