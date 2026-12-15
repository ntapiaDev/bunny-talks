import { fontFaces } from '../../styles/typography';

// Metro resolves these literal requires to bundled asset IDs.
/* eslint-disable @typescript-eslint/no-require-imports */
export const fontAssets = {
  [fontFaces.nunitoSemiBold]: require('./nunito/Nunito-SemiBold.ttf'),
  [fontFaces.nunitoBold]: require('./nunito/Nunito-Bold.ttf'),
  [fontFaces.nunitoSansRegular]: require('./nunito-sans/NunitoSans-Regular.ttf'),
  [fontFaces.nunitoSansSemiBold]: require('./nunito-sans/NunitoSans-SemiBold.ttf'),
} satisfies Record<(typeof fontFaces)[keyof typeof fontFaces], number>;
/* eslint-enable @typescript-eslint/no-require-imports */
