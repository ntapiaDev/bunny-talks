import { useSyncExternalStore } from 'react';
import { useTranslation } from 'react-i18next';
import { Text } from 'react-native';
import { Button, FeedbackBanner, typography, useTheme } from '@bunny-talks/bunny-ui';
import {
  chooseLanguage,
  getLanguagePreference,
  retryLanguagePreference,
  subscribeLanguagePreference,
} from './language';
import { PreferenceGroup, PreferenceRadio } from './PreferenceControls';

const choices = [
  ['fr', 'Français'],
  ['en', 'English'],
] as const;

export function LanguageSettings() {
  const { t, i18n } = useTranslation();
  const { colors } = useTheme();
  const language = useSyncExternalStore(subscribeLanguagePreference, getLanguagePreference);

  return (
    <PreferenceGroup title={t(($) => $.language.title)}>
      {language.status === 'unavailable' ? (
        <>
          <Text style={[typography.body, { color: colors.textSecondary }]}>
            {t(($) => $.language.unavailable)}
          </Text>
          <Button
            variant="neutral"
            label={t(($) => $.common.retry)}
            onPress={retryLanguagePreference}
          />
        </>
      ) : (
        <>
          {choices.map(([value, name]) => (
            <PreferenceRadio
              key={value}
              label={name}
              selected={i18n.resolvedLanguage === value}
              disabled={language.writeStatus === 'pending'}
              onPress={() => void chooseLanguage(value)}
            />
          ))}
          {language.writeStatus === 'failed' && (
            <FeedbackBanner
              message={t(($) => $.language.saveFailure)}
              dismissLabel={t(($) => $.common.dismiss)}
            />
          )}
        </>
      )}
    </PreferenceGroup>
  );
}
