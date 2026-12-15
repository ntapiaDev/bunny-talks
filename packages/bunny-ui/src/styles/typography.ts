import type { TextStyle } from 'react-native';

// Use the PostScript names so the same styles can address native embedded faces.
export const fontFaces = {
  nunitoSemiBold: 'Nunito-SemiBold',
  nunitoBold: 'Nunito-Bold',
  nunitoSansRegular: 'NunitoSans-Regular',
  nunitoSansSemiBold: 'NunitoSans-SemiBold',
} as const;

const fontSize = { xs: 12, sm: 14, md: 16, lg: 20, xl: 24, xxl: 32 } as const;
const fontWeight = { regular: '400', semiBold: '600', bold: '700' } as const;

const titleFace = { fontFamily: fontFaces.nunitoBold, fontWeight: fontWeight.bold };
const labelFace = { fontFamily: fontFaces.nunitoSemiBold, fontWeight: fontWeight.semiBold };
const bodyFace = { fontFamily: fontFaces.nunitoSansRegular, fontWeight: fontWeight.regular };

export const typography = {
  title: { ...titleFace, fontSize: fontSize.xxl, lineHeight: 40 },
  screenHeading: { ...titleFace, fontSize: fontSize.xl, lineHeight: 32 },
  sectionHeading: { ...titleFace, fontSize: fontSize.lg, lineHeight: 26 },
  button: { ...labelFace, fontSize: fontSize.md, lineHeight: 22 },
  label: { ...labelFace, fontSize: fontSize.sm, lineHeight: 20 },
  selectedLabel: { ...titleFace, fontSize: fontSize.sm, lineHeight: 20 },
  body: { ...bodyFace, fontSize: fontSize.md, lineHeight: 24 },
  emphasizedBody: {
    fontFamily: fontFaces.nunitoSansSemiBold,
    fontWeight: fontWeight.semiBold,
    fontSize: fontSize.md,
    lineHeight: 24,
  },
  secondary: { ...bodyFace, fontSize: fontSize.sm, lineHeight: 20 },
  metadata: { ...bodyFace, fontSize: fontSize.xs, lineHeight: 16 },
} as const satisfies Record<string, TextStyle>;
