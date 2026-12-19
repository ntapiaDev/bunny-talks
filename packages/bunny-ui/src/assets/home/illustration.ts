import type { ImageSourcePropType } from 'react-native';

/* eslint-disable @typescript-eslint/no-require-imports -- Metro registers literal image assets. */
export const homeIllustration = {
  light: require('./accueil-jour.jpg') as ImageSourcePropType,
  dark: require('./accueil-nuit.jpg') as ImageSourcePropType,
  aspectRatio: 2,
} as const;
export const homeWelcomeIllustration = {
  source: require('./bienvenue.png') as ImageSourcePropType,
  aspectRatio: 720 / 360,
} as const;
/* eslint-enable @typescript-eslint/no-require-imports */
