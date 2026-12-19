// Within each family, higher numbers have lower relative luminance.
const palette = {
  blue: {
    50: '#EDF3FA',
    100: '#E7EFFB',
    150: '#DCE8F5',
    200: '#B4CEF6',
    250: '#B9CEE6',
    300: '#AAC6EB',
    350: '#87A8CE',
    375: '#7185A0',
    400: '#42699A',
    450: '#355E92',
    500: '#354F75',
    550: '#2C405B',
    600: '#2B3C55',
    650: '#202D40',
  },
  peach: {
    50: '#FAF2E9',
    100: '#F1E2D0',
    150: '#E2CBB0',
    200: '#E6BF9C',
    250: '#C3A17F',
    300: '#805A3D',
    350: '#493A32',
    400: '#332A27',
  },
  pink: {
    50: '#FBEFF3',
    100: '#F4DCE6',
    150: '#E9BBCF',
    200: '#E9AEC9',
    250: '#CD8FAA',
    300: '#904B6B',
    350: '#4C3543',
    400: '#352832',
  },
  sage: {
    50: '#EEF5EF',
    100: '#DCEBDF',
    150: '#BBD8C4',
    200: '#A8D4B5',
    250: '#8CB69A',
    300: '#416D53',
    350: '#30463A',
    400: '#23332C',
  },
  lavender: {
    50: '#F3EFFA',
    100: '#E7DFF4',
    150: '#CEC0E8',
    200: '#CDB8EE',
    250: '#AA94CE',
    300: '#73569D',
    350: '#41364F',
    400: '#2D293D',
  },
  neutral: {
    50: '#FFFEFC',
    100: '#FAF8F5',
    150: '#EAEFF6',
    200: '#E3E7ED',
    250: '#B6C2D3',
    300: '#536174',
    350: '#293749',
    400: '#182231',
  },
  green: {
    50: '#E6F3E9',
    100: '#A9DDB8',
    150: '#326B4D',
    200: '#253D30',
  },
  amber: {
    50: '#FFF0D9',
    100: '#F0CD91',
    150: '#85591D',
    200: '#493A25',
  },
  red: {
    50: '#FCE9EB',
    100: '#F3B1B6',
    150: '#A3404B',
    200: '#482D35',
  },
} as const;

type ThemeColors = Readonly<{
  background: string;
  surface: string;
  surfaceMuted: string;
  text: string;
  textSecondary: string;
  primary: string;
  onPrimary: string;
  disabledOutline: string;
  fieldOutline: string;
  errorBackground: string;
  errorText: string;
  sageText: string;
  pinkText: string;
  lavenderText: string;
  accents: Readonly<Record<'sage' | 'pink' | 'lavender', string>>;
}>;

export const colors = {
  light: {
    background: palette.blue[50],
    surface: palette.neutral[50],
    surfaceMuted: palette.blue[150],
    text: palette.neutral[350],
    textSecondary: palette.neutral[300],
    primary: palette.blue[400],
    onPrimary: palette.neutral[50],
    disabledOutline: palette.blue[350],
    fieldOutline: palette.blue[375],
    errorBackground: palette.red[50],
    errorText: palette.red[150],
    sageText: palette.sage[300],
    pinkText: palette.pink[300],
    lavenderText: palette.lavender[300],
    accents: { sage: palette.sage[100], pink: palette.pink[100], lavender: palette.lavender[100] },
  },
  dark: {
    background: palette.neutral[400],
    surface: palette.blue[650],
    surfaceMuted: palette.blue[550],
    text: palette.neutral[150],
    textSecondary: palette.neutral[250],
    primary: palette.blue[300],
    onPrimary: palette.neutral[400],
    disabledOutline: palette.neutral[300],
    fieldOutline: palette.blue[350],
    errorBackground: palette.red[200],
    errorText: palette.red[100],
    sageText: palette.sage[200],
    pinkText: palette.pink[200],
    lavenderText: palette.lavender[200],
    accents: { sage: palette.sage[350], pink: palette.pink[350], lavender: palette.lavender[350] },
  },
} as const satisfies Readonly<Record<'light' | 'dark', ThemeColors>>;
