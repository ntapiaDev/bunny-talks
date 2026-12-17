import type { ImageSourcePropType } from 'react-native';

export const wordmark = {
  /* eslint-disable @typescript-eslint/no-require-imports -- Metro registers literal image assets. */
  light: require('./wordmark-light.png') as ImageSourcePropType,
  dark: require('./wordmark-dark.png') as ImageSourcePropType,
  /* eslint-enable @typescript-eslint/no-require-imports */
  aspectRatio: 704 / 243,
} as const;
