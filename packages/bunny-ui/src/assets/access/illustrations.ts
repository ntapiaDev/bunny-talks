import type { ImageSourcePropType } from 'react-native';

/* eslint-disable @typescript-eslint/no-require-imports -- Metro registers literal image assets. */
export const accessIllustrations = {
  login: {
    aspectRatio: 598 / 472,
    light: require('./connexion-jour.webp') as ImageSourcePropType,
    dark: require('./connexion-nuit.webp') as ImageSourcePropType,
  },
  registration: {
    aspectRatio: 598 / 366,
    light: require('./inscription-jour.webp') as ImageSourcePropType,
    dark: require('./inscription-nuit.webp') as ImageSourcePropType,
  },
  identity: {
    aspectRatio: 598 / 274,
    light: require('./identite-jour.webp') as ImageSourcePropType,
    dark: require('./identite-nuit.webp') as ImageSourcePropType,
  },
} as const;
/* eslint-enable @typescript-eslint/no-require-imports */
