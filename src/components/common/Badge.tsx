import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../../context/AppStateContext';
import { Radius, Spacing, Typography } from '../../theme';

export type BadgeVariant =
  | 'success'
  | 'warning'
  | 'danger'
  | 'coral'
  | 'info'
  | 'neutral'
  | 'primary';

interface BadgeProps {
  label: string;
  variant?: BadgeVariant;
}

export const Badge: React.FC<BadgeProps> = ({ label, variant = 'neutral' }) => {
  const { colors } = useTheme();

  const palette: Record<BadgeVariant, { bg: string; fg: string }> = {
    success: { bg: colors.successSoft, fg: colors.success },
    warning: { bg: colors.warningSoft, fg: colors.warning },
    danger: { bg: colors.dangerSoft, fg: colors.danger },
    coral: { bg: colors.coralSoft, fg: colors.coral },
    info: { bg: colors.infoSoft, fg: colors.info },
    primary: { bg: colors.primarySoft, fg: colors.primary },
    neutral: { bg: colors.surfaceSecondary, fg: colors.textSecondary },
  };

  const { bg, fg } = palette[variant];

  return (
    <View style={[styles.badge, { backgroundColor: bg }]}>
      <Text style={[styles.text, { color: fg }]} numberOfLines={1}>
        {label}
      </Text>
    </View>
  );
};

const styles = StyleSheet.create({
  badge: {
    paddingHorizontal: Spacing.sm,
    paddingVertical: 3,
    borderRadius: Radius.full,
    alignSelf: 'flex-start',
  },
  text: {
    ...Typography.micro,
  },
});
