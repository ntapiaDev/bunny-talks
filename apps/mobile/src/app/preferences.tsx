import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { Button, Screen, spacing, Text } from '@bunny-talks/bunny-ui';
import { authentication, isAuthenticationForeground } from '../auth/product-authentication';
import { AppearanceSettings } from '../preferences/AppearanceSettings';
import { LanguageSettings } from '../preferences/LanguageSettings';

export default function Preferences() {
  const router = useRouter();
  const { t } = useTranslation();
  useFocusEffect(
    useCallback(() => {
      if (authentication.getSnapshot().session.status !== 'active') return undefined;
      return authentication.observeSession(isAuthenticationForeground);
    }, []),
  );

  return (
    <Screen gap={spacing.lg}>
      <Text variant="screenHeading">{t(($) => $.common.preferences)}</Text>
      <LanguageSettings />
      <AppearanceSettings />
      <Button
        variant="neutral"
        label={t(($) => $.common.back)}
        onPress={() => {
          if (router.canGoBack()) router.back();
          else router.replace('/');
        }}
      />
    </Screen>
  );
}
