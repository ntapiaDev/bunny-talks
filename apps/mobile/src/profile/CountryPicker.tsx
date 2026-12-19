import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FlatList, Modal, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Button, Radio, spacing, TextField, useTheme } from '@bunny-talks/bunny-ui';
import type { CreateProfile } from '@bunny-talks/validation';
import { profileCountries } from '@bunny-talks/validation';

type Country = NonNullable<CreateProfile['country']>;
const countries = Object.entries(profileCountries) as [Country, readonly [string, string]][];

function searchKey(value: string) {
  return value.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
}

export function CountryPicker({
  value,
  select,
  onClose,
}: {
  value: Country | undefined;
  select: (country?: Country) => void;
  onClose: () => void;
}) {
  const { t, i18n } = useTranslation();
  const { colors } = useTheme();
  const [query, setQuery] = useState('');
  const language = i18n.resolvedLanguage === 'fr' ? 0 : 1;
  const search = searchKey(query.trim());
  const ordered = useMemo(
    () =>
      countries
        .map(([code, names]) => ({
          code,
          label: names[language],
          search: searchKey(names[language]),
        }))
        .sort((a, b) => a.label.localeCompare(b.label, language === 0 ? 'fr' : 'en')),
    [language],
  );
  const results = search
    ? ordered.filter(
        ({ code, search: name }) => name.includes(search) || code.toLowerCase().includes(search),
      )
    : ordered;

  return (
    <Modal onRequestClose={onClose}>
      <SafeAreaView style={{ flex: 1, backgroundColor: colors.background, padding: spacing.lg }}>
        <View style={{ gap: spacing.sm }}>
          <Button variant="text" label={t(($) => $.common.dismiss)} onPress={onClose} />
          <TextField
            label={t(($) => $.profile.findCountry)}
            value={query}
            onChangeText={setQuery}
          />
          <Radio
            label={t(($) => $.profile.unspecified)}
            selected={value === undefined}
            onPress={() => select()}
          />
        </View>
        <FlatList
          data={results}
          keyExtractor={({ code }) => code}
          keyboardShouldPersistTaps="handled"
          renderItem={({ item: { code, label } }) => (
            <View style={{ marginTop: spacing.xs }}>
              <Radio label={label} selected={value === code} onPress={() => select(code)} />
            </View>
          )}
        />
      </SafeAreaView>
    </Modal>
  );
}
