import type { ComponentProps } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert, Pressable, StyleSheet, View } from 'react-native';
import {
  Icon,
  PasswordField,
  radii,
  spacing,
  Stack,
  touchTargetSize,
  useTheme,
} from '@bunny-talks/bunny-ui';
import type { evaluateNewPassword } from './password-policy';

export function PasswordRequirements({
  evaluation,
  showError,
  ...field
}: Omit<ComponentProps<typeof PasswordField>, 'autoComplete' | 'hint' | 'error'> & {
  evaluation: ReturnType<typeof evaluateNewPassword>;
  showError: boolean;
}) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const label = t(($) => $.access.passwordRequirements.label);
  let status: string;
  if (evaluation.valid) {
    status = t(($) => $.access.passwordRequirements.accepted);
  } else if (evaluation.status === 'invalidFormat') {
    status = t(($) => $.access.passwordFormatError);
  } else {
    const missing = evaluation.criteria
      .filter(({ met }) => !met)
      .map(({ name }) => t(($) => $.access.passwordCriteria[name]));
    status = t(($) => $.access.passwordRequirements.missing, { criteria: missing.join(', ') });
  }

  return (
    <Stack gap={spacing.xs}>
      <PasswordField
        {...field}
        autoComplete="new-password"
        error={showError && !evaluation.valid ? status : undefined}
      />
      <View style={styles.row}>
        <View
          accessible
          role="progressbar"
          accessibilityLabel={label}
          accessibilityValue={{ text: status }}
          style={styles.bar}
        >
          {evaluation.criteria.map(({ name, met }) => (
            <View
              key={name}
              style={[
                styles.segment,
                { backgroundColor: met ? colors.primary : colors.surfaceMuted },
              ]}
            />
          ))}
        </View>
        <Pressable
          role="button"
          accessibilityLabel={t(($) => $.access.passwordRequirements.help)}
          onPress={() =>
            Alert.alert(
              label,
              t(($) => $.access.passwordRequirements.options),
              [{ text: t(($) => $.common.dismiss) }],
              { cancelable: true },
            )
          }
          style={({ pressed }) => [
            styles.help,
            pressed && { backgroundColor: colors.surfaceMuted },
          ]}
        >
          <Icon name="info" size={spacing.lg} tone="textSecondary" />
        </Pressable>
      </View>
    </Stack>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', columnGap: spacing.xs },
  bar: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'flex-start',
    columnGap: spacing.xs,
    alignSelf: 'stretch',
  },
  segment: {
    flex: 1,
    height: spacing.xs,
    borderRadius: radii.sm,
    marginTop: (spacing.lg - spacing.xs) / 2,
  },
  help: {
    width: touchTargetSize,
    height: touchTargetSize,
    borderRadius: radii.xl,
    alignItems: 'center',
  },
});
