import type { TextProps, TextStyle } from 'react-native';
import { Text as NativeText } from 'react-native';
import { useTheme } from '../styles/theme';
import { typography } from '../styles/typography';

type BunnyTextProps = TextProps & {
  variant?: 'body' | 'emphasizedBody' | 'secondary' | 'metadata' | 'screenHeading';
  tone?:
    'text' | 'textSecondary' | 'primary' | 'errorText' | 'sageText' | 'pinkText' | 'lavenderText';
  align?: TextStyle['textAlign'];
};

export function Text({
  variant = 'body',
  tone = 'text',
  align,
  role,
  style,
  ...props
}: BunnyTextProps) {
  const { colors } = useTheme();

  return (
    <NativeText
      {...props}
      role={role ?? (variant === 'screenHeading' ? 'heading' : undefined)}
      style={[style, typography[variant], { color: colors[tone] }, align && { textAlign: align }]}
    />
  );
}
