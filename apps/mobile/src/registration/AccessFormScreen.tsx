import type { ComponentRef, ReactNode } from 'react';
import { useRef } from 'react';
import type { ScrollView } from 'react-native';
import {
  Image,
  KeyboardAvoidingView,
  Platform,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import {
  FormLink,
  Screen,
  ScreenHeading,
  spacing,
  typography,
  useTheme,
} from '@bunny-talks/bunny-ui';
import { accessIllustrations } from '@bunny-talks/bunny-ui/access-illustrations';
import { AccessHeader } from './AccessHeader';

export function AccessFormScreen({
  illustration,
  title,
  current,
  alternateAction,
  children,
}: {
  illustration: keyof typeof accessIllustrations;
  title: string;
  current?: number;
  alternateAction: { prompt: string; label: string; onPress: () => void };
  children: ReactNode;
}) {
  const { mode, colors } = useTheme();
  const artwork = accessIllustrations[illustration];
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const edgeFade = [
    `linear-gradient(${colors.background}, transparent 6%, transparent 94%, ${colors.background})`,
    `linear-gradient(to right, ${colors.background}, transparent 4%, transparent 96%, ${colors.background})`,
  ].join(', ');

  // Android can move focus before the keyboard reduces the available space.
  function revealFocusedInput() {
    const viewport = scroll.current;
    const input = TextInput.State.currentlyFocusedInput();
    if (!viewport || !input) return;
    viewport.measureInWindow((_left, top) => {
      if (TextInput.State.currentlyFocusedInput() === input) {
        viewport.scrollResponderScrollNativeHandleToKeyboard(input, top + spacing.lg, true);
      }
    });
  }

  const screen = (
    <Screen
      ref={scroll}
      maxWidth={480}
      keyboardShouldPersistTaps="handled"
      automaticallyAdjustKeyboardInsets={Platform.OS === 'ios'}
      onKeyboardDidShow={Platform.OS === 'android' ? revealFocusedInput : undefined}
    >
      <AccessHeader current={current} />
      <View style={{ aspectRatio: artwork.aspectRatio }}>
        <Image
          accessible={false}
          importantForAccessibility="no"
          source={artwork[mode]}
          resizeMode="contain"
          fadeDuration={0}
          style={styles.artwork}
        />
        <View
          pointerEvents="none"
          style={[StyleSheet.absoluteFill, { backgroundImage: edgeFade }]}
        />
      </View>
      <View style={styles.form}>
        <ScreenHeading centered>{title}</ScreenHeading>
        {children}
        <View style={styles.alternate}>
          <Text style={[typography.body, styles.centered, { color: colors.text }]}>
            {alternateAction.prompt}
          </Text>
          <FormLink label={alternateAction.label} onPress={alternateAction.onPress} />
        </View>
      </View>
    </Screen>
  );

  return Platform.OS === 'android' ? (
    <KeyboardAvoidingView behavior="padding" style={styles.viewport}>
      {screen}
    </KeyboardAvoidingView>
  ) : (
    screen
  );
}

const styles = StyleSheet.create({
  viewport: { flex: 1 },
  artwork: { width: '100%', height: '100%' },
  form: { marginTop: spacing.md, gap: spacing.md },
  alternate: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    alignItems: 'center',
    columnGap: spacing.xs,
  },
  centered: { textAlign: 'center' },
});
