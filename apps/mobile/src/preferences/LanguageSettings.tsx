import { useSyncExternalStore } from 'react';
import { useTranslation } from 'react-i18next';
import { Button, FeedbackBanner, Radio, Section, Text } from '@bunny-talks/bunny-ui';
import {
  chooseLanguage,
  getLanguagePreference,
  retryLanguagePreference,
  subscribeLanguagePreference,
} from './language';

const choices = [
  ['fr', 'Français'],
  ['en', 'English'],
] as const;

export function LanguageSettings() {
  const { t, i18n } = useTranslation();
  const language = useSyncExternalStore(subscribeLanguagePreference, getLanguagePreference);

  return (
    <Section title={t(($) => $.language.title)}>
      {language.status === 'unavailable' ? (
        <>
          <Text tone="textSecondary">{t(($) => $.language.unavailable)}</Text>
          <Button
            variant="neutral"
            label={t(($) => $.common.retry)}
            onPress={retryLanguagePreference}
          />
        </>
      ) : (
        <>
          {choices.map(([value, name]) => (
            <Radio
              key={value}
              label={name}
              selected={i18n.resolvedLanguage === value}
              disabled={language.writeStatus === 'pending'}
              onPress={() => void chooseLanguage(value)}
            />
          ))}
          {language.writeStatus === 'failed' && (
            <FeedbackBanner
              key={language.writeFailure}
              message={t(($) => $.language.saveFailure)}
              dismissLabel={t(($) => $.common.dismiss)}
            />
          )}
        </>
      )}
    </Section>
  );
}
