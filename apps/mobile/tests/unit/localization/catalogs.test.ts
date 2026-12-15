import { expect, it } from 'vitest';
import { en } from '../../../src/localization/en';
import { fr } from '../../../src/localization/fr';

type Catalog = { readonly [key: string]: string | Catalog };

function messageParameters(catalog: Catalog, locale: string) {
  const messages = new Map<string, Set<string>>();
  const plurals = new Map<string, { type: 'ordinal' | 'cardinal'; categories: Set<string> }>();
  const categorySuffix = /_(ordinal_)?(zero|one|two|few|many|other)$/u;

  function visit(entries: Catalog, prefix = '') {
    for (const [key, value] of Object.entries(entries)) {
      const path = prefix + key;
      if (typeof value !== 'string') {
        visit(value, path + '.');
        continue;
      }
      expect(value.trim(), `${locale} ${path}`).not.toBe('');
      const plural = categorySuffix.exec(path);
      const logicalKey = plural
        ? path.slice(0, plural.index) + (plural[1] ? '_ordinal' : '')
        : path;
      const parameters = messages.get(logicalKey) ?? new Set<string>();
      for (const match of value.matchAll(/\{\{-?\s*([^\s,}]+)(?:\s*,[^}]*)?\s*\}\}/gu)) {
        // A plural selector receives count even when a variant does not print it.
        if (!plural || match[1] !== 'count') parameters.add(match[1]!);
      }
      messages.set(logicalKey, parameters);
      if (plural) {
        const group = plurals.get(logicalKey) ?? {
          type: plural[1] ? 'ordinal' : 'cardinal',
          categories: new Set<string>(),
        };
        group.categories.add(plural[2]!);
        plurals.set(logicalKey, group);
      }
    }
  }

  visit(catalog);
  for (const [key, { type, categories }] of plurals) {
    const expected = new Intl.PluralRules(locale, { type }).resolvedOptions().pluralCategories;
    if (type === 'cardinal' && !expected.includes('zero')) categories.delete('zero');
    expect([...categories].sort(), `${locale} ${key}`).toEqual([...expected].sort());
  }
  return messages;
}

it('provides equivalent non-empty messages and interpolation parameters in both languages', () => {
  expect(messageParameters(fr, 'fr')).toEqual(messageParameters(en, 'en'));
});

it('allows a cardinal zero override and phrasing that omits the count', () => {
  const french = {
    day_zero: 'Aucun jour pour {{name}}',
    day_one: 'Un jour pour {{name}}',
    day_many: 'Des millions de jours pour {{name}}',
    day_other: 'Plusieurs jours pour {{name}}',
  };
  const english = {
    day_one: 'One day for {{name}}',
    day_other: '{{count}} days for {{name}}',
  };
  expect(messageParameters(french, 'fr')).toEqual(messageParameters(english, 'en'));
});

it('rejects a missing grammatical category even with an explicit zero form', () => {
  expect(() =>
    messageParameters(
      { day_zero: 'Aucun jour', day_one: 'Un jour', day_other: 'Plusieurs jours' },
      'fr',
    ),
  ).toThrow('fr day');
});
