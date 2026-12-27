import React, { useState } from 'react';
import { LayoutChangeEvent, StyleSheet, Text, View } from 'react-native';
import Svg, { Defs, Line, LinearGradient, Rect, Stop, Text as SvgText } from 'react-native-svg';
import { useTheme } from '../../context/AppStateContext';
import { Spacing, Typography } from '../../theme';
import { CurrencyCode, WeeklyTrendPoint } from '../../types';
import { formatCurrency } from '../../utils/formatters';

interface WeeklyTrendChartProps {
  data: WeeklyTrendPoint[];
  currency: CurrencyCode;
}

export const WeeklyTrendChart: React.FC<WeeklyTrendChartProps> = ({ data, currency }) => {
  const { colors } = useTheme();
  const [chartWidth, setChartWidth] = useState(300);

  const onLayout = (e: LayoutChangeEvent) => {
    const w = Math.max(220, Math.floor(e.nativeEvent.layout.width));
    if (w !== chartWidth) setChartWidth(w);
  };

  const height = 160;
  const topPad = 20;
  const bottomPad = 26;
  const plotHeight = height - topPad - bottomPad;
  const maxVal = Math.max(1, ...data.map((d) => d.total));
  const stepWidth = chartWidth / Math.max(1, data.length);
  const barWidth = Math.min(36, Math.max(16, stepWidth * 0.52));

  const weeklyTotal = data.reduce((sum, p) => sum + p.total, 0);
  const dailyAvg = data.length > 0 ? weeklyTotal / data.length : 0;

  return (
    <View style={styles.container} onLayout={onLayout}>
      <Svg width={chartWidth} height={height}>
        <Defs>
          <LinearGradient id="weeklyBarActive" x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor={colors.primary} stopOpacity="1" />
            <Stop offset="1" stopColor="#7FD69F" stopOpacity="0.9" />
          </LinearGradient>
          <LinearGradient id="weeklyBarMuted" x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor="#7FD69F" stopOpacity="0.95" />
            <Stop offset="1" stopColor={colors.primarySoft} stopOpacity="0.9" />
          </LinearGradient>
        </Defs>

        {[0, 0.5, 1].map((r) => {
          const y = topPad + plotHeight * (1 - r);
          return (
            <Line
              key={r}
              x1={0}
              y1={y}
              x2={chartWidth}
              y2={y}
              stroke={colors.borderSubtle}
              strokeWidth={1}
              strokeDasharray="4 4"
            />
          );
        })}

        {data.map((pt, idx) => {
          const barHeight = Math.max(6, (pt.total / maxVal) * plotHeight);
          const x = idx * stepWidth + (stepWidth - barWidth) / 2;
          const y = topPad + plotHeight - barHeight;
          const isLatest = idx === data.length - 1;

          return (
            <React.Fragment key={`${pt.label}-${idx}`}>
              <Rect
                x={x}
                y={y}
                width={barWidth}
                height={barHeight}
                rx={6}
                fill={isLatest ? 'url(#weeklyBarActive)' : 'url(#weeklyBarMuted)'}
              />
              <SvgText
                x={x + barWidth / 2}
                y={height - 6}
                fontSize={11}
                fill={isLatest ? colors.text : colors.textMuted}
                fontWeight={isLatest ? '700' : '500'}
                textAnchor="middle"
              >
                {pt.label}
              </SvgText>
            </React.Fragment>
          );
        })}
      </Svg>

      <View style={styles.statsRow}>
        <View>
          <Text style={[styles.statLabel, { color: colors.textMuted }]}>7-Day Total</Text>
          <Text style={[styles.statValue, { color: colors.text }]}>
            {formatCurrency(weeklyTotal, currency)}
          </Text>
        </View>
        <View style={styles.statRight}>
          <Text style={[styles.statLabel, { color: colors.textMuted }]}>Daily Average</Text>
          <Text style={[styles.statValue, { color: colors.text }]}>
            {formatCurrency(dailyAvg, currency)}
          </Text>
        </View>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    width: '100%',
  },
  statsRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: Spacing.sm,
  },
  statRight: {
    alignItems: 'flex-end',
  },
  statLabel: {
    ...Typography.caption,
  },
  statValue: {
    ...Typography.bodyMedium,
    fontWeight: '700',
    marginTop: 2,
  },
});
