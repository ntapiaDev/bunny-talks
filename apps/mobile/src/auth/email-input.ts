import type { TextInputProps } from 'react-native';

export const emailInput = {
  inputMode: 'email',
  autoCapitalize: 'none',
  autoCorrect: false,
  returnKeyType: 'next',
  submitBehavior: 'submit',
} as const satisfies TextInputProps;
