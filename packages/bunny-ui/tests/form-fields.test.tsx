import type * as React from 'react';
import type { ReactElement } from 'react';
import type {
  PressableProps,
  TextInputBlurEvent,
  TextInputFocusEvent,
  TextInputProps,
} from 'react-native';
import { AppState } from 'react-native';
import { beforeEach, expect, it, vi } from 'vitest';
import { Checkbox } from '../src/interface/Checkbox';
import { FormLink } from '../src/interface/FormLink';
import { PasswordField } from '../src/interface/PasswordField';
import { TextField } from '../src/interface/TextField';
import { colors } from '../src/styles/colors';

const hooks = vi.hoisted(() => ({ value: false, effect: vi.fn() }));

vi.mock('react', async (importOriginal) => ({
  ...(await importOriginal<typeof React>()),
  useEffect: hooks.effect,
  useState: () => [
    hooks.value,
    (update: boolean | ((value: boolean) => boolean)) => {
      hooks.value = typeof update === 'function' ? update(hooks.value) : update;
    },
  ],
}));

vi.mock('react-native', () => ({
  AppState: { addEventListener: vi.fn() },
  Image: 'Image',
  Pressable: 'Pressable',
  StyleSheet: { create: (styles: unknown) => styles },
  Text: 'Text',
  TextInput: 'TextInput',
  View: 'View',
}));

vi.mock('../src/assets/icons/catalog', () => ({ icons: {} }));
vi.mock('../src/styles/theme', async () => {
  const { colors } = await import('../src/styles/colors');
  return { useTheme: () => ({ colors: colors.light }) };
});

beforeEach(() => {
  hooks.value = false;
  vi.clearAllMocks();
});

it('passes keyboard, focus and error accessibility props to a native field', () => {
  const onChangeText = vi.fn();
  const onFocus = vi.fn();
  const onBlur = vi.fn();
  const onEndEditing = vi.fn();
  const ref = vi.fn();
  const field = TextField({
    label: 'Email',
    inputMode: 'email',
    autoComplete: 'email',
    value: 'sample@example.test',
    error: 'Use a valid email address',
    onChangeText,
    onFocus,
    onBlur,
    onEndEditing,
    ref,
  });
  const control = field.props.children[1] as ReactElement<{
    children: [ReactElement<TextInputProps>];
  }>;
  const nativeField = control.props.children[0];
  expect(nativeField).toMatchObject({
    type: 'TextInput',
    props: {
      accessibilityLabel: 'Email',
      accessibilityHint: 'Use a valid email address',
      inputMode: 'email',
      autoComplete: 'email',
      onChangeText,
      onEndEditing,
      ref,
    },
  });
  expect(nativeField.props).not.toHaveProperty('autoCapitalize');
  expect(nativeField.props).not.toHaveProperty('autoCorrect');
  const focusEvent = { nativeEvent: { target: 12 } } as TextInputFocusEvent;
  const blurEvent = { nativeEvent: { target: 12 } } as TextInputBlurEvent;
  nativeField.props.onFocus?.(focusEvent);
  expect(onFocus).toHaveBeenCalledWith(focusEvent);
  expect(hooks.value).toBe(true);
  nativeField.props.onBlur?.(blurEvent);
  expect(onBlur).toHaveBeenCalledWith(blurEvent);
  expect(hooks.value).toBe(false);
});

it('changes visibility and its accessible label while retaining the selected password autofill hint', () => {
  const props = {
    label: 'Password',
    showLabel: 'Show password',
    hideLabel: 'Hide password',
    autoComplete: 'new-password' as const,
    onBlur: vi.fn(),
  };
  const hidden = PasswordField(props);
  const toggle = hidden.props.accessory as ReactElement<{ label: string; onPress: () => void }>;
  expect(hidden.props).toMatchObject({ secureTextEntry: true, autoComplete: 'new-password' });
  expect(toggle.props.label).toBe('Show password');
  toggle.props.onPress();
  const revealed = PasswordField(props);
  expect(revealed.props).toMatchObject({
    secureTextEntry: false,
    autoComplete: 'new-password',
    autoCapitalize: 'none',
    autoCorrect: false,
    accessory: { props: { label: 'Hide password' } },
  });
  const blurEvent = { nativeEvent: { target: 12 } } as TextInputBlurEvent;
  revealed.props.onBlur?.(blurEvent);
  expect(props.onBlur).toHaveBeenCalledWith(blurEvent);
  expect(PasswordField(props).props.secureTextEntry).toBe(true);
});

it('exposes and toggles the controlled checkbox', () => {
  const onChange = vi.fn();
  const checkbox = Checkbox({
    label: 'I accept the',
    accessibilityLabel: 'I accept the terms',
    checked: false,
    onChange,
  });
  expect(checkbox.props).toMatchObject({
    role: 'checkbox',
    accessibilityLabel: 'I accept the terms',
    accessibilityState: { checked: false },
  });
  (checkbox.props.onPress as () => void)();
  expect(onChange).toHaveBeenCalledWith(true);
});

it('keeps a disabled checkbox checked and removes pressed feedback', () => {
  const checkbox: ReactElement<PressableProps> = Checkbox({
    label: 'I accept the terms',
    checked: true,
    disabled: true,
    onChange: vi.fn(),
  });
  expect(checkbox.props).toMatchObject({
    role: 'checkbox',
    accessibilityState: { checked: true },
    disabled: true,
  });
  const { style } = checkbox.props;
  expect(typeof style === 'function' && style({ pressed: true })).toEqual(
    typeof style === 'function' && style({ pressed: false }),
  );
  expect(checkbox.props.children).toMatchObject([
    { props: { children: { props: { name: 'check', tone: 'textSecondary' } } } },
    { props: { style: expect.arrayContaining([{ color: colors.light.textSecondary }]) } },
  ]);
});

it('marks a non-editable field as disabled for native input and accessibility', () => {
  const field = TextField({ label: 'Email', editable: false });
  const control = field.props.children[1] as ReactElement<{
    children: [ReactElement<TextInputProps>];
  }>;
  expect(control.props.children[0].props).toMatchObject({
    editable: false,
    accessibilityState: { disabled: true },
  });
});

it('re-masks a revealed password when the application leaves the foreground', () => {
  hooks.value = true;
  const remove = vi.fn();
  vi.mocked(AppState.addEventListener).mockReturnValueOnce({ remove });
  const props = {
    label: 'Password',
    showLabel: 'Show password',
    hideLabel: 'Hide password',
    autoComplete: 'current-password' as const,
  };
  PasswordField(props);
  const effect = hooks.effect.mock.lastCall?.[0] as () => (() => void) | undefined;
  const cleanup = effect();
  const listener = vi.mocked(AppState.addEventListener).mock.lastCall?.[1];
  listener?.('background');
  expect(PasswordField(props).props.secureTextEntry).toBe(true);
  cleanup?.();
  expect(remove).toHaveBeenCalledOnce();
});

it('keeps form link semantics, pressed feedback and the disabled state', () => {
  const onPress = vi.fn();
  const active = FormLink({ label: 'Get started', onPress }) as ReactElement<PressableProps>;
  expect(active.props).toMatchObject({
    role: 'link',
    disabled: false,
    onPress,
  });
  expect(
    typeof active.props.style === 'function' && active.props.style({ pressed: true }),
  ).toContainEqual({ backgroundColor: colors.light.surfaceMuted });

  const disabled = FormLink({ label: 'Terms of use', disabled: true });
  expect(disabled.props).toMatchObject({
    role: 'link',
    disabled: true,
  });
});
