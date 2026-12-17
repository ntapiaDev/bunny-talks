import type { ComponentRef, ReactNode, Ref } from 'react';
import { useState } from 'react';
import type { TextInputProps } from 'react-native';
import { StyleSheet, Text, TextInput, View } from 'react-native';
import { touchTargetSize } from '../styles/layout';
import { radii } from '../styles/shapes';
import { spacing } from '../styles/spacing';
import { useTheme } from '../styles/theme';
import { typography } from '../styles/typography';

export type TextFieldProps = Pick<
  TextInputProps,
  | 'value'
  | 'onChangeText'
  | 'onSubmitEditing'
  | 'onEndEditing'
  | 'onFocus'
  | 'onBlur'
  | 'editable'
  | 'inputMode'
  | 'autoComplete'
  | 'autoCapitalize'
  | 'autoCorrect'
  | 'secureTextEntry'
  | 'returnKeyType'
  | 'submitBehavior'
  | 'placeholder'
> & {
  label: string;
  hint?: string | undefined;
  error?: string | undefined;
  accessory?: ReactNode;
  ref?: Ref<ComponentRef<typeof TextInput>>;
};

export function TextField({
  label,
  hint,
  error,
  accessory,
  ref,
  editable = true,
  onFocus,
  onBlur,
  ...input
}: TextFieldProps) {
  const { colors } = useTheme();
  const [focused, setFocused] = useState(false);
  const borderColor = error ? colors.errorText : focused ? colors.primary : colors.fieldOutline;
  const backgroundColor = editable ? colors.surface : colors.surfaceMuted;

  return (
    <View style={styles.field}>
      <Text
        accessible={false}
        importantForAccessibility="no"
        style={[typography.emphasizedBody, { color: colors.text }]}
      >
        {label}
      </Text>
      <View style={[styles.control, { backgroundColor, borderColor }]}>
        <TextInput
          {...input}
          ref={ref}
          accessibilityLabel={label}
          accessibilityHint={error ?? hint}
          accessibilityState={{ disabled: !editable }}
          editable={editable}
          autoCapitalize={input.autoCapitalize ?? 'none'}
          autoCorrect={input.autoCorrect ?? false}
          placeholderTextColor={colors.textSecondary}
          onFocus={(event) => {
            setFocused(true);
            onFocus?.(event);
          }}
          onBlur={(event) => {
            setFocused(false);
            onBlur?.(event);
          }}
          style={[typography.body, styles.input, { color: colors.text }]}
        />
        {accessory}
      </View>
      {hint && <Text style={[typography.secondary, { color: colors.textSecondary }]}>{hint}</Text>}
      {error && (
        <Text
          accessibilityLiveRegion="polite"
          style={[typography.secondary, { color: colors.errorText }]}
        >
          {error}
        </Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  field: { gap: spacing.xs },
  control: { flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderRadius: radii.lg },
  input: {
    flex: 1,
    minHeight: touchTargetSize,
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.md,
  },
});
