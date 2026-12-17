import { useLayoutEffect, useState } from 'react';
import type { TextInputChangeEvent, TextInputProps } from 'react-native';
import type { TextFieldProps } from './TextField';
import { TextField } from './TextField';

type DateFieldProps = Pick<
  TextFieldProps,
  'label' | 'hint' | 'error' | 'placeholder' | 'editable' | 'autoComplete' | 'returnKeyType' | 'ref'
> & {
  value: string;
  onChangeText: (value: string) => void;
};

const dateLength = 8;

function digits(text: string): string {
  return text.replace(/\D/g, '');
}

function editEnd(previous: string, text: string): number {
  if (text.startsWith(previous)) return text.length;
  let end = text.length;
  let previousEnd = previous.length;
  while (end > 0 && previousEnd > 0 && text[end - 1] === previous[previousEnd - 1]) {
    end--;
    previousEnd--;
  }
  return end;
}

function formatEdit(previous: string, text: string, nativeCursor?: number) {
  // Keep the existing support for pasting a complete ISO date.
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text.trim());
  if (iso) return { value: `${iso[3]}/${iso[2]}/${iso[1]}`, cursor: 10 };

  const rawDigits = digits(text);
  const exceedsCapacity = rawDigits.length > dateLength;
  // Reject the whole edit so truncation cannot turn an oversized paste into a date.
  const value = exceedsCapacity
    ? previous
    : [rawDigits.slice(0, 2), rawDigits.slice(2, 4), rawDigits.slice(4)].filter(Boolean).join('/');
  const end =
    nativeCursor === undefined || nativeCursor < 0 ? editEnd(previous, text) : nativeCursor;
  const rejectedDigits = exceedsCapacity ? rawDigits.length - digits(previous).length : 0;
  const beforeCursor = Math.max(0, digits(text.slice(0, end)).length - rejectedDigits);
  // Position by digit count so removing a slash moves back across it.
  const cursor = Math.min(
    beforeCursor + Number(beforeCursor > 2) + Number(beforeCursor > 4),
    value.length,
  );
  return { value, cursor };
}

export function DateField({ value, onChangeText, ...props }: DateFieldProps) {
  const [selection, setSelection] = useState<TextInputProps['selection']>();

  // Apply the corrected position with the formatted text, then return control to the input.
  useLayoutEffect(() => {
    if (selection) setSelection(undefined);
  }, [selection]);

  function change({ nativeEvent }: TextInputChangeEvent) {
    const { text } = nativeEvent;
    const formatted = formatEdit(value, text, nativeEvent.selection?.start);
    const { cursor } = formatted;
    setSelection(formatted.value === text ? undefined : { start: cursor, end: cursor });
    if (formatted.value !== value) onChangeText(formatted.value);
  }

  return (
    <TextField
      {...props}
      inputMode="numeric"
      autoCapitalize="none"
      autoCorrect={false}
      onChange={change}
      value={value}
      selection={selection}
    />
  );
}
