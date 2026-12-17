import { useTranslation } from 'react-i18next';
import { Button, FeedbackBanner, Radio, Section, Text } from '@bunny-talks/bunny-ui';
import { useAppearanceSettings } from './AppearanceProvider';

const choices = ['system', 'light', 'dark'] as const;

export function AppearanceSettings() {
  const { t } = useTranslation();
  const { preference, writeStatus, writeFailure, choose, retry } = useAppearanceSettings();

  return (
    <Section title={t(($) => $.appearance.title)}>
      {preference === null ? (
        <>
          <Text tone="textSecondary">{t(($) => $.appearance.unavailable)}</Text>
          <Button variant="neutral" label={t(($) => $.common.retry)} onPress={retry} />
        </>
      ) : (
        <>
          {choices.map((value) => (
            <Radio
              key={value}
              label={t(($) => $.appearance[value])}
              selected={preference === value}
              disabled={writeStatus === 'pending'}
              onPress={() => choose(value)}
            />
          ))}
          {writeStatus === 'failed' && (
            <FeedbackBanner
              key={writeFailure}
              message={t(($) => $.appearance.saveFailure)}
              dismissLabel={t(($) => $.common.dismiss)}
            />
          )}
        </>
      )}
    </Section>
  );
}
