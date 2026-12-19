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
  verification: {
    aspectRatio: 598 / 487,
    light: require('./verification-email-jour.webp') as ImageSourcePropType,
    dark: require('./verification-email-nuit.webp') as ImageSourcePropType,
  },
  vault: {
    aspectRatio: 401 / 429,
    light: require('./creation-coffre-jour.webp') as ImageSourcePropType,
    dark: require('./creation-coffre-nuit.webp') as ImageSourcePropType,
  },
  backup: {
    aspectRatio: 395 / 273,
    light: require('./sauvegarde-cle-jour.webp') as ImageSourcePropType,
    dark: require('./sauvegarde-cle-nuit.webp') as ImageSourcePropType,
  },
  identity: {
    aspectRatio: 598 / 274,
    light: require('./identite-jour.webp') as ImageSourcePropType,
    dark: require('./identite-nuit.webp') as ImageSourcePropType,
  },
} as const;
/* eslint-enable @typescript-eslint/no-require-imports */
