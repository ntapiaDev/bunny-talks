import type { ReactNode } from 'react';
import { StyleSheet, Text } from 'react-native';
import { useTheme } from '../styles/theme';
import { typography } from '../styles/typography';

export function ScreenHeading({ children }: { children: ReactNode }) {
  const { colors } = useTheme();
  return (
    <Text role="heading" style={[styles.heading, { color: colors.text }]}>
      {children}
    </Text>
  );
}

const styles = StyleSheet.create({
  heading: typography.screenHeading,
});
