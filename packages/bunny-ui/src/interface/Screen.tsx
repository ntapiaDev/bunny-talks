import type { ComponentRef, ReactNode } from 'react';
import { useRef } from 'react';
import type { ScrollViewProps } from 'react-native';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, TextInput } from 'react-native';
import { spacing } from '../styles/spacing';

export function Screen({
  children,
  fillViewport = false,
  gap,
  keyboard,
}: {
  children: ReactNode;
  fillViewport?: boolean;
  gap?: number;
  keyboard?: 'form';
}) {
  const viewport = {
    children,
    style: styles.viewport,
    contentContainerStyle: [
      styles.content,
      fillViewport && styles.fillViewport,
      gap !== undefined && { rowGap: gap },
    ],
  };

  if (keyboard !== 'form') return <ScrollView {...viewport} />;
  if (Platform.OS === 'android') return <AndroidFormScroll {...viewport} />;

  return (
    <ScrollView
      {...viewport}
      automaticallyAdjustKeyboardInsets
      keyboardShouldPersistTaps="handled"
    />
  );
}

function AndroidFormScroll(
  props: Pick<ScrollViewProps, 'children' | 'style' | 'contentContainerStyle'>,
) {
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);

  // Android can move focus before the keyboard reduces the available space.
  function revealFocusedInput() {
    const viewport = scroll.current;
    const input = TextInput.State.currentlyFocusedInput();
    if (!viewport || !input) return;
    viewport.measureInWindow((_left, top) => {
      if (scroll.current === viewport && TextInput.State.currentlyFocusedInput() === input) {
        viewport.scrollResponderScrollNativeHandleToKeyboard(input, top + spacing.lg, true);
      }
    });
  }

  return (
    <KeyboardAvoidingView behavior="padding" style={styles.viewport}>
      <ScrollView
        {...props}
        ref={scroll}
        keyboardShouldPersistTaps="handled"
        onKeyboardDidShow={revealFocusedInput}
      />
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  viewport: { flex: 1 },
  content: { alignSelf: 'center', width: '100%', maxWidth: 480, padding: spacing.lg },
  fillViewport: { flexGrow: 1 },
});
