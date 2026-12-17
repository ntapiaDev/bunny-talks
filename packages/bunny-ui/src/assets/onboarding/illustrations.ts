import type { ImageSourcePropType } from 'react-native';

export const onboardingIllustrationRatio = 3 / 4;

/* eslint-disable @typescript-eslint/no-require-imports -- Metro registers literal image assets. */
export const onboardingIllustrations = {
  discover: {
    light: require('./decouvrir-jour.webp') as ImageSourcePropType,
    dark: require('./decouvrir-nuit.webp') as ImageSourcePropType,
  },
  correspond: {
    light: require('./correspondre-jour.webp') as ImageSourcePropType,
    dark: require('./correspondre-nuit.webp') as ImageSourcePropType,
  },
  share: {
    light: require('./partager-jour.webp') as ImageSourcePropType,
    dark: require('./partager-nuit.webp') as ImageSourcePropType,
  },
} as const;
/* eslint-enable @typescript-eslint/no-require-imports */
