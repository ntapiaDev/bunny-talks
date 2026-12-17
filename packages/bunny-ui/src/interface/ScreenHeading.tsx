import type { ReactNode } from 'react';
import { StyleSheet, Text } from 'react-native';
import { useTheme } from '../styles/theme';
import { typography } from '../styles/typography';

export function ScreenHeading({ children, centered }: { children: ReactNode; centered?: boolean }) {
  const { colors } = useTheme();
  return (
    <Text
      role="heading"
      style={[styles.heading, centered && styles.centered, { color: colors.text }]}
    >
      {children}
    </Text>
  );
}

const styles = StyleSheet.create({
  heading: typography.screenHeading,
  centered: { textAlign: 'center' },
});
