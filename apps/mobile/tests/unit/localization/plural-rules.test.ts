import { createInstance } from 'i18next';
import { afterEach, expect, it, vi } from 'vitest';
import { ensurePluralRules } from '../../../src/localization/plural-rules';

afterEach(() => vi.unstubAllGlobals());

it('keeps a native plural implementation that supports both product languages', () => {
  const native = Intl.PluralRules;
  ensurePluralRules();
  expect(Intl.PluralRules).toBe(native);
});

it('resolves cardinal plurals through i18next without digit grouping or formatToParts', async () => {
  const format = Object.getOwnPropertyDescriptor(Intl.NumberFormat.prototype, 'format');
  vi.stubGlobal('Intl', {
    NumberFormat: Intl.NumberFormat,
    getCanonicalLocales: Intl.getCanonicalLocales,
  });
  // The complement must work with Hermes targets that omit NumberFormat.formatToParts.
  const parts = vi.spyOn(Intl.NumberFormat.prototype, 'formatToParts').mockImplementation(() => {
    throw new Error('formatToParts is unavailable');
  });
  try {
    ensurePluralRules();
    const fr = new Intl.PluralRules('fr');
    const en = new Intl.PluralRules('en');
    const values = [0, 1, 2, 1.5, 1_000_000, 1_000_001];
    expect(values.map((value) => fr.select(value))).toEqual([
      'one',
      'one',
      'other',
      'one',
      'many',
      'other',
    ]);
    expect(values.map((value) => en.select(value))).toEqual([
      'other',
      'one',
      'other',
      'other',
      'other',
      'other',
    ]);
    expect(Object.getOwnPropertyDescriptor(Intl.NumberFormat.prototype, 'format')).toEqual(format);

    const i18n = createInstance();
    await i18n.init({
      lng: 'fr',
      fallbackLng: 'en',
      initAsync: false,
      resources: {
        fr: {
          translation: {
            day_zero: 'Aucun jour',
            day_one: '{{count}} jour',
            day_many: '{{count}} de jours',
            day_other: '{{count}} jours',
          },
        },
        en: { translation: { day_one: '{{count}} day', day_other: '{{count}} days' } },
      },
    });
    // Fixture messages are outside the application catalog's typed keys.
    const render = (locale: string, count: number) =>
      Reflect.apply(i18n.getFixedT(locale), undefined, [($: { day: string }) => $.day, { count }]);
    expect(values.map((count) => render('fr', count))).toEqual([
      'Aucun jour',
      '1 jour',
      '2 jours',
      '1.5 jour',
      '1000000 de jours',
      '1000001 jours',
    ]);
    expect(values.map((count) => render('en', count))).toEqual([
      '0 days',
      '1 day',
      '2 days',
      '1.5 days',
      '1000000 days',
      '1000001 days',
    ]);
  } finally {
    parts.mockRestore();
  }
});
