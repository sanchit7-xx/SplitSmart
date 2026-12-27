import React, { useMemo, useState } from 'react';
import {
  FlatList,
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
import { Feather } from '@expo/vector-icons';
import {
  Avatar,
  Badge,
  Button,
  Card,
  CategoryIcon,
  EmptyState,
  ErrorState,
  FilterChipOption,
  FilterChips,
  LoadingState,
  ScreenHeader,
  SearchBar,
  TransactionCard,
} from '../components/common';
import { useAppState, useTheme } from '../context/AppStateContext';
import { REFERENCE_CURRENT_DATE } from '../data/mockData';
import { useResponsive } from '../hooks/useResponsive';
import { MainTabParamList, RootStackParamList } from '../navigation/types';
import { ALL_CATEGORIES, Radius, Spacing, Typography } from '../theme';
import { Category, DateFilterOption, SplitStatus, Transaction } from '../types';
import { formatCurrency, formatDateTime } from '../utils/formatters';
import { filterTransactions } from '../utils/transactionFilters';

type TxNavProp = CompositeNavigationProp<
  BottomTabNavigationProp<MainTabParamList, 'Transactions'>,
  NativeStackNavigationProp<RootStackParamList>
>;

const DATE_OPTIONS: FilterChipOption<DateFilterOption>[] = [
  { value: 'all', label: 'All Dates' },
  { value: 'today', label: 'Today' },
  { value: 'week', label: 'Last 7 Days' },
  { value: 'month', label: 'This Month' },
];

const CATEGORY_OPTIONS: FilterChipOption<Category | 'All'>[] = [
  { value: 'All', label: 'All Categories' },
  ...ALL_CATEGORIES.map((c) => ({ value: c, label: c })),
];

export const TransactionsScreen: React.FC = () => {
  const navigation = useNavigation<TxNavProp>();
  const {
    state,
    setFilters,
    resetFilters,
    markTransactionPersonal,
    simulateRefresh,
    simulateError,
  } = useAppState();
  const { colors } = useTheme();
  const { isDesktop, isTablet, horizontalPadding, contentMaxWidth } = useResponsive();
  const { filters } = state;
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [showMoreFilters, setShowMoreFilters] = useState(false);

  const waitingCount = useMemo(
    () => state.transactions.filter((t) => t.splitStatus === 'waiting').length,
    [state.transactions]
  );

  const splitOptions: FilterChipOption<SplitStatus | 'all'>[] = useMemo(
    () => [
      { value: 'all', label: 'All' },
      { value: 'waiting', label: 'To Split', count: waitingCount },
      { value: 'split', label: 'Split' },
      { value: 'personal', label: 'Personal' },
    ],
    [waitingCount]
  );

  const filtered = useMemo(
    () => filterTransactions(state.transactions, filters, REFERENCE_CURRENT_DATE),
    [state.transactions, filters]
  );

  const selectedTx: Transaction | null = useMemo(() => {
    if (!isDesktop) return null;
    return filtered.find((t) => t.id === selectedId) ?? filtered[0] ?? null;
  }, [isDesktop, filtered, selectedId]);

  const hasActiveFilters =
    filters.searchQuery.trim().length > 0 ||
    filters.dateRange !== 'all' ||
    filters.category !== 'All' ||
    filters.splitStatus !== 'all';

  if (state.error) {
    return (
      <SafeAreaView style={[styles.safe, { backgroundColor: colors.background }]}>
        <ScreenHeader title="Transactions" />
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
      <View
        style={[
          styles.outer,
          {
            maxWidth: isDesktop || isTablet ? contentMaxWidth : undefined,
            width: '100%',
            alignSelf: 'center',
          },
        ]}
      >
        <View style={[styles.splitContainer, isDesktop && styles.splitContainerDesktop]}>
          {/* Left Pane: List & Filters */}
          <View style={[styles.listPane, isDesktop && styles.listPaneDesktop]}>
            <View style={[styles.headerRow, { paddingHorizontal: horizontalPadding }]}>
              <View>
                <Text style={[styles.pageTitle, { color: colors.text }]}>Transactions</Text>
                <Text style={[styles.pageSub, { color: colors.textMuted }]}>
                  {filtered.length} of {state.transactions.length} expenses
                </Text>
              </View>
              <View style={styles.headerRight}>
                <TouchableOpacity
                  onPress={() => setShowMoreFilters((v) => !v)}
                  accessibilityLabel="Toggle filters"
                  style={[
                    styles.iconBtn,
                    {
                      backgroundColor: showMoreFilters ? colors.primarySoft : colors.surface,
                      borderColor: showMoreFilters ? colors.primary : colors.border,
                    },
                  ]}
                >
                  <Feather
                    name="sliders"
                    size={16}
                    color={showMoreFilters ? colors.primary : colors.text}
                  />
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={() => navigation.navigate('ManualTransaction')}
                  accessibilityLabel="Add manual transaction"
                  style={[styles.addBtn, { backgroundColor: colors.primary }]}
                >
                  <Feather name="plus" size={16} color="#FFFFFF" />
                  <Text style={styles.addBtnText}>Add</Text>
                </TouchableOpacity>
              </View>
            </View>

            <View style={[styles.controls, { paddingHorizontal: horizontalPadding }]}>
              <SearchBar
                value={filters.searchQuery}
                onChangeText={(text) => setFilters({ searchQuery: text })}
                placeholder="Search merchant or amount..."
              />

              <FilterChips
                options={splitOptions}
                selectedValue={filters.splitStatus}
                onSelect={(splitStatus) => setFilters({ splitStatus })}
              />

              {showMoreFilters ? (
                <View style={styles.extraFilters}>
                  <FilterChips
                    options={DATE_OPTIONS}
                    selectedValue={filters.dateRange}
                    onSelect={(dateRange) => setFilters({ dateRange })}
                  />
                  <FilterChips
                    options={CATEGORY_OPTIONS}
                    selectedValue={filters.category}
                    onSelect={(category) => setFilters({ category })}
                  />
                </View>
              ) : null}

              {hasActiveFilters ? (
                <View style={styles.activeFilterBar}>
                  <Text style={[styles.resultsLabel, { color: colors.textMuted }]}>
                    {filtered.length} matching result{filtered.length === 1 ? '' : 's'}
                  </Text>
                  <TouchableOpacity onPress={resetFilters}>
                    <Text style={[styles.resetText, { color: colors.primary }]}>
                      Reset filters
                    </Text>
                  </TouchableOpacity>
                </View>
              ) : null}
            </View>

            {state.isLoading ? (
              <LoadingState message="Loading transactions..." />
            ) : (
              <FlatList
                data={filtered}
                keyExtractor={(item) => item.id}
                contentContainerStyle={[
                  styles.listContent,
                  { paddingHorizontal: horizontalPadding },
                ]}
                ItemSeparatorComponent={() => <View style={styles.separator} />}
                renderItem={({ item }) => (
                  <TransactionCard
                    transaction={item}
                    selected={isDesktop && selectedTx?.id === item.id}
                    onPress={() => {
                      if (isDesktop) {
                        setSelectedId(item.id);
                      } else {
                        navigation.navigate('TransactionDetail', { transactionId: item.id });
                      }
                    }}
                    onQuickSplit={() =>
                      navigation.navigate('SplitTransaction', { transactionId: item.id })
                    }
                  />
                )}
                ListEmptyComponent={
                  <EmptyState
                    icon="search"
                    title="No transactions found"
                    description="Try adjusting your search query or filters."
                    actionLabel={hasActiveFilters ? 'Clear Filters' : 'Add Transaction'}
                    onAction={
                      hasActiveFilters
                        ? resetFilters
                        : () => navigation.navigate('ManualTransaction')
                    }
                  />
                }
              />
            )}
          </View>

          {/* Right Pane (Desktop >=1024px): Split-Review & Detail Panel matching reference */}
          {isDesktop ? (
            <View
              style={[
                styles.detailPane,
                { borderLeftColor: colors.border, backgroundColor: colors.background },
              ]}
            >
              {selectedTx ? (
                <ScrollView
                  contentContainerStyle={styles.detailScroll}
                  showsVerticalScrollIndicator={false}
                >
                  <Card elevated style={styles.panelCard}>
                    <View style={styles.panelTop}>
                      <View style={styles.panelTitleRow}>
                        <Text style={[styles.panelHeading, { color: colors.text }]}>
                          {selectedTx.splitStatus === 'waiting'
                            ? 'Review Split'
                            : 'Transaction Details'}
                        </Text>
                        <Badge
                          label={
                            selectedTx.splitStatus === 'waiting'
                              ? 'To Split'
                              : selectedTx.splitStatus === 'split'
                                ? 'Split Added'
                                : 'Personal'
                          }
                          variant={
                            selectedTx.splitStatus === 'waiting'
                              ? 'coral'
                              : selectedTx.splitStatus === 'split'
                                ? 'success'
                                : 'neutral'
                          }
                        />
                      </View>

                      <View
                        style={[
                          styles.merchantBox,
                          {
                            backgroundColor: colors.surfaceSecondary,
                            borderColor: colors.border,
                          },
                        ]}
                      >
                        <CategoryIcon category={selectedTx.category} size={44} />
                        <View style={styles.merchantInfo}>
                          <Text style={[styles.merchantName, { color: colors.text }]}>
                            {selectedTx.merchantName}
                          </Text>
                          <Text style={[styles.merchantMeta, { color: colors.textMuted }]}>
                            {selectedTx.category} · {formatDateTime(selectedTx.dateTime)}
                          </Text>
                        </View>
                        <Text style={[styles.merchantAmount, { color: colors.text }]}>
                          {formatCurrency(selectedTx.amount, selectedTx.currency)}
                        </Text>
                      </View>
                    </View>

                    <View style={styles.panelRows}>
                      <PanelMetaRow label="Payment Method" value={selectedTx.paymentMethod} />
                      <PanelMetaRow label="Payment Status" value={selectedTx.paymentStatus} />
                      <PanelMetaRow label="Currency" value={selectedTx.currency} />
                      {selectedTx.notes ? (
                        <PanelMetaRow label="Note" value={selectedTx.notes} />
                      ) : null}
                    </View>

                    {selectedTx.splitDetails ? (
                      <View style={styles.participantsBlock}>
                        <Text style={[styles.subHeading, { color: colors.text }]}>
                          Split Between ({selectedTx.splitDetails.participants.length} people)
                        </Text>
                        {selectedTx.splitDetails.participants.map((p) => (
                          <View
                            key={p.participantId}
                            style={[
                              styles.participantRow,
                              { borderBottomColor: colors.borderSubtle },
                            ]}
                          >
                            <View style={styles.participantLeft}>
                              <Avatar
                                name={p.name}
                                color={p.isSelf ? colors.primary : '#0EA5E9'}
                                size={32}
                              />
                              <Text style={[styles.participantName, { color: colors.text }]}>
                                {p.name}
                              </Text>
                            </View>
                            <Text style={[styles.participantAmt, { color: colors.text }]}>
                              {formatCurrency(p.shareAmount, selectedTx.currency)}
                            </Text>
                          </View>
                        ))}
                      </View>
                    ) : null}

                    <View style={styles.panelActions}>
                      {selectedTx.splitStatus === 'waiting' ? (
                        <>
                          <Button
                            title="Split & Add to Splitwise"
                            icon={<Feather name="users" size={16} color="#FFFFFF" />}
                            onPress={() =>
                              navigation.navigate('SplitTransaction', {
                                transactionId: selectedTx.id,
                              })
                            }
                            size="lg"
                          />
                          <Button
                            title="Mark as Personal Expense"
                            variant="outline"
                            onPress={() => markTransactionPersonal(selectedTx.id)}
                          />
                        </>
                      ) : (
                        <>
                          <Button
                            title="Edit / Re-split Expense"
                            icon={<Feather name="edit-2" size={15} color="#FFFFFF" />}
                            onPress={() =>
                              navigation.navigate('SplitTransaction', {
                                transactionId: selectedTx.id,
                              })
                            }
                          />
                          <Button
                            title="Open Full Details"
                            variant="outline"
                            onPress={() =>
                              navigation.navigate('TransactionDetail', {
                                transactionId: selectedTx.id,
                              })
                            }
                          />
                        </>
                      )}
                    </View>
                  </Card>
                </ScrollView>
              ) : (
                <EmptyState
                  icon="file-text"
                  title="Select a transaction"
                  description="Choose an expense on the left to review or split it."
                />
              )}
            </View>
          ) : null}
        </View>
      </View>
    </SafeAreaView>
  );
};

const PanelMetaRow: React.FC<{ label: string; value: string }> = ({ label, value }) => {
  const { colors } = useTheme();
  return (
    <View style={[styles.metaRow, { borderBottomColor: colors.borderSubtle }]}>
      <Text style={[styles.metaLabel, { color: colors.textMuted }]}>{label}</Text>
      <Text style={[styles.metaValue, { color: colors.text }]}>{value}</Text>
    </View>
  );
};

const styles = StyleSheet.create({
  safe: {
    flex: 1,
  },
  outer: {
    flex: 1,
  },
  splitContainer: {
    flex: 1,
  },
  splitContainerDesktop: {
    flexDirection: 'row',
  },
  listPane: {
    flex: 1,
  },
  listPaneDesktop: {
    flex: 1.05,
    maxWidth: 560,
  },
  headerRow: {
    paddingTop: Spacing.md,
    paddingBottom: Spacing.md,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.md,
  },
  pageTitle: {
    ...Typography.h1,
    fontWeight: '800',
  },
  pageSub: {
    ...Typography.caption,
    marginTop: 2,
  },
  headerRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  iconBtn: {
    width: 38,
    height: 38,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  addBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 14,
    height: 38,
    borderRadius: Radius.md,
  },
  addBtnText: {
    color: '#FFFFFF',
    fontSize: 13.5,
    fontWeight: '700',
  },
  controls: {
    gap: 10,
    paddingBottom: Spacing.sm,
  },
  extraFilters: {
    gap: 8,
  },
  activeFilterBar: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  resultsLabel: {
    ...Typography.caption,
  },
  resetText: {
    ...Typography.caption,
    fontWeight: '700',
  },
  listContent: {
    paddingTop: Spacing.xs,
    paddingBottom: 28,
  },
  separator: {
    height: 10,
  },
  detailPane: {
    flex: 1,
    borderLeftWidth: 1,
  },
  detailScroll: {
    padding: 24,
  },
  panelCard: {
    padding: 24,
    gap: 20,
  },
  panelTop: {
    gap: 14,
  },
  panelTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  panelHeading: {
    ...Typography.h2,
  },
  merchantBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 14,
    borderRadius: Radius.lg,
    borderWidth: 1,
  },
  merchantInfo: {
    flex: 1,
  },
  merchantName: {
    fontSize: 15,
    fontWeight: '700',
  },
  merchantMeta: {
    ...Typography.caption,
    marginTop: 2,
  },
  merchantAmount: {
    fontSize: 18,
    fontWeight: '800',
  },
  panelRows: {
    gap: 2,
  },
  metaRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 10,
    borderBottomWidth: 1,
  },
  metaLabel: {
    ...Typography.caption,
  },
  metaValue: {
    ...Typography.bodyMedium,
    fontWeight: '600',
  },
  participantsBlock: {
    gap: 8,
  },
  subHeading: {
    ...Typography.h3,
    fontWeight: '700',
  },
  participantRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 8,
    borderBottomWidth: 1,
  },
  participantLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  participantName: {
    ...Typography.bodyMedium,
    fontWeight: '600',
  },
  participantAmt: {
    ...Typography.bodyMedium,
    fontWeight: '700',
  },
  panelActions: {
    gap: 10,
    marginTop: 4,
  },
});
