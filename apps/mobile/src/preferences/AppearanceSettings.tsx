import { useTranslation } from 'react-i18next';
import { Text } from 'react-native';
import { Button, FeedbackBanner, typography, useTheme } from '@bunny-talks/bunny-ui';
import { useAppearanceSettings } from './AppearanceProvider';
import { PreferenceGroup, PreferenceRadio } from './PreferenceControls';

const choices = ['system', 'light', 'dark'] as const;

export function AppearanceSettings() {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const { preference, writeStatus, choose, retry } = useAppearanceSettings();

  return (
    <PreferenceGroup title={t(($) => $.appearance.title)}>
      {preference === null ? (
        <>
          <Text style={[typography.body, { color: colors.textSecondary }]}>
            {t(($) => $.appearance.unavailable)}
          </Text>
          <Button variant="neutral" label={t(($) => $.common.retry)} onPress={retry} />
        </>
      ) : (
        <>
          {choices.map((value) => (
            <PreferenceRadio
              key={value}
              label={t(($) => $.appearance[value])}
              selected={preference === value}
              disabled={writeStatus === 'pending'}
              onPress={() => choose(value)}
            />
          ))}
          {writeStatus === 'failed' && (
            <FeedbackBanner
              message={t(($) => $.appearance.saveFailure)}
              dismissLabel={t(($) => $.common.dismiss)}
            />
          )}
        </>
      )}
    </PreferenceGroup>
  );
}
