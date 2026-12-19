import type * as React from 'react';
import type { ReactElement } from 'react';
import type { KeyboardEvent, ScrollViewProps, ViewStyle } from 'react-native';
import { expect, it, vi } from 'vitest';
import { Screen } from '../src/interface/Screen';
import { spacing } from '../src/styles/spacing';

const native = vi.hoisted(() => ({
  platform: { OS: 'android' },
  focusedInput: vi.fn(),
  viewport: {
    measureInWindow: vi.fn<(callback: (left: number, top: number) => void) => void>(),
    scrollResponderScrollNativeHandleToKeyboard: vi.fn(),
  },
  useRef: vi.fn(),
}));

vi.mock('react', async (importOriginal) => ({
  ...(await importOriginal<typeof React>()),
  useRef: native.useRef,
}));

vi.mock('react-native', () => ({
  KeyboardAvoidingView: 'KeyboardAvoidingView',
  Platform: native.platform,
  ScrollView: 'ScrollView',
  StyleSheet: { create: (styles: unknown) => styles },
  TextInput: { State: { currentlyFocusedInput: native.focusedInput } },
}));

it('uses the existing scroll content for width, padding and gap without opting into form keyboard behavior', () => {
  native.useRef.mockClear();
  const ordinary: ReactElement<ScrollViewProps> = Screen({ children: 'Preferences' });
  const constrained: ReactElement<ScrollViewProps> = Screen({
    children: 'Access form',
    gap: spacing.lg,
    edgeToEdge: true,
  });
  const contentStyle = ({ props }: ReactElement<ScrollViewProps>): ViewStyle =>
    Object.assign({}, ...(props.contentContainerStyle as (ViewStyle | false)[]));

  expect(ordinary.type).toBe('ScrollView');
  expect(ordinary.props.children).toBe('Preferences');
  expect(ordinary.props.style).toMatchObject({ flex: 1 });
  expect(contentStyle(ordinary)).toEqual({
    alignSelf: 'center',
    width: '100%',
    maxWidth: 480,
    padding: spacing.lg,
  });
  expect(contentStyle(constrained)).toEqual({
    alignSelf: 'center',
    width: '100%',
    maxWidth: 480,
    rowGap: spacing.lg,
  });
  expect(ordinary.props).not.toHaveProperty('onKeyboardDidShow');
  expect(ordinary.props).not.toHaveProperty('keyboardShouldPersistTaps');
  expect(ordinary.props).not.toHaveProperty('automaticallyAdjustKeyboardInsets');
  expect(native.useRef).not.toHaveBeenCalled();
});

it('uses automatic keyboard insets on iOS forms', () => {
  native.platform.OS = 'ios';
  try {
    const screen = Screen({ children: 'Form', keyboard: 'form' });
    expect(screen).toMatchObject({
      type: 'ScrollView',
      props: { automaticallyAdjustKeyboardInsets: true, keyboardShouldPersistTaps: 'handled' },
    });
    expect(screen.props).not.toHaveProperty('onKeyboardDidShow');
  } finally {
    native.platform.OS = 'android';
  }
});

it('reveals only the input still focused after the Android viewport measurement', () => {
  native.useRef.mockReturnValue({ current: native.viewport });
  const screen = Screen({ children: 'Form', keyboard: 'form' });
  const render = screen.type as (
    props: ScrollViewProps,
  ) => ReactElement<{ children: ReactElement<ScrollViewProps> }>;
  const wrapper = render(screen.props);
  expect(wrapper).toMatchObject({ type: 'KeyboardAvoidingView', props: { behavior: 'padding' } });
  const scroll = wrapper.props.children;
  expect(scroll.props.keyboardShouldPersistTaps).toBe('handled');

  const first = {};
  native.focusedInput.mockReturnValue(first);
  scroll.props.onKeyboardDidShow?.({} as KeyboardEvent);
  const measure = native.viewport.measureInWindow.mock.lastCall?.[0];
  expect(measure).toBeTypeOf('function');

  native.focusedInput.mockReturnValue({});
  measure?.(0, 40);
  expect(native.viewport.scrollResponderScrollNativeHandleToKeyboard).not.toHaveBeenCalled();
  native.focusedInput.mockReturnValue(first);
  scroll.props.onKeyboardDidShow?.({} as KeyboardEvent);
  native.viewport.measureInWindow.mock.lastCall?.[0](0, 40);
  expect(
    native.viewport.scrollResponderScrollNativeHandleToKeyboard,
  ).toHaveBeenCalledExactlyOnceWith(first, 40 + spacing.lg, true);
});
