import type { TFunction } from 'i18next';
import type { ComponentRef, Ref } from 'react';
import { useState } from 'react';
import type { TextInput } from 'react-native';
import { Modal, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  Checkbox,
  DateField,
  FormLink,
  Screen,
  spacing,
  Stack,
  Text,
  useTheme,
} from '@bunny-talks/bunny-ui';
import { syntheticRegistrationTermsVersion } from '@bunny-talks/validation';
import { AccessHeader } from '../access/AccessHeader';

export function SignupDetails({
  t,
  birthField,
  birthInput,
  onBirthChange,
  birthError,
  accepted,
  onAccept,
  showTermsError,
  enabled,
  busy,
}: {
  t: TFunction;
  birthField: Ref<ComponentRef<typeof TextInput>>;
  birthInput: string;
  onBirthChange: (value: string) => void;
  birthError: 'underage' | 'birthError' | undefined;
  accepted: boolean;
  onAccept: (value: boolean) => void;
  showTermsError: boolean;
  enabled: boolean;
  busy: boolean;
}) {
  const { colors } = useTheme();
  const [showTerms, setShowTerms] = useState(false);
  const closeTerms = () => setShowTerms(false);
  return (
    <>
      <DateField
        ref={birthField}
        label={t(($) => $.access.birthDate)}
        placeholder={t(($) => $.access.birthPlaceholder)}
        autoComplete="birthdate-full"
        returnKeyType="done"
        value={birthInput}
        editable={!busy}
        onChangeText={onBirthChange}
        hint={t(($) => $.access.birthHint)}
        error={birthError && t(($) => $.access[birthError])}
      />
      <View>
        <View style={styles.terms}>
          <Checkbox
            accessibilityLabel={t(($) => $.access.acceptTerms)}
            checked={accepted}
            disabled={!enabled}
            onChange={onAccept}
          />
          <FormLink
            prompt={t(($) => $.access.accept)}
            onPromptPress={() => {
              if (enabled) onAccept(!accepted);
            }}
            label={t(($) => $.access.terms)}
            disabled={busy}
            onPress={() => setShowTerms(true)}
          />
        </View>
        {showTermsError && (
          <Text accessibilityLiveRegion="polite" variant="secondary" tone="errorText">
            {t(($) => $.access.termsError)}
          </Text>
        )}
      </View>
      {showTerms && (
        <Modal onRequestClose={closeTerms}>
          <SafeAreaView style={{ flex: 1, backgroundColor: colors.background }}>
            <Screen>
              <AccessHeader onBack={closeTerms} />
              <Stack gap={spacing.md}>
                <Text variant="screenHeading">{t(($) => $.registration.termsTitle)}</Text>
                <Text>{t(($) => $.registration.termsBody)}</Text>
                <Text variant="secondary">{syntheticRegistrationTermsVersion}</Text>
              </Stack>
            </Screen>
          </SafeAreaView>
        </Modal>
      )}
    </>
  );
}

const styles = StyleSheet.create({
  terms: { flexDirection: 'row', alignItems: 'center' },
});
