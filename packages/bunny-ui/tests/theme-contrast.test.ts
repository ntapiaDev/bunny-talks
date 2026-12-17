import { expect, it } from 'vitest';
import { colors } from '../src/styles/colors';

function luminance(color: string) {
  const [red, green, blue] = [1, 3, 5].map((start) => {
    const channel = Number.parseInt(color.slice(start, start + 2), 16) / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return red * 0.2126 + green * 0.7152 + blue * 0.0722;
}

function contrast(first: string, second: string) {
  const a = luminance(first);
  const b = luminance(second);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

it.each(['light', 'dark'] as const)(
  'maintains the %s foreground and selection contrasts',
  (mode) => {
    const {
      background,
      surface,
      surfaceMuted,
      text,
      textSecondary,
      primary,
      onPrimary,
      errorBackground,
      errorText,
    } = colors[mode];
    for (const [label, ratio] of [
      ['page heading', contrast(text, background)],
      ['settings heading', contrast(text, surface)],
      ['unselected option', contrast(text, surfaceMuted)],
      ['settings feedback', contrast(textSecondary, surface)],
      ['selected option', contrast(onPrimary, primary)],
      ['pressed primary action', contrast(onPrimary, text)],
      ['secondary action', contrast(primary, background)],
      ['pressed secondary action', contrast(primary, surfaceMuted)],
      ['disabled primary action', contrast(textSecondary, surfaceMuted)],
      ['disabled secondary action', contrast(textSecondary, background)],
      ['disabled neutral action', contrast(textSecondary, surface)],
      ['error message and dismissal', contrast(errorText, errorBackground)],
    ] as const) {
      expect(ratio, label).toBeGreaterThanOrEqual(4.5);
    }
    expect(
      contrast(primary, surfaceMuted),
      'selection against unselected options',
    ).toBeGreaterThanOrEqual(3);
    expect(
      contrast(primary, surface),
      'selection against its surrounding surface',
    ).toBeGreaterThanOrEqual(3);
  },
);
