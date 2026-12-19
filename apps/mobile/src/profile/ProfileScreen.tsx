import { useRef, useState, useSyncExternalStore } from 'react';
import { useTranslation } from 'react-i18next';
import { Keyboard, useWindowDimensions, View } from 'react-native';
import { Button, Radio, spacing, Text, TextField } from '@bunny-talks/bunny-ui';
import { profileGenders, profileVisibilities } from '@bunny-talks/contracts';
import type { CreateProfile } from '@bunny-talks/validation';
import { createProfileSchema, profileCountries } from '@bunny-talks/validation';
import { accessProgress } from '../access/access-progress';
import { AccessFormScreen } from '../access/AccessFormScreen';
import { CountryPicker } from './CountryPicker';
import type { ProfileAccess } from './profile-access';
import { useProfileHandle } from './use-profile-handle';

export function ProfileScreen({
  access,
  lifetime,
  authorized,
  foreground,
  retry,
  onBack,
  onContinue,
}: {
  access: ProfileAccess;
  lifetime: AbortSignal | undefined;
  authorized: boolean;
  foreground: boolean;
  retry: () => void;
  onBack: () => void;
  onContinue: () => void;
}) {
  const { t, i18n } = useTranslation();
  const { width, fontScale } = useWindowDimensions();
  const confirmed = useSyncExternalStore(access.subscribe, access.getSnapshot);
  const [nickname, setNickname] = useState('');
  const [visibility, setVisibility] = useState<CreateProfile['visibility']>();
  const [gender, setGender] = useState<CreateProfile['gender']>();
  const [country, setCountry] = useState<CreateProfile['country']>();
  const [city, setCity] = useState('');
  const [selecting, setSelecting] = useState<'gender' | 'country'>();
  const [busy, setBusy] = useState(false);
  const [showErrors, setShowErrors] = useState(false);
  const [submitFeedback, setSubmitFeedback] = useState<
    'not-sent' | 'refused' | 'missing-after-check'
  >();
  const submitting = useRef(false);
  const active = Boolean(authorized && foreground && lifetime && !lifetime.aborted);
  const handle = useProfileHandle(
    access.checkHandle,
    active && confirmed === 'missing' && !busy ? lifetime : undefined,
  );
  const { status } = handle;
  const fieldLayout = {
    flexDirection: width >= 380 * fontScale ? 'row' : 'column',
    gap: spacing.sm,
  } as const;
  const input = createProfileSchema.safeParse({
    nickname,
    handle: handle.value,
    visibility,
    gender,
    country,
    city: city.trim() || undefined,
  });
  const invalid = (field: keyof CreateProfile) =>
    showErrors && !input.success && input.error.issues.some(({ path }) => path[0] === field);

  async function submit() {
    if (!active || !lifetime || submitting.current) return;
    if (confirmed === 'missing' && (!input.success || handle.status === 'unavailable')) {
      setShowErrors(true);
      return;
    }
    submitting.current = true;
    handle.pauseForSubmission();
    setBusy(true);
    setSubmitFeedback(undefined);
    Keyboard.dismiss();
    try {
      const result = await access.submit(
        confirmed === 'missing' && input.success ? input.data : undefined,
        lifetime,
      );
      if (lifetime.aborted) return;
      if (result === 'handle-unavailable') handle.reportConflict();
      else setSubmitFeedback(result);
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }

  return (
    <AccessFormScreen
      title={t(($) => $.profile.title)}
      illustration="identity"
      progress={{ current: accessProgress.identity, total: accessProgress.total }}
      onBack={onBack}
    >
      {!authorized ? (
        <Text accessibilityLiveRegion="polite">{t(($) => $.profile.accessRequired)}</Text>
      ) : confirmed === 'unobserved' || confirmed === 'loading' ? (
        <Text accessibilityLiveRegion="polite">{t(($) => $.profile.loading)}</Text>
      ) : confirmed === 'unavailable' ? (
        <>
          <Text accessibilityLiveRegion="polite" variant="secondary" tone="errorText">
            {t(($) => $.profile.loadFailed)}
          </Text>
          <Button
            variant="primary"
            label={t(($) => $.common.retry)}
            onPress={retry}
            disabled={!active}
          />
        </>
      ) : typeof confirmed !== 'string' ? (
        <>
          <Text accessibilityLiveRegion="polite">
            {t(($) => $.profile.confirmed, { nickname: confirmed.nickname })}
          </Text>
          <Button
            variant="primary"
            label={t(($) => $.access.continue)}
            endIcon="arrowRight"
            disabled={!active || busy}
            onPress={onContinue}
          />
        </>
      ) : confirmed === 'uncertain' ? (
        <>
          <Text accessibilityLiveRegion="polite">{t(($) => $.profile.verifyCreation)}</Text>
          <Button
            variant="primary"
            label={t(($) => $.profile.verify)}
            busy={busy}
            disabled={!active || busy}
            onPress={() => void submit()}
          />
        </>
      ) : (
        <>
          <TextField
            label={t(($) => $.profile.nickname)}
            value={nickname}
            editable={!busy}
            onChangeText={(text) => {
              setNickname(text);
              handle.suggestFrom(text);
            }}
            error={invalid('nickname') ? t(($) => $.profile.nicknameError) : undefined}
          />
          <TextField
            label={t(($) => $.profile.handle)}
            value={`@${handle.value}`}
            editable={!busy}
            autoCapitalize="none"
            autoCorrect={false}
            onChangeText={handle.edit}
            error={
              invalid('handle') || (handle.value !== '' && !handle.valid)
                ? t(($) => $.profile.availability.invalid)
                : undefined
            }
          />
          {status && (
            <Text accessibilityLiveRegion="polite">{t(($) => $.profile.availability[status])}</Text>
          )}
          <Text variant="emphasizedBody">{t(($) => $.profile.gender)}</Text>
          <Button
            variant="neutral"
            label={t(($) => $.profile.genders[gender ?? 'unspecified'])}
            disabled={busy}
            onPress={() => setSelecting(selecting === 'gender' ? undefined : 'gender')}
          />
          {selecting === 'gender' &&
            (['unspecified', ...profileGenders] as const).map((value) => (
              <Radio
                key={value}
                label={t(($) => $.profile.genders[value])}
                selected={value === (gender ?? 'unspecified')}
                disabled={busy}
                onPress={() => {
                  setGender(value === 'unspecified' ? undefined : value);
                  setSelecting(undefined);
                }}
              />
            ))}
          <View style={fieldLayout}>
            <View style={{ flex: 1, gap: spacing.xs }}>
              <Text variant="emphasizedBody">{t(($) => $.profile.country)}</Text>
              <Button
                variant="neutral"
                label={
                  country
                    ? profileCountries[country][i18n.resolvedLanguage === 'fr' ? 0 : 1]
                    : t(($) => $.profile.chooseCountry)
                }
                disabled={busy}
                onPress={() => setSelecting('country')}
              />
            </View>
            <View style={{ flex: 1 }}>
              <TextField
                label={t(($) => $.profile.city)}
                value={city}
                editable={!busy}
                onChangeText={setCity}
                error={invalid('city') ? t(($) => $.profile.cityError) : undefined}
              />
            </View>
          </View>
          {selecting === 'country' && (
            <CountryPicker
              value={country}
              select={(value) => {
                setCountry(value);
                setSelecting(undefined);
              }}
              onClose={() => setSelecting(undefined)}
            />
          )}
          <Text variant="emphasizedBody">{t(($) => $.profile.visibility)}</Text>
          <View accessibilityRole="radiogroup" style={fieldLayout}>
            {profileVisibilities.map((value) => (
              <View key={value} style={{ flex: 1 }}>
                <Radio
                  label={t(($) => $.profile.visibilityOptions[value])}
                  selected={visibility === value}
                  disabled={busy}
                  onPress={() => setVisibility(value)}
                />
              </View>
            ))}
          </View>
          {invalid('visibility') && (
            <Text accessibilityLiveRegion="polite" variant="secondary" tone="errorText">
              {t(($) => $.profile.visibilityError)}
            </Text>
          )}
          <Text tone="textSecondary">{t(($) => $.profile.contactsHint)}</Text>
          {submitFeedback && (
            <Text accessibilityLiveRegion="polite">
              {t(($) => $.profile.submission[submitFeedback])}
            </Text>
          )}
          <Button
            variant="primary"
            label={t(($) => $.access.continue)}
            endIcon="arrowRight"
            busy={busy}
            onPress={() => {
              void submit();
            }}
            disabled={busy || !active || handle.status === 'unavailable'}
          />
        </>
      )}
    </AccessFormScreen>
  );
}
