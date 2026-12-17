import type * as React from 'react';
import type { TextInputChangeEvent, TextInputProps } from 'react-native';
import { beforeEach, expect, it, vi } from 'vitest';
import { DateField } from '../src/interface/DateField';
import { TextField } from '../src/interface/TextField';

const hooks = vi.hoisted(() => ({
  selection: undefined as TextInputProps['selection'],
  effect: vi.fn(),
}));

vi.mock('react', async (importOriginal) => ({
  ...(await importOriginal<typeof React>()),
  useLayoutEffect: hooks.effect,
  useState: () => [
    hooks.selection,
    (selection: TextInputProps['selection']) => {
      hooks.selection = selection;
    },
  ],
}));

vi.mock('../src/interface/TextField', () => ({ TextField: 'TextField' }));

beforeEach(() => {
  hooks.selection = undefined;
  hooks.effect.mockClear();
});

function edit(previous: string, text: string, cursor?: number) {
  let value = previous;
  const field = () =>
    DateField({
      value,
      onChangeText: (next) => {
        value = next;
      },
      label: 'Date of birth',
      placeholder: 'DD/MM/YYYY',
      autoComplete: 'birthdate-full',
    });
  const selection = cursor === undefined ? undefined : { start: cursor, end: cursor };
  field().props.onChange({ nativeEvent: { text, selection } } as TextInputChangeEvent);
  return field;
}

it('formats progressively, then relinquishes control of the corrected caret', () => {
  expect(edit('', '1', 1)().props).toMatchObject({ value: '1', selection: undefined });
  expect(edit('1', '12', 2)().props.value).toBe('12');
  const month = edit('12', '123', 3);
  expect(month()).toMatchObject({
    type: TextField,
    props: {
      inputMode: 'numeric',
      label: 'Date of birth',
      placeholder: 'DD/MM/YYYY',
      autoComplete: 'birthdate-full',
      value: '12/3',
      selection: { start: 4, end: 4 },
    },
  });
  hooks.effect.mock.lastCall?.[0]();
  expect(month().props.selection).toBeUndefined();
  expect(edit('12/03', '12/032', 6)().props).toMatchObject({
    value: '12/03/2',
    selection: { start: 7, end: 7 },
  });
});

it('moves back across a removed separator and can then delete the adjacent digit', () => {
  expect(edit('12/03/2000', '1203/2000', 2)().props).toMatchObject({
    value: '12/03/2000',
    selection: { start: 2, end: 2 },
  });
  expect(edit('12/03/2000', '1/03/2000', 1)().props).toMatchObject({
    value: '10/32/000',
    selection: { start: 1, end: 1 },
  });
});

it('keeps the cursor near a middle correction and preserves the suffix at capacity', () => {
  expect(edit('12/03/2000', '12/04/2000', 5)().props).toMatchObject({
    value: '12/04/2000',
    selection: undefined,
  });
  expect(edit('12/03/2000', '12/093/2000', 5)().props).toMatchObject({
    value: '12/03/2000',
    selection: { start: 4, end: 4 },
  });
});

it.each([
  ['29022000', '29/02/2000'],
  ['29/02/2000', '29/02/2000'],
  [' 29 . 02 . 2000 ', '29/02/2000'],
  ['2000-02-29', '29/02/2000'],
  ['31042000', '31/04/2000'],
])('normalizes %s on paste without applying calendar validation', (text, value) => {
  expect(edit('', text)().props.value).toBe(value);
});

it('rejects an oversized paste and ignores a ninth digit in a complete date', () => {
  expect(edit('', '290220009', 9)().props.value).toBe('');
  expect(edit('12/03/2000', '29/02/20009', 11)().props.value).toBe('12/03/2000');
  expect(edit('12/03/2000', '12/03/20009', 11)().props).toMatchObject({
    value: '12/03/2000',
    selection: { start: 10, end: 10 },
  });
});
