import type { ReactNode } from 'react';
import { ScrollView, StyleSheet } from 'react-native';
import { spacing } from '../styles/spacing';

export function Screen({ children, maxWidth }: { children: ReactNode; maxWidth?: number }) {
  return (
    <ScrollView
      style={styles.viewport}
      contentContainerStyle={[styles.content, maxWidth !== undefined && { maxWidth }]}
    >
      {children}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  viewport: { flex: 1 },
  content: { alignSelf: 'center', width: '100%', padding: spacing.lg },
});
