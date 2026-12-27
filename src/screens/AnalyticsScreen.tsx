import React, { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Feather } from '@expo/vector-icons';
import {
  CategoryDonutChart,
  MonthlySpendingChart,
  WeeklyTrendChart,
} from '../components/charts';
import { Badge, Card, CategoryIcon, EmptyState } from '../components/common';
import { useAppState, useTheme } from '../context/AppStateContext';
import { REFERENCE_CURRENT_DATE } from '../data/mockData';
import { useResponsive } from '../hooks/useResponsive';
import {
  BackendAnalyticsSummaryDTO,
  splitSmartApi,
} from '../services/splitSmartApi';
import { Radius, Spacing, Typography } from '../theme';
import {
  CategoryBreakdownItem,
  CurrencyCode,
  MerchantSpendingItem,
  MonthlySpendingPoint,
  WeeklyTrendPoint,
} from '../types';
import { formatCurrency } from '../utils/formatters';
import {
  computeCategoryBreakdown,
  computeDashboardSummary,
  computeMerchantSpending,
  computeMonthlySpending,
  computeWeeklyTrend,
} from '../utils/transactionFilters';

type ScopeMode = 'week' | 'month' | '3months' | 'year' | 'all';
type AnalyticsTab = 'overview' | 'categories' | 'merchants';
type TrendMode = 'daily' | 'weekly';

const SCOPE_OPTIONS: { value: ScopeMode; label: string }[] = [
  { value: 'week', label: '7D' },
  { value: 'month', label: 'This Month' },
  { value: '3months', label: '3M' },
  { value: 'year', label: 'Year' },
  { value: 'all', label: 'All' },
];

export const AnalyticsScreen: React.FC = () => {
  const { state } = useAppState();
  const { colors } = useTheme();
  const { isDesktop, isTablet, horizontalPadding, contentMaxWidth } = useResponsive();
  const currency = state.settings.currency;
  const isBackend = state.authMode === 'backend';

  const [scope, setScope] = useState<ScopeMode>('month');
  const [activeTab, setActiveTab] = useState<AnalyticsTab>('overview');
  const [trendMode, setTrendMode] = useState<TrendMode>('daily');
  const [apiData, setApiData] = useState<BackendAnalyticsSummaryDTO | null>(null);
  const [loading, setLoading] = useState(false);
  const [apiError, setApiError] = useState<string | null>(null);

  useEffect(() => {
    if (!isBackend) return;
    let active = true;

    const load = async () => {
      setLoading(true);
      setApiError(null);
      try {
        const res = await splitSmartApi.fetchAnalyticsSummary({ scope });
        if (active) setApiData(res);
      } catch (err) {
        if (active) {
          setApiError(
            err instanceof Error ? err.message : 'Unable to load analytics from server.'
          );
        }
      } finally {
        if (active) setLoading(false);
      }
    };

    void load();
    return () => {
      active = false;
    };
  }, [isBackend, scope, state.transactions.length]);

  // Offline / fallback calculations (excludes failed/refunded/reversed transactions)
  const localScoped = useMemo(() => {
    const activeTxs = state.transactions.filter(
      (tx) => tx.paymentStatus === 'Paid' || tx.paymentStatus === 'Pending'
    );
    if (scope === 'all') return activeTxs;
    const ref = REFERENCE_CURRENT_DATE;
    return activeTxs.filter((tx) => {
      const d = new Date(tx.dateTime);
      if (scope === 'week') {
        const diffDays = (ref.getTime() - d.getTime()) / 86400000;
        return diffDays >= 0 && diffDays <= 7;
      }
      if (scope === 'month') {
        return d.getMonth() === ref.getMonth() && d.getFullYear() === ref.getFullYear();
      }
      if (scope === '3months') {
        const diffDays = (ref.getTime() - d.getTime()) / 86400000;
        return diffDays >= 0 && diffDays <= 92;
      }
      if (scope === 'year') {
        return d.getFullYear() === ref.getFullYear();
      }
      return true;
    });
  }, [state.transactions, scope]);

  const localMonthly = useMemo(
    () => computeMonthlySpending(state.transactions, REFERENCE_CURRENT_DATE, 6),
    [state.transactions]
  );

  const localCategories = useMemo(
    () =>
      computeCategoryBreakdown(
        state.transactions,
        scope === 'month' ? REFERENCE_CURRENT_DATE : undefined
      ),
    [state.transactions, scope]
  );

  const localMerchants = useMemo(
    () => computeMerchantSpending(localScoped, 8),
    [localScoped]
  );

  const localDaily = useMemo(
    () => computeWeeklyTrend(state.transactions, REFERENCE_CURRENT_DATE),
    [state.transactions]
  );

  const localDashboard = useMemo(
    () => computeDashboardSummary(state.transactions, state.friends, REFERENCE_CURRENT_DATE),
    [state.transactions, state.friends]
  );

  // Unified display datasets (real PostgreSQL API in backend mode, local fallback offline)
  const monthlyData: MonthlySpendingPoint[] = useMemo(() => {
    if (isBackend && apiData) {
      return apiData.monthly_spending.map((m) => ({
        monthKey: m.month_key,
        label: m.label,
        total: m.total,
      }));
    }
    return localMonthly;
  }, [isBackend, apiData, localMonthly]);

  const categoryData: CategoryBreakdownItem[] = useMemo(() => {
    if (isBackend && apiData) {
      return apiData.category_breakdown.map((c) => ({
        category: c.category,
        total: c.total,
        percentage: c.percentage,
        color: c.color,
        transactionCount: c.transaction_count,
      }));
    }
    return localCategories;
  }, [isBackend, apiData, localCategories]);

  const merchantData: (MerchantSpendingItem & { currency?: CurrencyCode; sharedTotal?: number })[] =
    useMemo(() => {
      if (isBackend && apiData) {
        return apiData.top_merchants.map((m) => ({
          merchantName: m.merchant_name,
          category: m.category,
          currency: m.currency,
          total: m.total,
          sharedTotal: m.shared_total,
          transactionCount: m.transaction_count,
        }));
      }
      return localMerchants;
    }, [isBackend, apiData, localMerchants]);

  const trendData: WeeklyTrendPoint[] = useMemo(() => {
    if (isBackend && apiData) {
      return trendMode === 'weekly'
        ? apiData.weekly_buckets.map((w) => ({ label: w.label, total: w.total }))
        : apiData.daily_trend.map((d) => ({ label: d.label, total: d.total }));
    }
    return localDaily;
  }, [isBackend, apiData, trendMode, localDaily]);

  const totalPaid =
    isBackend && apiData
      ? apiData.totals.total_paid_by_user
      : localScoped.reduce((sum, tx) => sum + tx.amount, 0);

  const personalSpending =
    isBackend && apiData
      ? apiData.totals.net_user_spending
      : localDashboard.totalExpensesThisMonth;

  const sharedWithFriends =
    isBackend && apiData
      ? apiData.totals.total_shared_with_friends
      : localDashboard.amountSharedWithFriendsThisMonth;

  const owedToYou =
    isBackend && apiData ? apiData.pending_balances.owed_to_you : localDashboard.owedToYou;
  const youOwe =
    isBackend && apiData ? apiData.pending_balances.you_owe : localDashboard.youOwe;

  const comparison = isBackend && apiData ? apiData.monthly_comparison : null;
  const excluded = isBackend && apiData ? apiData.excluded_summary : null;
  const byCurrency = useMemo(() => {
    if (isBackend && apiData) return apiData.spending_by_currency;
    const map = new Map<CurrencyCode, { currency: CurrencyCode; total_paid: number; personal_total: number; shared_total: number; transaction_count: number }>();
    for (const tx of localScoped) {
      const existing = map.get(tx.currency);
      if (existing) {
        existing.total_paid += tx.amount;
        existing.personal_total += tx.amount;
        existing.transaction_count += 1;
      } else {
        map.set(tx.currency, {
          currency: tx.currency,
          total_paid: tx.amount,
          personal_total: tx.amount,
          shared_total: 0,
          transaction_count: 1,
        });
      }
    }
    return Array.from(map.values());
  }, [isBackend, apiData, localScoped]);

  const hasData = isBackend ? (apiData?.transaction_count ?? 0) > 0 : localScoped.length > 0;
  const maxMerchantTotal = merchantData[0]?.total ?? 1;

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: colors.background }]} edges={['top']}>
      <ScrollView
        contentContainerStyle={[
          styles.content,
          {
            paddingHorizontal: horizontalPadding,
            maxWidth: isDesktop || isTablet ? contentMaxWidth : undefined,
            width: '100%',
            alignSelf: 'center',
          },
        ]}
        showsVerticalScrollIndicator={false}
      >
        {/* Header */}
        <View style={styles.headerRow}>
          <View style={styles.headerLeft}>
            <Text style={[styles.pageTitle, { color: colors.text }]}>Analytics</Text>
            <Text style={[styles.pageSub, { color: colors.textMuted }]}>
              {isBackend
                ? 'Live PostgreSQL spending insights'
                : 'Offline preview spending insights'}
            </Text>
          </View>
          <Badge
            label={isBackend ? 'PostgreSQL Live' : 'Offline Preview'}
            variant={isBackend ? 'success' : 'neutral'}
          />
        </View>

        {/* Date Range Filter Chips */}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.scopeRow}
        >
          {SCOPE_OPTIONS.map((opt) => {
            const active = scope === opt.value;
            return (
              <TouchableOpacity
                key={opt.value}
                onPress={() => setScope(opt.value)}
                activeOpacity={0.8}
                style={[
                  styles.scopeChip,
                  {
                    backgroundColor: active ? colors.primary : colors.surface,
                    borderColor: active ? colors.primary : colors.border,
                  },
                ]}
              >
                <Text
                  style={[
                    styles.scopeChipText,
                    { color: active ? '#FFFFFF' : colors.textSecondary },
                  ]}
                >
                  {opt.label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>

        {/* Segmented Tabs */}
        <View
          style={[
            styles.tabBar,
            { backgroundColor: colors.surface, borderColor: colors.border },
          ]}
        >
          {(
            [
              { key: 'overview', label: 'Overview' },
              { key: 'categories', label: 'Categories' },
              { key: 'merchants', label: 'Merchants' },
            ] as const
          ).map((t) => {
            const active = activeTab === t.key;
            return (
              <TouchableOpacity
                key={t.key}
                onPress={() => setActiveTab(t.key)}
                activeOpacity={0.82}
                style={[
                  styles.tabBtn,
                  active && { backgroundColor: colors.primary },
                ]}
              >
                <Text
                  style={[
                    styles.tabText,
                    { color: active ? '#FFFFFF' : colors.textSecondary },
                  ]}
                >
                  {t.label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>

        {apiError ? (
          <View style={[styles.errorBox, { backgroundColor: colors.coralSoft }]}>
            <Feather name="alert-circle" size={16} color={colors.coral} />
            <Text style={[styles.errorText, { color: colors.coral }]}>{apiError}</Text>
          </View>
        ) : null}

        {loading && !apiData ? (
          <Card elevated style={styles.loadingCard}>
            <ActivityIndicator size="small" color={colors.primary} />
            <Text style={[styles.loadingText, { color: colors.textMuted }]}>
              Calculating analytics from PostgreSQL...
            </Text>
          </Card>
        ) : !hasData ? (
          <EmptyState
            icon="bar-chart-2"
            title="No spending data for this range"
            description="Try selecting a wider date range or add a transaction to see analytics."
          />
        ) : (
          <>
            {/* Summary KPI Grid (Paid / Personal Net / Shared / Pending) */}
            <View style={[styles.kpiGrid, (isDesktop || isTablet) && styles.kpiGridWide]}>
              <SummaryKpi
                label="Total Paid by You"
                value={formatCurrency(totalPaid, currency)}
                icon="credit-card"
                iconColor={colors.primary}
                iconBg={colors.primarySoft}
              />
              <SummaryKpi
                label="Your Net Spend"
                value={formatCurrency(personalSpending, currency)}
                icon="user"
                iconColor="#2563EB"
                iconBg="#DBEAFE"
              />
              <SummaryKpi
                label="Shared w/ Friends"
                value={formatCurrency(sharedWithFriends, currency)}
                icon="users"
                iconColor="#D97706"
                iconBg="#FEF3C7"
              />
              <SummaryKpi
                label="Pending Balance"
                value={formatCurrency(owedToYou - youOwe, currency)}
                sub={`Get ${formatCurrency(owedToYou, currency)} · Owe ${formatCurrency(youOwe, currency)}`}
                icon="refresh-cw"
                iconColor={owedToYou >= youOwe ? colors.primary : colors.coral}
                iconBg={owedToYou >= youOwe ? colors.primarySoft : colors.coralSoft}
              />
            </View>

            {/* Monthly Comparison Banner */}
            {comparison ? (
              <Card style={styles.compCard}>
                <View style={styles.compRow}>
                  <View style={styles.compLeft}>
                    <Text style={[styles.compTitle, { color: colors.text }]}>
                      Monthly Comparison ({comparison.current_month_label} vs{' '}
                      {comparison.previous_month_label})
                    </Text>
                    <Text style={[styles.compSub, { color: colors.textMuted }]}>
                      {formatCurrency(comparison.current_month_total, currency)} vs{' '}
                      {formatCurrency(comparison.previous_month_total, currency)}
                    </Text>
                  </View>
                  <Badge
                    label={`${comparison.direction === 'up' ? '+' : ''}${comparison.delta_percentage}%`}
                    variant={
                      comparison.direction === 'down'
                        ? 'success'
                        : comparison.direction === 'up'
                          ? 'coral'
                          : 'neutral'
                    }
                  />
                </View>
              </Card>
            ) : null}

            {/* Overview Tab */}
            {activeTab === 'overview' ? (
              <>
                <View style={[styles.grid, (isDesktop || isTablet) && styles.gridRow]}>
                  <Card elevated style={[styles.card, (isDesktop || isTablet) && styles.gridHalf]}>
                    <Text style={[styles.cardTitle, { color: colors.text }]}>
                      Category Spending Donut
                    </Text>
                    <CategoryDonutChart
                      data={categoryData}
                      currency={currency}
                      size={isDesktop ? 176 : 156}
                      layout="horizontal"
                    />
                  </Card>

                  <Card elevated style={[styles.card, (isDesktop || isTablet) && styles.gridHalf]}>
                    <View style={styles.trendHeader}>
                      <View>
                        <Text style={[styles.cardTitle, { color: colors.text }]}>
                          Spending Trend
                        </Text>
                        <Text style={[styles.trendSub, { color: colors.textMuted }]}>
                          {trendMode === 'weekly' ? 'Last 4 weeks' : 'Last 7 days'}
                        </Text>
                      </View>
                      <View
                        style={[
                          styles.trendToggle,
                          { backgroundColor: colors.surfaceSecondary },
                        ]}
                      >
                        {(['daily', 'weekly'] as const).map((mode) => (
                          <TouchableOpacity
                            key={mode}
                            onPress={() => setTrendMode(mode)}
                            style={[
                              styles.trendToggleBtn,
                              trendMode === mode && { backgroundColor: colors.surface },
                            ]}
                          >
                            <Text
                              style={[
                                styles.trendToggleText,
                                {
                                  color:
                                    trendMode === mode ? colors.primary : colors.textMuted,
                                },
                              ]}
                            >
                              {mode === 'daily' ? 'Daily' : 'Weekly'}
                            </Text>
                          </TouchableOpacity>
                        ))}
                      </View>
                    </View>
                    <WeeklyTrendChart data={trendData} currency={currency} />
                  </Card>
                </View>

                <Card elevated style={styles.card}>
                  <Text style={[styles.cardTitle, { color: colors.text }]}>
                    Monthly Spending (Last 6 Months)
                  </Text>
                  <MonthlySpendingChart data={monthlyData} currency={currency} />
                </Card>

                {/* Spending by Currency */}
                {byCurrency.length > 0 ? (
                  <Card elevated style={styles.card}>
                    <Text style={[styles.cardTitle, { color: colors.text }]}>
                      Spending by Currency
                    </Text>
                    <View style={styles.listGap}>
                      {byCurrency.map((item) => (
                        <View
                          key={item.currency}
                          style={[
                            styles.currencyRow,
                            { borderBottomColor: colors.borderSubtle },
                          ]}
                        >
                          <View>
                            <Text style={[styles.rowName, { color: colors.text }]}>
                              {item.currency}
                            </Text>
                            <Text style={[styles.merchantMeta, { color: colors.textMuted }]}>
                              {item.transaction_count} transaction
                              {item.transaction_count === 1 ? '' : 's'}
                            </Text>
                          </View>
                          <View style={styles.currencyRight}>
                            <Text style={[styles.rowAmt, { color: colors.text }]}>
                              {formatCurrency(item.total_paid, item.currency)}
                            </Text>
                            <Text style={[styles.merchantMeta, { color: colors.textMuted }]}>
                              Personal {formatCurrency(item.personal_total, item.currency)} · Shared{' '}
                              {formatCurrency(item.shared_total, item.currency)}
                            </Text>
                          </View>
                        </View>
                      ))}
                    </View>
                  </Card>
                ) : null}

                {/* Excluded refunds / reversals / failed note */}
                {excluded &&
                (excluded.refunded_count > 0 ||
                  excluded.reversed_count > 0 ||
                  excluded.failed_count > 0) ? (
                  <View
                    style={[
                      styles.excludedBox,
                      { backgroundColor: colors.surfaceSecondary, borderColor: colors.border },
                    ]}
                  >
                    <Feather name="info" size={14} color={colors.textMuted} />
                    <Text style={[styles.excludedText, { color: colors.textMuted }]}>
                      Excluded from totals: {excluded.refunded_count} refunded (
                      {formatCurrency(excluded.refunded_total, currency)}),{' '}
                      {excluded.reversed_count} reversed (
                      {formatCurrency(excluded.reversed_total, currency)}),{' '}
                      {excluded.failed_count} failed (
                      {formatCurrency(excluded.failed_total, currency)}).
                    </Text>
                  </View>
                ) : null}
              </>
            ) : null}

            {/* Categories Tab */}
            {activeTab === 'categories' ? (
              <View style={[styles.grid, (isDesktop || isTablet) && styles.gridRow]}>
                <Card elevated style={[styles.card, (isDesktop || isTablet) && styles.gridHalf]}>
                  <Text style={[styles.cardTitle, { color: colors.text }]}>
                    Category Breakdown
                  </Text>
                  <CategoryDonutChart
                    data={categoryData}
                    currency={currency}
                    size={172}
                    layout="vertical"
                    showAmounts
                  />
                </Card>
                <Card elevated style={[styles.card, (isDesktop || isTablet) && styles.gridHalf]}>
                  <Text style={[styles.cardTitle, { color: colors.text }]}>
                    Category Totals
                  </Text>
                  <View style={styles.listGap}>
                    {categoryData.map((item) => (
                      <View key={item.category} style={styles.rowItem}>
                        <CategoryIcon category={item.category} size={38} />
                        <View style={styles.rowBody}>
                          <View style={styles.rowTop}>
                            <Text style={[styles.rowName, { color: colors.text }]}>
                              {item.category}
                            </Text>
                            <Text style={[styles.rowAmt, { color: colors.text }]}>
                              {formatCurrency(item.total, currency)}
                            </Text>
                          </View>
                          <View
                            style={[
                              styles.barTrack,
                              { backgroundColor: colors.surfaceSecondary },
                            ]}
                          >
                            <View
                              style={[
                                styles.barFill,
                                {
                                  width: `${Math.max(4, item.percentage)}%`,
                                  backgroundColor: item.color,
                                },
                              ]}
                            />
                          </View>
                        </View>
                      </View>
                    ))}
                  </View>
                </Card>
              </View>
            ) : null}

            {/* Merchants Tab */}
            {activeTab === 'merchants' ? (
              <Card elevated style={styles.card}>
                <Text style={[styles.cardTitle, { color: colors.text }]}>
                  Top Merchants
                </Text>
                <View style={styles.listGap}>
                  {merchantData.map((item) => {
                    const widthPct = Math.max(
                      5,
                      Math.round((item.total / maxMerchantTotal) * 100)
                    );
                    const cur = item.currency ?? currency;
                    return (
                      <View key={item.merchantName} style={styles.rowItem}>
                        <CategoryIcon category={item.category} size={40} />
                        <View style={styles.rowBody}>
                          <View style={styles.rowTop}>
                            <Text
                              style={[styles.rowName, { color: colors.text }]}
                              numberOfLines={1}
                            >
                              {item.merchantName}
                            </Text>
                            <Text style={[styles.rowAmt, { color: colors.text }]}>
                              {formatCurrency(item.total, cur)}
                            </Text>
                          </View>
                          <Text style={[styles.merchantMeta, { color: colors.textMuted }]}>
                            {item.category} · {item.transactionCount} transaction
                            {item.transactionCount === 1 ? '' : 's'}
                            {item.sharedTotal && item.sharedTotal > 0
                              ? ` · Shared ${formatCurrency(item.sharedTotal, cur)}`
                              : ''}
                          </Text>
                          <View
                            style={[
                              styles.barTrack,
                              { backgroundColor: colors.surfaceSecondary },
                            ]}
                          >
                            <View
                              style={[
                                styles.barFill,
                                { width: `${widthPct}%`, backgroundColor: colors.primary },
                              ]}
                            />
                          </View>
                        </View>
                      </View>
                    );
                  })}
                </View>
              </Card>
            ) : null}
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
};

interface SummaryKpiProps {
  label: string;
  value: string;
  sub?: string;
  icon: keyof typeof Feather.glyphMap;
  iconColor: string;
  iconBg: string;
}

const SummaryKpi: React.FC<SummaryKpiProps> = ({
  label,
  value,
  sub,
  icon,
  iconColor,
  iconBg,
}) => {
  const { colors } = useTheme();
  return (
    <Card elevated style={styles.kpiCard}>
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
    </Card>
  );
};

const styles = StyleSheet.create({
  safe: {
    flex: 1,
  },
  content: {
    paddingTop: Spacing.md,
    paddingBottom: 28,
    gap: Spacing.base,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.md,
  },
  headerLeft: {
    flex: 1,
  },
  pageTitle: {
    ...Typography.h1,
    fontWeight: '800',
  },
  pageSub: {
    ...Typography.caption,
    marginTop: 2,
  },
  scopeRow: {
    gap: 8,
  },
  scopeChip: {
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: Radius.full,
    borderWidth: 1,
  },
  scopeChipText: {
    fontSize: 12.5,
    fontWeight: '600',
  },
  tabBar: {
    flexDirection: 'row',
    borderRadius: Radius.full,
    borderWidth: 1,
    padding: 4,
    maxWidth: 420,
  },
  tabBtn: {
    flex: 1,
    paddingVertical: 9,
    borderRadius: Radius.full,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tabText: {
    fontSize: 13,
    fontWeight: '700',
  },
  errorBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 12,
    borderRadius: Radius.md,
  },
  errorText: {
    ...Typography.caption,
    flex: 1,
  },
  loadingCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    paddingVertical: 28,
  },
  loadingText: {
    ...Typography.bodyMedium,
  },
  kpiGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  kpiGridWide: {
    flexWrap: 'nowrap',
    gap: 14,
  },
  kpiCard: {
    flexBasis: '47%',
    flexGrow: 1,
    gap: 4,
    paddingVertical: 14,
    paddingHorizontal: 14,
  },
  kpiIcon: {
    width: 30,
    height: 30,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
  kpiLabel: {
    fontSize: 11.5,
    fontWeight: '500',
  },
  kpiValue: {
    fontSize: 17,
    fontWeight: '800',
    letterSpacing: -0.3,
  },
  kpiSub: {
    fontSize: 10.5,
  },
  compCard: {
    paddingVertical: 12,
    paddingHorizontal: 16,
  },
  compRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  compLeft: {
    flex: 1,
  },
  compTitle: {
    fontSize: 13,
    fontWeight: '700',
  },
  compSub: {
    ...Typography.caption,
    marginTop: 2,
  },
  grid: {
    gap: Spacing.base,
  },
  gridRow: {
    flexDirection: 'row',
    alignItems: 'stretch',
  },
  gridHalf: {
    flex: 1,
  },
  card: {
    gap: Spacing.base,
  },
  cardTitle: {
    ...Typography.h3,
    fontWeight: '700',
  },
  trendHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: Spacing.sm,
  },
  trendSub: {
    ...Typography.caption,
    marginTop: 2,
  },
  trendToggle: {
    flexDirection: 'row',
    padding: 3,
    borderRadius: Radius.full,
    gap: 2,
  },
  trendToggleBtn: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: Radius.full,
  },
  trendToggleText: {
    fontSize: 11.5,
    fontWeight: '700',
  },
  listGap: {
    gap: 14,
  },
  rowItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  rowBody: {
    flex: 1,
    gap: 5,
  },
  rowTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: Spacing.sm,
  },
  rowName: {
    ...Typography.bodyMedium,
    fontWeight: '600',
    flex: 1,
  },
  rowAmt: {
    ...Typography.bodyMedium,
    fontWeight: '700',
  },
  merchantMeta: {
    fontSize: 11.5,
  },
  barTrack: {
    height: 7,
    borderRadius: 4,
    overflow: 'hidden',
  },
  barFill: {
    height: '100%',
    borderRadius: 4,
  },
  currencyRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingBottom: 10,
    borderBottomWidth: 1,
  },
  currencyRight: {
    alignItems: 'flex-end',
    gap: 2,
  },
  excludedBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 12,
    borderRadius: Radius.md,
    borderWidth: 1,
  },
  excludedText: {
    fontSize: 12,
    flex: 1,
  },
});
