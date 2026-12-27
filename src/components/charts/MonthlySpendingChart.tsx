import React, { useState } from 'react';
import { LayoutChangeEvent, StyleSheet, Text, View } from 'react-native';
import Svg, { Defs, Line, LinearGradient, Rect, Stop, Text as SvgText } from 'react-native-svg';
import { useTheme } from '../../context/AppStateContext';
import { Spacing, Typography } from '../../theme';
import { CurrencyCode, MonthlySpendingPoint } from '../../types';
import { formatCurrency } from '../../utils/formatters';

interface MonthlySpendingChartProps {
  data: MonthlySpendingPoint[];
  currency: CurrencyCode;
}

export const MonthlySpendingChart: React.FC<MonthlySpendingChartProps> = ({
  data,
  currency,
}) => {
  const { colors } = useTheme();
  const [chartWidth, setChartWidth] = useState(300);

  const onLayout = (e: LayoutChangeEvent) => {
    const w = Math.max(220, Math.floor(e.nativeEvent.layout.width));
    if (w !== chartWidth) setChartWidth(w);
  };

  const height = 180;
  const topPadding = 24;
  const bottomPadding = 28;
  const plotHeight = height - topPadding - bottomPadding;
  const maxValue = Math.max(1, ...data.map((d) => d.total));
  const stepWidth = chartWidth / Math.max(1, data.length);
  const barWidth = Math.min(34, Math.max(18, stepWidth * 0.48));

  const formatCompact = (value: number) => {
    if (value >= 1000) {
      return `${(value / 1000).toFixed(value % 1000 === 0 ? 0 : 1)}k`;
    }
    return String(Math.round(value));
  };

  return (
    <View style={styles.container} onLayout={onLayout}>
      <Svg width={chartWidth} height={height}>
        <Defs>
          <LinearGradient id="barGradActive" x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor={colors.primary} stopOpacity="1" />
            <Stop offset="1" stopColor="#7FD69F" stopOpacity="0.85" />
          </LinearGradient>
          <LinearGradient id="barGradMuted" x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor="#7ED69F" stopOpacity="0.95" />
            <Stop offset="1" stopColor={colors.primarySoft} stopOpacity="0.9" />
          </LinearGradient>
        </Defs>

        {[0.25, 0.5, 0.75, 1].map((ratio) => {
          const y = topPadding + plotHeight * (1 - ratio);
          return (
            <Line
              key={ratio}
              x1={0}
              y1={y}
              x2={chartWidth}
              y2={y}
              stroke={colors.borderSubtle}
              strokeDasharray="4 4"
              strokeWidth={1}
            />
          );
        })}

        {data.map((point, index) => {
          const barHeight = Math.max(6, (point.total / maxValue) * plotHeight);
          const x = index * stepWidth + (stepWidth - barWidth) / 2;
          const y = topPadding + (plotHeight - barHeight);
          const isLatest = index === data.length - 1;

          return (
            <React.Fragment key={point.monthKey}>
              <Rect
                x={x}
                y={y}
                width={barWidth}
                height={barHeight}
                rx={6}
                fill={isLatest ? 'url(#barGradActive)' : 'url(#barGradMuted)'}
              />
              <SvgText
                x={x + barWidth / 2}
                y={Math.max(12, y - 6)}
                fontSize={10}
                fontWeight="700"
                fill={isLatest ? colors.primaryDark : colors.textMuted}
                textAnchor="middle"
              >
                {formatCompact(point.total)}
              </SvgText>
              <SvgText
                x={x + barWidth / 2}
                y={height - 8}
                fontSize={11}
                fontWeight={isLatest ? '700' : '500'}
                fill={isLatest ? colors.text : colors.textMuted}
                textAnchor="middle"
              >
                {point.label}
              </SvgText>
            </React.Fragment>
          );
        })}
      </Svg>

      {data.length > 0 ? (
        <View style={styles.footerRow}>
          <Text style={[styles.footerText, { color: colors.textMuted }]}>
            Latest month ({data[data.length - 1].label}):
          </Text>
          <Text style={[styles.footerValue, { color: colors.text }]}>
            {formatCurrency(data[data.length - 1].total, currency)}
          </Text>
        </View>
      ) : null}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    width: '100%',
  },
  footerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: Spacing.sm,
  },
  footerText: {
    ...Typography.caption,
  },
  footerValue: {
    ...Typography.bodyMedium,
    fontWeight: '700',
  },
});
