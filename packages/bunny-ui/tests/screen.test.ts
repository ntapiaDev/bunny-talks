import type { ReactElement } from 'react';
import type { ScrollViewProps, ViewStyle } from 'react-native';
import { expect, it, vi } from 'vitest';
import { Screen } from '../src/interface/Screen';
import { spacing } from '../src/styles/spacing';

vi.mock('react-native', () => ({
  ScrollView: 'ScrollView',
  StyleSheet: { create: (styles: unknown) => styles },
}));

it('uses a bounded scroll view with a flexible centered column and an optional maximum', () => {
  const normal: ReactElement<ScrollViewProps> = Screen({ children: 'Preferences' });
  const capped: ReactElement<ScrollViewProps> = Screen({ children: 'Preferences', maxWidth: 480 });
  const filled: ReactElement<ScrollViewProps> = Screen({
    children: 'Introduction',
    fillViewport: true,
  });
  const onKeyboardDidShow = vi.fn();
  const ref = vi.fn();
  const form: ReactElement<ScrollViewProps> = Screen({
    children: 'Form',
    automaticallyAdjustKeyboardInsets: true,
    keyboardShouldPersistTaps: 'handled',
    onKeyboardDidShow,
    ref,
  });
  const contentStyle = ({ props }: ReactElement<ScrollViewProps>): ViewStyle =>
    Object.assign({}, ...(props.contentContainerStyle as (ViewStyle | false)[]));

  expect(normal.type).toBe('ScrollView');
  expect(normal.props.children).toBe('Preferences');
  expect(normal.props.style).toMatchObject({ flex: 1 });
  expect(contentStyle(normal)).toEqual({ alignSelf: 'center', width: '100%', padding: spacing.lg });
  expect(contentStyle(capped)).toEqual({ ...contentStyle(normal), maxWidth: 480 });
  expect(contentStyle(filled)).toEqual({ ...contentStyle(normal), flexGrow: 1 });
  expect(form.props).toMatchObject({
    automaticallyAdjustKeyboardInsets: true,
    keyboardShouldPersistTaps: 'handled',
    onKeyboardDidShow,
    ref,
  });
});
