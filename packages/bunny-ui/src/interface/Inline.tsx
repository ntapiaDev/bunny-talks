import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';

export function Inline({
  children,
  gap,
  centered = false,
}: {
  children: ReactNode;
  gap: number;
  centered?: boolean;
}) {
  return (
    <View style={[styles.row, centered && styles.centered, { columnGap: gap }]}>{children}</View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center' },
  centered: { justifyContent: 'center' },
});
