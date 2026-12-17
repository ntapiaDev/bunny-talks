import type { ImageSourcePropType } from 'react-native';

export const welcomeIllustration = {
  /* eslint-disable @typescript-eslint/no-require-imports -- Metro registers literal image assets. */
  light: require('./welcome-light.webp') as ImageSourcePropType,
  dark: require('./welcome-dark.webp') as ImageSourcePropType,
  /* eslint-enable @typescript-eslint/no-require-imports */
  aspectRatio: 941 / 1671,
} as const;
