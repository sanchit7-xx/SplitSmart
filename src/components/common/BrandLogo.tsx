import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';
import { useTheme } from '../../context/AppStateContext';

interface BrandLogoProps {
  size?: 'sm' | 'md' | 'lg';
  stacked?: boolean;
  showTagline?: boolean;
}

export const BrandLogo: React.FC<BrandLogoProps> = ({
  size = 'md',
  stacked = false,
  showTagline = false,
}) => {
  const { colors } = useTheme();
  const iconSize = size === 'lg' ? 68 : size === 'sm' ? 28 : 34;
  const fontSize = size === 'lg' ? 32 : size === 'sm' ? 19 : 21;

  return (
    <View style={[styles.container, stacked ? styles.stacked : styles.row]}>
      <Svg width={iconSize} height={iconSize} viewBox="0 0 48 48">
        {/* Back person */}
        <Circle cx="30" cy="17" r="6" fill={colors.primary} opacity={0.85} />
        <Path
          d="M21 34C21 28.8 25.1 25 30.2 25C35.3 25 39 28.8 39 34"
          fill={colors.primary}
          opacity={0.85}
        />
        {/* Front person */}
        <Circle cx="19" cy="15" r="7" fill={colors.primaryDark} />
        <Path
          d="M8 35C8 28.6 12.9 24 19.2 24C25.5 24 30 28.6 30 35"
          fill={colors.primary}
        />
        {/* Subtle white separation line */}
        <Path
          d="M26 11C28.8 11.8 30.5 14.3 30.5 17"
          stroke={colors.surface}
          strokeWidth={1.6}
          strokeLinecap="round"
          fill="none"
          opacity={0.5}
        />
      </Svg>

      <View style={stacked ? styles.textStacked : undefined}>
        <Text style={[styles.wordmark, { fontSize, color: colors.text }]}>
          Split<Text style={{ color: colors.primary }}>Smart</Text>
        </Text>
        {showTagline ? (
          <Text style={[styles.tagline, { color: colors.textMuted }]}>
            Detect · Split · Track
          </Text>
        ) : null}
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    alignItems: 'center',
  },
  row: {
    flexDirection: 'row',
    gap: 8,
  },
  stacked: {
    flexDirection: 'column',
    gap: 10,
  },
  textStacked: {
    alignItems: 'center',
  },
  wordmark: {
    fontWeight: '800',
    letterSpacing: -0.5,
  },
  tagline: {
    fontSize: 14,
    fontWeight: '500',
    marginTop: 4,
    letterSpacing: 0.4,
  },
});
