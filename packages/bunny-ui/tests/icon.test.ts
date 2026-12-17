import type { ReactElement } from 'react';
import type { ImageProps, PressableProps, ViewStyle } from 'react-native';
import { expect, it, vi } from 'vitest';
import { Icon } from '../src/interface/Icon';
import { IconButton } from '../src/interface/IconButton';
import { colors } from '../src/styles/colors';
import { iconSize, touchTargetSize } from '../src/styles/layout';
import type { ThemeMode } from '../src/styles/theme';

const theme = vi.hoisted(() => ({ mode: 'light' as ThemeMode }));

vi.mock('react-native', () => ({
  Image: 'Image',
  Pressable: 'Pressable',
  StyleSheet: { create: (styles: unknown) => styles },
}));

vi.mock('../src/assets/icons/catalog', () => ({ icons: { settings: 1 } }));
vi.mock('../src/styles/theme', async () => {
  const { colors } = await import('../src/styles/colors');
  return { useTheme: () => ({ colors: colors[theme.mode] }) };
});

it('reuses the same 24 dp asset in both themes and exposes only meaningful images', () => {
  theme.mode = 'light';
  const decorative: ReactElement<ImageProps> = Icon({ name: 'settings' });
  theme.mode = 'dark';
  const labelled: ReactElement<ImageProps> = Icon({ name: 'settings', label: 'Settings' });

  expect(decorative.props).toMatchObject({
    accessible: false,
    importantForAccessibility: 'no',
    style: { width: iconSize, height: iconSize, tintColor: colors.light.text },
  });
  expect(labelled.props).toMatchObject({
    source: decorative.props.source,
    accessible: true,
    accessibilityRole: 'image',
    accessibilityLabel: 'Settings',
    style: { width: iconSize, height: iconSize, tintColor: colors.dark.text },
  });
});

type IconButtonElement = ReactElement<
  PressableProps & {
    style: (state: { pressed: boolean }) => (ViewStyle | undefined)[];
    children: ReactElement<{ name: string; tone: string; label?: string }>;
  }
>;

it.each(['light', 'dark'] as const)('provides a labelled icon action in the %s theme', (mode) => {
  theme.mode = mode;
  const props = { icon: 'settings', label: 'Settings' } as const;
  const onPress = vi.fn();
  const enabled: IconButtonElement = IconButton({ ...props, onPress });
  const disabled: IconButtonElement = IconButton({ ...props, disabled: true });
  const appearance = (button: IconButtonElement, pressed: boolean): ViewStyle =>
    Object.assign({}, ...button.props.style({ pressed }));

  expect(enabled.type).toBe('Pressable');
  expect(enabled.props).toMatchObject({
    accessible: true,
    role: 'button',
    accessibilityLabel: 'Settings',
    accessibilityState: { disabled: false },
    disabled: false,
    onPress,
  });
  expect(enabled.props.children.props).toEqual({ name: 'settings', tone: 'text' });
  expect(appearance(enabled, false)).toMatchObject({
    width: touchTargetSize,
    height: touchTargetSize,
    backgroundColor: colors[mode].surface,
  });
  expect(appearance(enabled, true).backgroundColor).toBe(colors[mode].surfaceMuted);

  expect(disabled.props).toMatchObject({ accessibilityState: { disabled: true }, disabled: true });
  expect(disabled.props.children.props).toEqual({ name: 'settings', tone: 'textSecondary' });
  expect(appearance(disabled, false).backgroundColor).toBe(colors[mode].surfaceMuted);
  expect(appearance(disabled, true)).toEqual(appearance(disabled, false));
});
