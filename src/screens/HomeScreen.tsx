import React, { useMemo } from 'react';
import {
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { CompositeNavigationProp, useNavigation } from '@react-navigation/native';
import { BottomTabNavigationProp } from '@react-navigation/bottom-tabs';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import Svg, { Rect } from 'react-native-svg';
import { Feather } from '@expo/vector-icons';
import { CategoryDonutChart } from '../components/charts';
import {
  Avatar,
  Card,
  EmptyState,
  ErrorState,
  LoadingState,
  TransactionCard,
} from '../components/common';
import { useAppState, useTheme } from '../context/AppStateContext';
import { REFERENCE_CURRENT_DATE } from '../data/mockData';
import { useResponsive } from '../hooks/useResponsive';
import { MainTabParamList, RootStackParamList } from '../navigation/types';
import { Radius, Spacing, Typography } from '../theme';
import { formatCurrency } from '../utils/formatters';
import {
  computeCategoryBreakdown,
  computeDashboardSummary,
} from '../utils/transactionFilters';

type HomeNavProp = CompositeNavigationProp<
  BottomTabNavigationProp<MainTabParamList, 'Home'>,
  NativeStackNavigationProp<RootStackParamList>
>;

export const HomeScreen: React.FC = () => {
  const navigation = useNavigation<HomeNavProp>();
  const { state, setFilters, simulateRefresh, simulateError } = useAppState();
  const { colors } = useTheme();
  const { isMobile, isTablet, isDesktop, horizontalPadding, contentMaxWidth } = useResponsive();
  const currency = state.settings.currency;

  const summary = useMemo(
    () => computeDashboardSummary(state.transactions, state.friends, REFERENCE_CURRENT_DATE),
    [state.transactions, state.friends]
  );

  const categoryBreakdown = useMemo(
    () => computeCategoryBreakdown(state.transactions, REFERENCE_CURRENT_DATE),
    [state.transactions]
  );

  const waitingTransactions = useMemo(
    () =>
      state.transactions
        .filter((tx) => tx.splitStatus === 'waiting')
        .sort((a, b) => new Date(b.dateTime).getTime() - new Date(a.dateTime).getTime()),
    [state.transactions]
  );

  const recentTransactions = useMemo(
    () =>
      [...state.transactions]
        .sort((a, b) => new Date(b.dateTime).getTime() - new Date(a.dateTime).getTime())
        .slice(0, isDesktop ? 5 : 4),
    [state.transactions, isDesktop]
  );

  const firstName = state.user.name.split(' ')[0] || 'there';

  const handleViewWaitingToSplit = () => {
    setFilters({ splitStatus: 'waiting', searchQuery: '', category: 'All', dateRange: 'all' });
    navigation.navigate('Transactions');
  };

  if (state.error) {
    return (
      <SafeAreaView style={[styles.safe, { backgroundColor: colors.background }]}>
        <ErrorState
          message={state.error}
          onRetry={() => {
            simulateError(null);
            simulateRefresh();
          }}
        />
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: colors.background }]} edges={['top']}>
      <ScrollView
        contentContainerStyle={[
          styles.scrollContent,
          {
            paddingHorizontal: horizontalPadding,
            maxWidth: isDesktop || isTablet ? contentMaxWidth : undefined,
            width: '100%',
            alignSelf: 'center',
          },
        ]}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={state.isLoading}
            onRefresh={simulateRefresh}
            tintColor={colors.primary}
          />
        }
      >
        {/* Top Greeting Header */}
        <View style={styles.topHeader}>
          <View style={styles.greetingBlock}>
            <Text style={[styles.greetingTitle, { color: colors.text }]}>
              Hi, {firstName}
            </Text>
            <Text style={[styles.greetingSub, { color: colors.textMuted }]}>
              Here&apos;s your expense summary
            </Text>
          </View>

          <View style={styles.headerActions}>
            <View
              style={[
                styles.monthPill,
                { backgroundColor: colors.surface, borderColor: colors.border },
              ]}
            >
              <Text style={[styles.monthPillText, { color: colors.text }]}>Dec 2026</Text>
              <Feather name="chevron-down" size={14} color={colors.textMuted} />
            </View>

            {isDesktop || isTablet ? (
              <TouchableOpacity
                onPress={() => navigation.navigate('NotificationDetection')}
                accessibilityLabel="Payment alerts"
                style={[
                  styles.iconCircle,
                  { backgroundColor: colors.surface, borderColor: colors.border },
                ]}
              >
                <Feather name="bell" size={17} color={colors.text} />
              </TouchableOpacity>
            ) : null}

            <TouchableOpacity
              onPress={() => navigation.navigate('Profile')}
              accessibilityLabel="Open profile"
            >
              <Avatar name={state.user.name} color={colors.primary} size={38} />
            </TouchableOpacity>
          </View>
        </View>

        {state.isLoading ? (
          <LoadingState message="Refreshing dashboard..." />
        ) : (
          <>
            {/* Summary Row: Hero Total Spent + 3 KPI Cards */}
            <View style={[styles.summaryGrid, isDesktop && styles.summaryGridDesktop]}>
              {/* Hero Total Spent Card (green on mobile, crisp light-green accent on desktop matching reference) */}
              <View
                style={[
                  styles.heroCard,
                  isDesktop
                    ? {
                        flex: 1.55,
                        backgroundColor: colors.primarySoft,
                        borderColor: colors.primary + '33',
                        borderWidth: 1,
                      }
                    : {
                        backgroundColor: colors.primary,
                      },
                ]}
              >
                <View style={styles.heroLeft}>
                  <Text
                    style={[
                      styles.heroLabel,
                      { color: isDesktop ? colors.primaryDark : '#DCFCE7' },
                    ]}
                  >
                    Total Spent
                  </Text>
                  <Text
                    style={[
                      styles.heroAmount,
                      { color: isDesktop ? colors.text : '#FFFFFF' },
                    ]}
                  >
                    {formatCurrency(summary.totalExpensesThisMonth, currency)}
                  </Text>
                  <View
                    style={[
                      styles.trendChip,
                      {
                        backgroundColor: isDesktop
                          ? '#FFFFFF'
                          : 'rgba(255,255,255,0.18)',
                      },
                    ]}
                  >
                    <Feather
                      name="trending-up"
                      size={12}
                      color={isDesktop ? colors.primary : '#FFFFFF'}
                    />
                    <Text
                      style={[
                        styles.trendText,
                        { color: isDesktop ? colors.primary : '#FFFFFF' },
                      ]}
                    >
                      {waitingTransactions.length} waiting to split
                    </Text>
                  </View>
                </View>

                <View style={styles.miniBars}>
                  <Svg width={94} height={64} viewBox="0 0 94 64">
                    {[18, 28, 36, 48, 58].map((h, i) => (
                      <Rect
                        key={i}
                        x={i * 19}
                        y={64 - h}
                        width={12}
                        height={h}
                        rx={4}
                        fill={
                          isDesktop
                            ? i === 4
                              ? colors.primary
                              : colors.primary + '70'
                            : i === 4
                              ? '#86EFAC'
                              : 'rgba(255,255,255,0.38)'
                        }
                      />
                    ))}
                  </Svg>
                </View>
              </View>

              {/* 3 Stat Cards: You Paid | Net Balance (matches Splitwise) | Pending Details */}
              <View style={[styles.kpiRow, isDesktop && styles.kpiRowDesktop]}>
                <KpiCard
                  label="You Paid"
                  value={formatCurrency(summary.totalPaidByUserThisMonth, currency)}
                  icon="trending-up"
                  iconColor={colors.primary}
                  iconBg={colors.primarySoft}
                  onPress={() => navigation.navigate('Transactions')}
                />
                <KpiCard
                  label="You Owe"
                  value={
                    summary.netPendingBalance < 0
                      ? formatCurrency(Math.abs(summary.netPendingBalance), currency)
                      : formatCurrency(0, currency)
                  }
                  sub={
                    summary.youOwe > 0
                      ? `Gross ${formatCurrency(summary.youOwe, currency)}`
                      : undefined
                  }
                  icon="arrow-up-right"
                  iconColor={colors.coral}
                  iconBg={colors.coralSoft}
                  onPress={() => navigation.navigate('Friends')}
                />
                <KpiCard
                  label="You'll Get"
                  value={
                    summary.netPendingBalance > 0
                      ? formatCurrency(summary.netPendingBalance, currency)
                      : formatCurrency(0, currency)
                  }
                  sub={
                    summary.owedToYou > 0 && summary.youOwe > 0
                      ? `Gross ${formatCurrency(summary.owedToYou, currency)}`
                      : undefined
                  }
                  icon="arrow-down-left"
                  iconColor="#0284C7"
                  iconBg="#E0F2FE"
                  onPress={() => navigation.navigate('Friends')}
                />
              </View>
            </View>

            {/* Quick Action Strip on Mobile for fast access to Friends & Detection */}
            {isMobile ? (
              <View style={styles.quickActions}>
                <TouchableOpacity
                  onPress={() => navigation.navigate('Friends')}
                  activeOpacity={0.8}
                  style={[
                    styles.quickChip,
                    { backgroundColor: colors.surface, borderColor: colors.border },
                  ]}
                >
                  <Feather name="users" size={14} color={colors.primary} />
                  <Text style={[styles.quickChipText, { color: colors.text }]}>Friends</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={handleViewWaitingToSplit}
                  activeOpacity={0.8}
                  style={[
                    styles.quickChip,
                    { backgroundColor: colors.surface, borderColor: colors.border },
                  ]}
                >
                  <Feather name="clock" size={14} color={colors.coral} />
                  <Text style={[styles.quickChipText, { color: colors.text }]}>
                    To Split ({waitingTransactions.length})
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={() => navigation.navigate('NotificationDetection')}
                  activeOpacity={0.8}
                  style={[
                    styles.quickChip,
                    { backgroundColor: colors.surface, borderColor: colors.border },
                  ]}
                >
                  <Feather name="zap" size={14} color={colors.primary} />
                  <Text style={[styles.quickChipText, { color: colors.text }]}>Alerts</Text>
                </TouchableOpacity>
              </View>
            ) : null}

            {/* Actionable Payment Detected Banner if waiting transactions exist */}
            {waitingTransactions.length > 0 ? (
              <TouchableOpacity
                onPress={() =>
                  navigation.navigate('SplitTransaction', {
                    transactionId: waitingTransactions[0].id,
                  })
                }
                activeOpacity={0.86}
                style={[
                  styles.detectedBanner,
                  { backgroundColor: colors.primarySoft, borderColor: colors.primary + '38' },
                ]}
              >
                <View style={[styles.detectedIcon, { backgroundColor: colors.primary }]}>
                  <Feather name="check" size={16} color="#FFFFFF" />
                </View>
                <View style={styles.detectedBody}>
                  <Text style={[styles.detectedTitle, { color: colors.text }]}>
                    Payment Detected: {waitingTransactions[0].merchantName} ·{' '}
                    {formatCurrency(
                      waitingTransactions[0].amount,
                      waitingTransactions[0].currency
                    )}
                  </Text>
                  <Text style={[styles.detectedSub, { color: colors.textSecondary }]}>
                    Tap to select friends and review split in one step
                  </Text>
                </View>
                <View style={[styles.detectedCta, { backgroundColor: colors.primary }]}>
                  <Text style={styles.detectedCtaText}>Split</Text>
                </View>
              </TouchableOpacity>
            ) : null}

            {/* Lower Content: Spending Overview Donut + Recent Transactions */}
            <View
              style={[
                styles.lowerGrid,
                (isDesktop || isTablet) && styles.lowerGridWide,
              ]}
            >
              {(isDesktop || isTablet) && categoryBreakdown.length > 0 ? (
                <Card elevated style={styles.overviewCard}>
                  <View style={styles.cardHeader}>
                    <Text style={[styles.cardTitle, { color: colors.text }]}>
                      Spending Overview
                    </Text>
                    <TouchableOpacity onPress={() => navigation.navigate('Analytics')}>
                      <Text style={[styles.viewAll, { color: colors.primary }]}>
                        Details
                      </Text>
                    </TouchableOpacity>
                  </View>
                  <CategoryDonutChart
                    data={categoryBreakdown.slice(0, 6)}
                    currency={currency}
                    size={isDesktop ? 164 : 144}
                    layout="horizontal"
                  />
                </Card>
              ) : null}

              <Card elevated style={styles.recentCard}>
                <View style={styles.cardHeader}>
                  <Text style={[styles.cardTitle, { color: colors.text }]}>
                    Recent Transactions
                  </Text>
                  <TouchableOpacity onPress={() => navigation.navigate('Transactions')}>
                    <Text style={[styles.viewAll, { color: colors.primary }]}>View All</Text>
                  </TouchableOpacity>
                </View>

                {recentTransactions.length === 0 ? (
                  <EmptyState
                    icon="inbox"
                    title="No transactions yet"
                    description="Add a manual expense to get started."
                    actionLabel="Add Expense"
                    onAction={() => navigation.navigate('ManualTransaction')}
                  />
                ) : (
                  <View style={styles.txList}>
                    {recentTransactions.map((tx) => (
                      <TransactionCard
                        key={tx.id}
                        transaction={tx}
                        compact
                        onPress={() =>
                          navigation.navigate('TransactionDetail', { transactionId: tx.id })
                        }
                        onQuickSplit={() =>
                          navigation.navigate('SplitTransaction', { transactionId: tx.id })
                        }
                      />
                    ))}
                  </View>
                )}
              </Card>
            </View>
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
};

interface KpiCardProps {
  label: string;
  value: string;
  sub?: string;
  icon: keyof typeof Feather.glyphMap;
  iconColor: string;
  iconBg: string;
  onPress: () => void;
}

const KpiCard: React.FC<KpiCardProps> = ({
  label,
  value,
  sub,
  icon,
  iconColor,
  iconBg,
  onPress,
}) => {
  const { colors } = useTheme();
  return (
    <TouchableOpacity
      onPress={onPress}
      activeOpacity={0.8}
      style={[
        styles.kpiCard,
        { backgroundColor: colors.surface, borderColor: colors.border },
      ]}
    >
      <View style={[styles.kpiIcon, { backgroundColor: iconBg }]}>
        <Feather name={icon} size={15} color={iconColor} />
      </View>
      <Text style={[styles.kpiLabel, { color: colors.textMuted }]} numberOfLines={1}>
        {label}
      </Text>
      <Text style={[styles.kpiValue, { color: colors.text }]} numberOfLines={1}>
        {value}
      </Text>
      {sub ? (
        <Text style={[styles.kpiSub, { color: colors.textMuted }]} numberOfLines={1}>
          {sub}
        </Text>
      ) : null}
    </TouchableOpacity>
  );
};

const styles = StyleSheet.create({
  safe: {
    flex: 1,
  },
  scrollContent: {
    paddingTop: Spacing.md,
    paddingBottom: 28,
    gap: Spacing.base,
  },
  topHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.md,
  },
  greetingBlock: {
    flex: 1,
  },
  greetingTitle: {
    fontSize: 22,
    fontWeight: '800',
    letterSpacing: -0.3,
  },
  greetingSub: {
    ...Typography.caption,
    marginTop: 2,
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  monthPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: Radius.full,
    borderWidth: 1,
  },
  monthPillText: {
    fontSize: 12.5,
    fontWeight: '600',
  },
  iconCircle: {
    width: 38,
    height: 38,
    borderRadius: 19,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  summaryGrid: {
    gap: Spacing.md,
  },
  summaryGridDesktop: {
    flexDirection: 'row',
    alignItems: 'stretch',
    gap: Spacing.base,
  },
  heroCard: {
    borderRadius: Radius.xl,
    padding: Spacing.lg,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 124,
  },
  heroLeft: {
    flex: 1,
    gap: 6,
  },
  heroLabel: {
    fontSize: 13,
    fontWeight: '600',
  },
  heroAmount: {
    fontSize: 30,
    fontWeight: '800',
    letterSpacing: -0.6,
  },
  trendChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    alignSelf: 'flex-start',
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: Radius.full,
    marginTop: 2,
  },
  trendText: {
    fontSize: 11,
    fontWeight: '600',
  },
  miniBars: {
    marginLeft: Spacing.md,
    justifyContent: 'flex-end',
  },
  kpiRow: {
    flexDirection: 'row',
    gap: 10,
  },
  kpiRowDesktop: {
    flex: 2,
    gap: Spacing.base,
  },
  kpiCard: {
    flex: 1,
    borderRadius: Radius.lg,
    borderWidth: 1,
    paddingVertical: 14,
    paddingHorizontal: 10,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
  },
  kpiIcon: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 2,
  },
  kpiLabel: {
    fontSize: 11.5,
    fontWeight: '500',
  },
  kpiValue: {
    fontSize: 15,
    fontWeight: '800',
    letterSpacing: -0.2,
  },
  kpiSub: {
    fontSize: 10.5,
    fontWeight: '500',
  },
  quickActions: {
    flexDirection: 'row',
    gap: 8,
  },
  quickChip: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 10,
    borderRadius: Radius.md,
    borderWidth: 1,
  },
  quickChipText: {
    fontSize: 12.5,
    fontWeight: '600',
  },
  detectedBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 14,
    borderRadius: Radius.lg,
    borderWidth: 1,
  },
  detectedIcon: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
  },
  detectedBody: {
    flex: 1,
    gap: 2,
  },
  detectedTitle: {
    fontSize: 13.5,
    fontWeight: '700',
  },
  detectedSub: {
    fontSize: 12,
  },
  detectedCta: {
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: Radius.full,
  },
  detectedCtaText: {
    color: '#FFFFFF',
    fontSize: 12.5,
    fontWeight: '700',
  },
  lowerGrid: {
    gap: Spacing.base,
  },
  lowerGridWide: {
    flexDirection: 'row',
    alignItems: 'stretch',
  },
  overviewCard: {
    flex: 1,
    gap: Spacing.base,
  },
  recentCard: {
    flex: 1.1,
    gap: Spacing.md,
  },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  cardTitle: {
    ...Typography.h3,
    fontWeight: '700',
  },
  viewAll: {
    fontSize: 13,
    fontWeight: '700',
  },
  txList: {
    gap: 9,
  },
});
