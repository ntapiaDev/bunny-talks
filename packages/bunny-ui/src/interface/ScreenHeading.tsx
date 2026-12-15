import type { ReactNode } from 'react';
import { StyleSheet, Text } from 'react-native';

export function ScreenHeading({ children }: { children: ReactNode }) {
  return (
    <Text accessibilityRole="header" style={styles.heading}>
      {children}
    </Text>
  );
}

const styles = StyleSheet.create({
  heading: { fontWeight: '600' },
});
