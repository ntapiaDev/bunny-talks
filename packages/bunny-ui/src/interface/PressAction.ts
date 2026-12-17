export type PressAction =
  { disabled: true; onPress?: never } | { disabled?: boolean; onPress: () => void };
