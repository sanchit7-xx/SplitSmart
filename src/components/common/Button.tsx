import React from 'react';
import {
  ActivityIndicator,
  StyleProp,
  StyleSheet,
  Text,
  TouchableOpacity,
  ViewStyle,
} from 'react-native';
import { useTheme } from '../../context/AppStateContext';
import { Radius, Spacing, Typography } from '../../theme';

type ButtonVariant = 'primary' | 'secondary' | 'outline' | 'ghost' | 'danger';

interface ButtonProps {
  title: string;
  onPress: () => void;
  variant?: ButtonVariant;
  disabled?: boolean;
  loading?: boolean;
  icon?: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  size?: 'sm' | 'md' | 'lg';
}

export const Button: React.FC<ButtonProps> = ({
  title,
  onPress,
  variant = 'primary',
  disabled = false,
  loading = false,
  icon,
  style,
  size = 'md',
}) => {
  const { colors } = useTheme();

  const height = size === 'sm' ? 36 : size === 'lg' ? 50 : 44;

  const getStyle = () => {
    switch (variant) {
      case 'primary':
        return {
          bg: colors.primary,
          fg: colors.primaryText,
          border: 'transparent',
        };
      case 'secondary':
        return {
          bg: colors.primarySoft,
          fg: colors.primary,
          border: colors.primary + '25',
        };
      case 'outline':
        return {
          bg: colors.surface,
          fg: colors.text,
          border: colors.border,
        };
      case 'ghost':
        return {
          bg: 'transparent',
          fg: colors.primary,
          border: 'transparent',
        };
      case 'danger':
        return {
          bg: colors.danger,
          fg: '#FFFFFF',
          border: 'transparent',
        };
    }
  };

  const palette = getStyle();
  const isDisabled = disabled || loading;

  return (
    <TouchableOpacity
      onPress={onPress}
      disabled={isDisabled}
      activeOpacity={0.82}
      accessibilityRole="button"
      accessibilityLabel={title}
      style={[
        styles.button,
        {
          height,
          backgroundColor: palette.bg,
          borderColor: palette.border,
          borderWidth: variant === 'outline' || variant === 'secondary' ? 1 : 0,
          opacity: isDisabled ? 0.52 : 1,
        },
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator size="small" color={palette.fg} />
      ) : (
        <>
          {icon}
          <Text
            style={[
              styles.label,
              {
                color: palette.fg,
                marginLeft: icon ? Spacing.sm : 0,
                fontSize: size === 'sm' ? 13 : size === 'lg' ? 15 : 14,
              },
            ]}
          >
            {title}
          </Text>
        </>
      )}
    </TouchableOpacity>
  );
};

const styles = StyleSheet.create({
  button: {
    borderRadius: Radius.md,
    paddingHorizontal: Spacing.base,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  label: {
    ...Typography.bodyMedium,
    fontWeight: '700',
  },
});
