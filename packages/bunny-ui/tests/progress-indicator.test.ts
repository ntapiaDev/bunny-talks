import type { ReactElement } from 'react';
import type { TextProps, ViewProps } from 'react-native';
import { assert, expect, it, vi } from 'vitest';
import { ProgressIndicator } from '../src/interface/ProgressIndicator';

vi.mock('react-native', () => ({
  StyleSheet: { create: (styles: unknown) => styles },
  Text: 'Text',
  View: 'View',
}));

vi.mock('../src/styles/theme', async () => {
  const { colors } = await import('../src/styles/colors');
  return { useTheme: () => ({ colors: colors.light }) };
});

type ProgressElement = ReactElement<
  ViewProps & {
    children: [ReactElement<{ children: ReactElement<ViewProps> }>, ReactElement<TextProps>];
  }
>;

it.each([
  [0, 7],
  [1, 7],
  [3, 7],
  [7, 7],
  [2, 5],
])('renders and exposes step %i out of %i', (current, total) => {
  const label = `Step ${current} of ${total}`;
  const progress: ProgressElement | null = ProgressIndicator({ current, total, label });
  assert(progress);
  const [track, value] = progress.props.children;

  expect(progress.props).toMatchObject({
    accessible: true,
    role: 'progressbar',
    accessibilityLabel: label,
    accessibilityValue: { min: 0, max: total, now: current },
  });
  expect(track.props.children.props.style).toEqual(
    expect.arrayContaining([expect.objectContaining({ width: `${(current / total) * 100}%` })]),
  );
  expect(value.props).toMatchObject({ accessible: false });
  expect(Array.from(value.props.children as (number | string)[]).join('')).toBe(
    `${current}/${total}`,
  );
});

it.each([
  [1, 0],
  [1, Number.POSITIVE_INFINITY],
  [1, 2.5],
  [-1, 7],
  [8, 7],
  [1.5, 7],
  [Number.NaN, 7],
])('omits invalid progress %s/%s', (current, total) => {
  expect(ProgressIndicator({ current, total, label: 'Progress' })).toBeNull();
});
