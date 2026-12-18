import { useSyncExternalStore } from 'react';
import { useTranslation } from 'react-i18next';
import { Button, FeedbackBanner, Radio, Section, Text } from '@bunny-talks/bunny-ui';
import {
  chooseAppearance,
  getAppearanceSnapshot,
  retryAppearance,
  subscribeAppearance,
} from './appearance';

const choices = ['system', 'light', 'dark'] as const;

export function AppearanceSettings() {
  const { t } = useTranslation();
  const { reading, writeStatus, writeFailure } = useSyncExternalStore(
    subscribeAppearance,
    getAppearanceSnapshot,
  );

  return (
    <Section title={t(($) => $.appearance.title)}>
      {reading.status === 'unavailable' ? (
        <>
          <Text tone="textSecondary">{t(($) => $.appearance.unavailable)}</Text>
          <Button variant="neutral" label={t(($) => $.common.retry)} onPress={retryAppearance} />
        </>
      ) : (
        <>
          {choices.map((value) => (
            <Radio
              key={value}
              label={t(($) => $.appearance[value])}
              selected={reading.preference === value}
              disabled={writeStatus === 'pending'}
              onPress={() => void chooseAppearance(value)}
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
