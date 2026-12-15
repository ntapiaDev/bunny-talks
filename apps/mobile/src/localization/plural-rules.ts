import PluralRules from 'intl-pluralrules/plural-rules';

export function ensurePluralRules(): void {
  if (Intl.PluralRules?.supportedLocalesOf(['fr', 'en']).length === 2) return;

  class UngroupedPluralRules extends PluralRules {
    constructor(locales?: string | string[], options?: Intl.PluralRulesOptions) {
      // The polyfill passes options to NumberFormat. Grouped digits break its CLDR input.
      const formatOptions: Intl.PluralRulesOptions & Intl.NumberFormatOptions = {
        ...options,
        useGrouping: false,
      };
      super(locales, formatOptions);
    }
  }
  Object.defineProperty(Intl, 'PluralRules', {
    configurable: true,
    writable: true,
    value: UngroupedPluralRules,
  });
}
