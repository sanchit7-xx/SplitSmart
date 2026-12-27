import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useTheme } from '../../context/AppStateContext';
import { Radius, Spacing, Typography } from '../../theme';
import { SplitStatus, Transaction } from '../../types';
import { formatCurrency, formatDateTime } from '../../utils/formatters';
import { Badge, BadgeVariant } from './Badge';
import { CategoryIcon } from './CategoryIcon';

interface TransactionCardProps {
  transaction: Transaction;
  onPress: () => void;
  onQuickSplit?: () => void;
  compact?: boolean;
  selected?: boolean;
}

const SPLIT_STATUS_META: Record<SplitStatus, { label: string; variant: BadgeVariant }> = {
  waiting: { label: 'To Split', variant: 'coral' },
  split: { label: 'Split Added', variant: 'success' },
  personal: { label: 'Personal', variant: 'neutral' },
};

const MERCHANT_BRAND_COLORS: Record<string, { bg: string; fg: string }> = {
  zomato: { bg: '#E23744', fg: '#FFFFFF' },
  swiggy: { bg: '#FC8019', fg: '#FFFFFF' },
  blinkit: { bg: '#F8CB46', fg: '#1F2421' },
  uber: { bg: '#111111', fg: '#FFFFFF' },
  amazon: { bg: '#F59E0B', fg: '#111111' },
  starbucks: { bg: '#00704A', fg: '#FFFFFF' },
  netflix: { bg: '#111111', fg: '#E50914' },
  bigbasket: { bg: '#689F38', fg: '#FFFFFF' },
  abc: { bg: '#168A45', fg: '#FFFFFF' },
};

function getBrandStyle(merchantName: string) {
  const lower = merchantName.toLowerCase();
  for (const key of Object.keys(MERCHANT_BRAND_COLORS)) {
    if (lower.includes(key)) {
      return MERCHANT_BRAND_COLORS[key];
    }
  }
  return null;
}

export const TransactionCard: React.FC<TransactionCardProps> = ({
  transaction,
  onPress,
  onQuickSplit,
  compact = false,
  selected = false,
}) => {
  const { colors } = useTheme();
  const splitMeta = SPLIT_STATUS_META[transaction.splitStatus];
  const brandStyle = getBrandStyle(transaction.merchantName);

  return (
    <TouchableOpacity
      onPress={onPress}
      activeOpacity={0.78}
      style={[
        styles.card,
        compact && styles.cardCompact,
        {
          backgroundColor: selected ? colors.primarySoft : colors.surface,
          borderColor: selected ? colors.primary : colors.border,
        },
      ]}
    >
      <View style={styles.row}>
        {brandStyle ? (
          <View
            style={[
              styles.brandBadge,
              {
                width: compact ? 38 : 42,
                height: compact ? 38 : 42,
                backgroundColor: brandStyle.bg,
              },
            ]}
          >
            <Text style={[styles.brandInitial, { color: brandStyle.fg }]}>
              {transaction.merchantName.slice(0, 1).toUpperCase()}
            </Text>
          </View>
        ) : (
          <CategoryIcon category={transaction.category} size={compact ? 38 : 42} />
        )}

        <View style={styles.middle}>
          <View style={styles.topLine}>
            <Text style={[styles.merchant, { color: colors.text }]} numberOfLines={1}>
              {transaction.merchantName}
            </Text>
            <Text style={[styles.amount, { color: colors.text }]}>
              {formatCurrency(transaction.amount, transaction.currency)}
            </Text>
          </View>

          <View style={styles.bottomLine}>
            <Text style={[styles.metaText, { color: colors.textMuted }]} numberOfLines={1}>
              {transaction.category} · {formatDateTime(transaction.dateTime)}
            </Text>

            <View style={styles.statusRight}>
              {transaction.splitStatus === 'waiting' && onQuickSplit && !compact ? (
                <TouchableOpacity
                  onPress={onQuickSplit}
                  activeOpacity={0.78}
                  hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
                >
                  <Badge label={splitMeta.label} variant={splitMeta.variant} />
                </TouchableOpacity>
              ) : (
                <Badge label={splitMeta.label} variant={splitMeta.variant} />
              )}
              <Feather name="chevron-right" size={14} color={colors.textMuted} />
            </View>
          </View>
        </View>
      </View>
    </TouchableOpacity>
  );
};

const styles = StyleSheet.create({
  card: {
    borderRadius: Radius.lg,
    borderWidth: 1,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.md,
  },
  cardCompact: {
    borderRadius: Radius.md,
    paddingVertical: 10,
    paddingHorizontal: Spacing.md,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
  },
  brandBadge: {
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  brandInitial: {
    fontSize: 17,
    fontWeight: '800',
  },
  middle: {
    flex: 1,
    gap: 3,
  },
  topLine: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: Spacing.sm,
  },
  merchant: {
    ...Typography.h3,
    fontWeight: '600',
    flex: 1,
  },
  amount: {
    ...Typography.h3,
    fontWeight: '700',
  },
  bottomLine: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: Spacing.sm,
  },
  metaText: {
    ...Typography.caption,
    flex: 1,
  },
  statusRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
});
