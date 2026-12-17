import type { ReactElement } from 'react';
import type { PressableProps, TextStyle, ViewStyle } from 'react-native';
import { describe, expect, it, vi } from 'vitest';
import { Button } from '../src/interface/Button';
import { colors } from '../src/styles/colors';
import type { ThemeMode } from '../src/styles/theme';

const theme = vi.hoisted(() => ({ mode: 'light' as ThemeMode }));

vi.mock('react-native', () => ({
  Pressable: 'Pressable',
  StyleSheet: { create: (styles: unknown) => styles },
  Text: 'Text',
}));

vi.mock('../src/styles/theme', async () => {
  const { colors } = await import('../src/styles/colors');
  return { useTheme: () => ({ colors: colors[theme.mode] }) };
});

type ButtonElement = ReactElement<
  PressableProps & {
    style: (state: { pressed: boolean }) => (ViewStyle | false)[];
    children: ReactElement<{ style: (TextStyle | false)[] }>;
  }
>;

function appearance(button: ButtonElement, pressed = false) {
  const style = Object.assign({}, ...button.props.style({ pressed })) as ViewStyle;
  const text = Object.assign({}, ...button.props.children.props.style) as TextStyle;
  return { background: style.backgroundColor, border: style.borderColor, label: text.color };
}

it('exposes an accessible action and delegates activation and disabling to Pressable', () => {
  const onPress = vi.fn();
  const props = { label: 'Continue', variant: 'primary', onPress } as const;
  const enabled: ButtonElement = Button(props);
  const disabled: ButtonElement = Button({ ...props, disabled: true });

  expect(enabled.type).toBe('Pressable');
  expect(enabled.props).toMatchObject({
    accessible: true,
    role: 'button',
    accessibilityLabel: 'Continue',
    accessibilityState: { disabled: false },
    disabled: false,
    onPress,
  });
  expect(disabled.props).toMatchObject({
    accessibilityState: { disabled: true },
    disabled: true,
  });
});

describe.each(['light', 'dark'] as const)('in the %s theme', (mode) => {
  it.each([
    ['primary', 'primary', 'text', 'surfaceMuted'],
    ['secondary', 'background', 'surfaceMuted', 'background'],
    ['neutral', 'surfaceMuted', 'surface', 'surface'],
  ] as const)(
    'distinguishes the resting, pressed and disabled appearances of a %s button',
    (variant, restingBackground, pressedBackground, disabledBackground) => {
      theme.mode = mode;
      const active: ButtonElement = Button({ label: 'Continue', variant, onPress: vi.fn() });
      const disabled: ButtonElement = Button({ label: 'Continue', variant, disabled: true });
      const rest = appearance(active);
      const inactive = appearance(disabled);
      const palette = colors[mode];

      expect(rest.background).toBe(palette[restingBackground]);
      expect(appearance(active, true).background).toBe(palette[pressedBackground]);
      expect(inactive.background).toBe(palette[disabledBackground]);
      expect(inactive.label).toBe(palette.textSecondary);
      expect(inactive).not.toEqual(rest);
      if (variant === 'secondary') {
        expect(rest.border).toBe(palette.primary);
        expect(inactive.border).toBe(palette.disabledOutline);
      }
      expect(appearance(disabled, true)).toEqual(inactive);
    },
  );
});
