import type { ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { radii } from '../styles/shapes';
import { spacing } from '../styles/spacing';
import { useTheme } from '../styles/theme';
import { typography } from '../styles/typography';

export function Section({ title, children }: { title: string; children: ReactNode }) {
  const { colors } = useTheme();
  return (
    <View style={[styles.section, { backgroundColor: colors.surface }]}>
      <Text role="heading" style={[typography.sectionHeading, { color: colors.text }]}>
        {title}
      </Text>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  section: { gap: spacing.sm, padding: spacing.md, borderRadius: radii.md },
});
