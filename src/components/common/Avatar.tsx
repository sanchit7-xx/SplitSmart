import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../../context/AppStateContext';
import { getInitials } from '../../utils/formatters';

interface AvatarProps {
  name: string;
  color: string;
  size?: number;
  statusColor?: string;
}

export const Avatar: React.FC<AvatarProps> = ({
  name,
  color,
  size = 42,
  statusColor,
}) => {
  const { colors } = useTheme();
  const fontSize = Math.max(12, Math.round(size * 0.36));

  return (
    <View style={[styles.wrapper, { width: size, height: size }]}>
      <View
        style={[
          styles.circle,
          {
            width: size,
            height: size,
            borderRadius: size / 2,
            backgroundColor: color,
          },
        ]}
      >
        <Text style={[styles.initials, { fontSize }]}>{getInitials(name)}</Text>
      </View>
      {statusColor ? (
        <View
          style={[
            styles.statusDot,
            {
              backgroundColor: statusColor,
              borderColor: colors.surface,
              width: Math.max(10, Math.round(size * 0.28)),
              height: Math.max(10, Math.round(size * 0.28)),
              borderRadius: Math.max(5, Math.round(size * 0.14)),
            },
          ]}
        />
      ) : null}
    </View>
  );
};

const styles = StyleSheet.create({
  wrapper: {
    position: 'relative',
  },
  circle: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  initials: {
    color: '#FFFFFF',
    fontWeight: '700',
  },
  statusDot: {
    position: 'absolute',
    right: -1,
    bottom: -1,
    borderWidth: 2,
  },
});
