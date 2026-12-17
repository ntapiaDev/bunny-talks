import type { ReactNode } from 'react';
import type { StyleProp, ViewStyle } from 'react-native';
import { View } from 'react-native';

export function Stack({
  children,
  gap,
  style,
}: {
  children: ReactNode;
  gap: number;
  style?: StyleProp<ViewStyle>;
}) {
  return <View style={[style, { rowGap: gap }]}>{children}</View>;
}
