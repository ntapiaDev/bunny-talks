import { useEffect, useState } from 'react';
import { AppState } from 'react-native';
import { IconButton } from './IconButton';
import type { TextFieldProps } from './TextField';
import { TextField } from './TextField';

type PasswordFieldProps = Omit<
  TextFieldProps,
  'secureTextEntry' | 'accessory' | 'autoComplete' | 'autoCapitalize' | 'autoCorrect' | 'inputMode'
> & {
  autoComplete: 'current-password' | 'new-password' | 'off';
  showLabel: string;
  hideLabel: string;
};

export function PasswordField({
  showLabel,
  hideLabel,
  editable = true,
  onBlur,
  ...field
}: PasswordFieldProps) {
  const [visible, setVisible] = useState(false);
  const revealed = visible && editable;

  useEffect(() => {
    if (!visible) return;
    if (!editable) {
      setVisible(false);
      return;
    }

    const subscription = AppState.addEventListener('change', (state) => {
      if (state !== 'active') setVisible(false);
    });
    return () => subscription.remove();
  }, [editable, visible]);

  return (
    <TextField
      {...field}
      editable={editable}
      autoCapitalize="none"
      autoCorrect={false}
      secureTextEntry={!revealed}
      onBlur={(event) => {
        setVisible(false);
        onBlur?.(event);
      }}
      accessory={
        <IconButton
          icon={revealed ? 'eyeOff' : 'eye'}
          label={revealed ? hideLabel : showLabel}
          disabled={!editable}
          onPress={() => setVisible((previous) => !previous)}
        />
      }
    />
  );
}
