import type { ImageSourcePropType } from 'react-native';

/* eslint-disable @typescript-eslint/no-require-imports -- Metro registers literal image assets. */
export const icons = {
  arrowRight: require('./lucide/arrow-right.png') as ImageSourcePropType,
  check: require('./lucide/check.png') as ImageSourcePropType,
  chevronLeft: require('./lucide/chevron-left.png') as ImageSourcePropType,
  compass: require('./lucide/compass.png') as ImageSourcePropType,
  eye: require('./lucide/eye.png') as ImageSourcePropType,
  eyeOff: require('./lucide/eye-off.png') as ImageSourcePropType,
  info: require('./lucide/info.png') as ImageSourcePropType,
  layers: require('./lucide/layers.png') as ImageSourcePropType,
  mail: require('./lucide/mail.png') as ImageSourcePropType,
  settings: require('./lucide/settings.png') as ImageSourcePropType,
};
/* eslint-enable @typescript-eslint/no-require-imports */
