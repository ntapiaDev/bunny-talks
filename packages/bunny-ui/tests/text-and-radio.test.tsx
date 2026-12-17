import type { ReactElement } from 'react';
import type { TextStyle, ViewStyle } from 'react-native';
import { expect, it, vi } from 'vitest';
import { Radio } from '../src/interface/Radio';
import { Section } from '../src/interface/Section';
import { Text } from '../src/interface/Text';
import { colors } from '../src/styles/colors';
import { touchTargetSize } from '../src/styles/layout';
import type { ThemeMode } from '../src/styles/theme';
import { typography } from '../src/styles/typography';

const theme = vi.hoisted(() => ({ mode: 'light' as ThemeMode }));

vi.mock('react-native', () => ({
  Pressable: 'Pressable',
  StyleSheet: { create: (styles: unknown) => styles },
  Text: 'Text',
  View: 'View',
}));

vi.mock('../src/styles/theme', async () => {
  const { colors } = await import('../src/styles/colors');
  return { useTheme: () => ({ colors: colors[theme.mode] }) };
});

it('renders screen and section titles as native headings', () => {
  const title = Text({ variant: 'screenHeading', children: 'Preferences', align: 'center' });
  expect(title).toMatchObject({
    type: 'Text',
    props: { role: 'heading', children: 'Preferences' },
  });
  expect(Object.assign({}, ...title.props.style)).toMatchObject({
    ...typography.screenHeading,
    textAlign: 'center',
  });

  const section = Section({ title: 'Appearance', children: null });
  expect(section.props.children[0]).toMatchObject({
    type: 'Text',
    props: {
      role: 'heading',
      children: 'Appearance',
      style: [typography.sectionHeading, { color: colors.light.text }],
    },
  });
});

it.each(['light', 'dark'] as const)(
  'forwards accessibility and semantic colors in %s mode',
  (mode) => {
    theme.mode = mode;
    const message = Text({
      variant: 'secondary',
      tone: 'errorText',
      accessibilityLiveRegion: 'polite',
      children: 'Invalid email',
    });
    expect(message.props.role).toBeUndefined();
    expect(message.props.accessibilityLiveRegion).toBe('polite');
    expect(Object.assign({}, ...message.props.style)).toMatchObject({
      ...typography.secondary,
      color: colors[mode].errorText,
    });
  },
);

it.each(['light', 'dark'] as const)(
  'keeps the selection visible and accessible while disabled in %s mode',
  (mode) => {
    theme.mode = mode;
    const onPress = vi.fn();
    const options = { label: 'System', onPress };
    type RadioElement = ReactElement<{
      style: (state: { pressed: boolean }) => (ViewStyle | false)[];
      children: ReactElement<{ style: TextStyle[] }>;
    }>;
    const active: RadioElement = Radio({ ...options, selected: true });
    const selected: RadioElement = Radio({ ...options, selected: true, disabled: true });
    const other: RadioElement = Radio({ ...options, selected: false, disabled: true });
    const viewStyle = (element: RadioElement, pressed = false): ViewStyle =>
      Object.assign({}, ...element.props.style({ pressed }));
    const labelStyle = (element: RadioElement): TextStyle =>
      Object.assign({}, ...element.props.children.props.style);

    expect(active).toMatchObject({ type: 'Pressable', props: { onPress, role: 'radio' } });
    expect(viewStyle(active, true).backgroundColor).toBe(colors[mode].text);
    expect(selected.props).toMatchObject({
      accessibilityLabel: 'System',
      accessibilityState: { checked: true },
      disabled: true,
    });
    expect(other.props).toMatchObject({ accessibilityState: { checked: false }, disabled: true });
    expect(viewStyle(selected, true)).toEqual(viewStyle(selected));
    expect(viewStyle(selected)).toMatchObject({
      minWidth: touchTargetSize,
      minHeight: touchTargetSize,
      backgroundColor: colors[mode].surfaceMuted,
      borderColor: colors[mode].primary,
    });
    expect(labelStyle(selected).color).toBe(colors[mode].textSecondary);
    expect(labelStyle(selected).fontWeight).toBe(typography.selectedLabel.fontWeight);
    expect(labelStyle(other).color).toBe(colors[mode].textSecondary);
  },
);
