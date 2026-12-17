import type * as React from 'react';
import { expect, it, vi } from 'vitest';
import { FeedbackBanner } from '../src/interface/FeedbackBanner';
import { colors } from '../src/styles/colors';
import { touchTargetSize } from '../src/styles/layout';

const hooks = vi.hoisted(() => ({ visible: true, mode: 'light' as 'light' | 'dark' }));

vi.mock('react', async (importOriginal) => ({
  ...(await importOriginal<typeof React>()),
  useEffect: () => undefined,
  useState: () => [hooks.visible, (next: boolean) => (hooks.visible = next)],
}));

vi.mock('react-native', () => ({
  Pressable: 'Pressable',
  StyleSheet: { create: (styles: unknown) => styles },
  Text: 'Text',
  View: 'View',
}));

vi.mock('../src/styles/theme', async () => {
  const { colors } = await import('../src/styles/colors');
  return { useTheme: () => ({ colors: colors[hooks.mode] }) };
});

it.each(['light', 'dark'] as const)(
  'shows pressed feedback with readable error colors in %s mode',
  (mode) => {
    hooks.mode = mode;
    hooks.visible = true;
    const banner = FeedbackBanner({ message: 'Save failed', dismissLabel: 'Dismiss' });
    const dismiss = banner?.props.children[1].props;
    expect(dismiss.role).toBe('button');
    expect(dismiss.style({ pressed: false })[0]).toMatchObject({
      minHeight: touchTargetSize,
      minWidth: touchTargetSize,
    });
    expect(dismiss.children({ pressed: false }).props.style).toContainEqual({
      color: colors[mode].errorText,
    });
    expect(dismiss.style({ pressed: true })).toContainEqual({
      backgroundColor: colors[mode].errorText,
    });
    expect(dismiss.children({ pressed: true }).props.style).toContainEqual({
      color: colors[mode].errorBackground,
    });
  },
);

it('keeps the same banner dismissed when its message is translated', () => {
  hooks.visible = true;
  const banner = FeedbackBanner({ message: 'Save failed', dismissLabel: 'Dismiss' });
  expect(banner?.props.children[0].props.children).toBe('Save failed');
  banner?.props.children[1].props.onPress();
  expect(
    FeedbackBanner({ message: 'Échec de l’enregistrement', dismissLabel: 'Fermer' }),
  ).toBeNull();
});
