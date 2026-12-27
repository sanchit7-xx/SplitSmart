import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, G } from 'react-native-svg';
import { useTheme } from '../../context/AppStateContext';
import { Spacing, Typography } from '../../theme';
import { CategoryBreakdownItem, CurrencyCode } from '../../types';
import { formatCurrency } from '../../utils/formatters';

interface CategoryDonutChartProps {
  data: CategoryBreakdownItem[];
  currency: CurrencyCode;
  size?: number;
  layout?: 'horizontal' | 'vertical';
  showAmounts?: boolean;
}

export const CategoryDonutChart: React.FC<CategoryDonutChartProps> = ({
  data,
  currency,
  size = 158,
  layout = 'horizontal',
  showAmounts = false,
}) => {
  const { colors } = useTheme();
  const total = data.reduce((sum, item) => sum + item.total, 0);
  const strokeWidth = Math.round(size * 0.145);
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const center = size / 2;

  let cumulativeOffset = 0;

  return (
    <View
      style={[
        styles.wrapper,
        layout === 'horizontal' ? styles.horizontal : styles.vertical,
      ]}
    >
      <View style={[styles.chartContainer, { width: size, height: size }]}>
        <Svg width={size} height={size}>
          <G rotation="-90" origin={`${center}, ${center}`}>
            <Circle
              cx={center}
              cy={center}
              r={radius}
              stroke={colors.surfaceSecondary}
              strokeWidth={strokeWidth}
              fill="transparent"
            />
            {total > 0 &&
              data.map((item) => {
                const sliceLength = (item.total / total) * circumference;
                const gap = data.length > 1 ? 2 : 0;
                const dashLength = Math.max(0, sliceLength - gap);
                const strokeDashoffset = -cumulativeOffset;
                cumulativeOffset += sliceLength;

                return (
                  <Circle
                    key={item.category}
                    cx={center}
                    cy={center}
                    r={radius}
                    stroke={item.color}
                    strokeWidth={strokeWidth}
                    strokeDasharray={`${dashLength} ${circumference}`}
                    strokeDashoffset={strokeDashoffset}
                    strokeLinecap="butt"
                    fill="transparent"
                  />
                );
              })}
          </G>
        </Svg>
        <View style={styles.centerOverlay}>
          <Text style={[styles.centerValue, { color: colors.text }]} numberOfLines={1}>
            {formatCurrency(total, currency)}
          </Text>
          <Text style={[styles.centerLabel, { color: colors.textMuted }]}>Total Spent</Text>
        </View>
      </View>

      <View style={[styles.legend, layout === 'horizontal' && styles.legendFlex]}>
        {data.map((item) => (
          <View key={item.category} style={styles.legendRow}>
            <View style={styles.legendLeft}>
              <View style={[styles.dot, { backgroundColor: item.color }]} />
              <Text style={[styles.legendLabel, { color: colors.text }]} numberOfLines={1}>
                {item.category}
              </Text>
            </View>
            <View style={styles.legendRight}>
              <Text style={[styles.legendPct, { color: colors.text }]}>
                {Math.round(item.percentage)}%
              </Text>
              {showAmounts ? (
                <Text style={[styles.legendAmt, { color: colors.textMuted }]}>
                  {formatCurrency(item.total, currency)}
                </Text>
              ) : null}
            </View>
          </View>
        ))}
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  wrapper: {
    alignItems: 'center',
    gap: Spacing.base,
  },
  horizontal: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    alignItems: 'center',
  },
  vertical: {
    flexDirection: 'column',
  },
  chartContainer: {
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  centerOverlay: {
    position: 'absolute',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: Spacing.md,
  },
  centerValue: {
    fontSize: 18,
    fontWeight: '800',
    letterSpacing: -0.3,
  },
  centerLabel: {
    ...Typography.micro,
    marginTop: 2,
  },
  legend: {
    width: '100%',
    gap: 10,
  },
  legendFlex: {
    flex: 1,
    minWidth: 160,
    width: undefined,
  },
  legendRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.sm,
  },
  legendLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flex: 1,
  },
  dot: {
    width: 9,
    height: 9,
    borderRadius: 4.5,
  },
  legendLabel: {
    ...Typography.caption,
    fontSize: 13,
    fontWeight: '500',
  },
  legendRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
  },
  legendPct: {
    ...Typography.caption,
    fontSize: 13,
    fontWeight: '700',
    minWidth: 34,
    textAlign: 'right',
  },
  legendAmt: {
    ...Typography.caption,
    minWidth: 68,
    textAlign: 'right',
  },
});
