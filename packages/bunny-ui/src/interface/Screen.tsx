import type { ReactNode } from 'react';
import { ScrollView, StyleSheet } from 'react-native';
import { spacing } from '../styles/spacing';

export function Screen({
  children,
  maxWidth,
  fillViewport = false,
}: {
  children: ReactNode;
  maxWidth?: number;
  fillViewport?: boolean;
}) {
  return (
    <ScrollView
      style={styles.viewport}
      contentContainerStyle={[
        styles.content,
        maxWidth !== undefined && { maxWidth },
        fillViewport && styles.fillViewport,
      ]}
    >
      {children}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  viewport: { flex: 1 },
  content: { alignSelf: 'center', width: '100%', padding: spacing.lg },
  fillViewport: { flexGrow: 1 },
});
