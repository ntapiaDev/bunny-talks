import type { ComponentRef, ReactNode, Ref } from 'react';
import type { ScrollViewProps } from 'react-native';
import { ScrollView, StyleSheet } from 'react-native';
import { spacing } from '../styles/spacing';

export function Screen({
  children,
  maxWidth,
  fillViewport = false,
  ref,
  ...keyboard
}: {
  children: ReactNode;
  maxWidth?: number;
  fillViewport?: boolean;
  ref?: Ref<ComponentRef<typeof ScrollView>>;
} & Pick<
  ScrollViewProps,
  'automaticallyAdjustKeyboardInsets' | 'keyboardShouldPersistTaps' | 'onKeyboardDidShow'
>) {
  return (
    <ScrollView
      {...keyboard}
      ref={ref}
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
