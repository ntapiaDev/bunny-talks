import type { ImageSourcePropType } from 'react-native';

/* eslint-disable @typescript-eslint/no-require-imports -- Metro registers literal image assets. */
export const horizontalWordmark = {
  light: require('./wordmark-light.png') as ImageSourcePropType,
  dark: require('./wordmark-dark.png') as ImageSourcePropType,
  aspectRatio: 704 / 243,
} as const;

export const stackedWordmark = {
  light: require('./wordmark-stacked-light.png') as ImageSourcePropType,
  dark: require('./wordmark-stacked-dark.png') as ImageSourcePropType,
  aspectRatio: 480 / 439,
} as const;
/* eslint-enable @typescript-eslint/no-require-imports */
