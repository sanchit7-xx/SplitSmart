import React, { useMemo, useState } from 'react';
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { RouteProp, useNavigation, useRoute } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { Feather } from '@expo/vector-icons';
import {
  Avatar,
  Badge,
  Button,
  Card,
  CategoryIcon,
  EmptyState,
  ScreenHeader,
} from '../components/common';
import { useAppState, useTheme } from '../context/AppStateContext';
import { useResponsive } from '../hooks/useResponsive';
import { RootStackParamList } from '../navigation/types';
import { Radius, Spacing, Typography } from '../theme';
import { MerchantFriendCombination, SplitMode, SplitParticipant, SplitRecord } from '../types';
import { formatCurrency, formatDateTime, getCurrencySymbol } from '../utils/formatters';
import {
  calculateEqualShares,
  getSuggestedFriendsForMerchant,
  validateSplitShares,
} from '../utils/splitCalculations';

type SplitRouteProp = RouteProp<RootStackParamList, 'SplitTransaction'>;
type SplitNavProp = NativeStackNavigationProp<RootStackParamList, 'SplitTransaction'>;

type WorkflowStep = 'configure' | 'review' | 'confirmed';

export const SplitTransactionScreen: React.FC = () => {
  const route = useRoute<SplitRouteProp>();
  const navigation = useNavigation<SplitNavProp>();
  const { state, confirmSplitTransaction, addFriend } = useAppState();
  const { colors } = useTheme();
  const { isDesktop, isTablet, horizontalPadding } = useResponsive();

  const transaction = state.transactions.find(
    (t) => t.id === route.params.transactionId
  );

  const suggestion = useMemo(() => {
    if (!transaction) {
      return {
        historyEntry: null,
        suggestedFriends: [],
        suggestedCombinations: [],
        suggestedGroupId: null,
        suggestedSplitMode: null,
      };
    }
    return getSuggestedFriendsForMerchant(
      transaction.merchantName,
      transaction.merchantId,
      state.merchantHistory,
      state.friends
    );
  }, [transaction, state.merchantHistory, state.friends]);

  // Initial selection from existing split OR top-ranked merchant combination (always editable)
  const initialSelectedFriendIds = useMemo(() => {
    if (!transaction) return [];
    if (transaction.splitDetails) {
      return transaction.splitDetails.participants
        .filter((p) => !p.isSelf)
        .map((p) => p.participantId);
    }
    if (state.settings.manualTransaction.autoSuggestFriends) {
      const preselected = suggestion.suggestedFriends
        .filter((f) => f.isPreselected)
        .map((f) => f.id);
      return preselected.length > 0
        ? preselected
        : suggestion.suggestedFriends.map((f) => f.id);
    }
    return [];
  }, [transaction, suggestion.suggestedFriends, state.settings.manualTransaction.autoSuggestFriends]);

  const [step, setStep] = useState<WorkflowStep>('configure');
  const [selectedFriendIds, setSelectedFriendIds] = useState<string[]>(initialSelectedFriendIds);
  const [selectedGroupId, setSelectedGroupId] = useState<string | null>(
    transaction?.splitDetails?.groupId ?? suggestion.suggestedGroupId ?? null
  );
  const [splitMode, setSplitMode] = useState<SplitMode>(
    transaction?.splitDetails?.mode ??
      suggestion.suggestedSplitMode ??
      state.settings.manualTransaction.defaultSplitMode
  );
  const [includeSelf, setIncludeSelf] = useState<boolean>(
    transaction?.splitDetails?.includeSelf ?? true
  );
  const [customInputs, setCustomInputs] = useState<Record<string, string>>(() => {
    const initial: Record<string, string> = {};
    if (transaction?.splitDetails) {
      for (const p of transaction.splitDetails.participants) {
        initial[p.participantId] = String(p.shareAmount);
      }
    }
    return initial;
  });
  const [splitNote, setSplitNote] = useState<string>(transaction?.notes ?? '');
  const [confirmedRecord, setConfirmedRecord] = useState<SplitRecord | null>(null);
  const [explicitlyConfirmed, setExplicitlyConfirmed] = useState(false);
  const [idempotencyKey, setIdempotencyKey] = useState<string>('');
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const isBackendMode = state.authMode === 'backend';
  const isSplitwiseConnected = state.splitwiseConnection.status === 'connected';

  // Add friend modal state
  const [isAddFriendVisible, setIsAddFriendVisible] = useState(false);
  const [newFriendName, setNewFriendName] = useState('');
  const [newFriendPhone, setNewFriendPhone] = useState('');
  const [newFriendError, setNewFriendError] = useState<string | null>(null);
  const [addingFriend, setAddingFriend] = useState(false);

  const selectedFriends = useMemo(
    () => state.friends.filter((f) => selectedFriendIds.includes(f.id)),
    [state.friends, selectedFriendIds]
  );

  const baseParticipants = useMemo(() => {
    const list: { participantId: string; name: string; isSelf: boolean }[] = [];
    if (includeSelf) {
      list.push({
        participantId: 'self',
        name: `${state.user.name} (You)`,
        isSelf: true,
      });
    }
    for (const friend of selectedFriends) {
      list.push({
        participantId: friend.id,
        name: friend.name,
        isSelf: false,
      });
    }
    return list;
  }, [includeSelf, selectedFriends, state.user.name]);

  const equalShares = useMemo(() => {
    if (!transaction) return [];
    return calculateEqualShares(transaction.amount, baseParticipants);
  }, [transaction, baseParticipants]);

  const activeParticipants: SplitParticipant[] = useMemo(() => {
    if (splitMode === 'equal') {
      return equalShares;
    }
    return baseParticipants.map((p) => {
      const fallback = equalShares.find((eq) => eq.participantId === p.participantId);
      const raw = customInputs[p.participantId] ?? (fallback ? String(fallback.shareAmount) : '0');
      const parsed = Number.parseFloat(raw);
      return {
        ...p,
        shareAmount: Number.isFinite(parsed) ? Number(parsed.toFixed(2)) : 0,
      };
    });
  }, [splitMode, equalShares, baseParticipants, customInputs]);

  const validation = useMemo(() => {
    if (!transaction) {
      return { isValid: false, allocatedTotal: 0, remainingAmount: 0, errorMessage: 'Missing transaction' };
    }
    return validateSplitShares(transaction.amount, activeParticipants);
  }, [transaction, activeParticipants]);

  if (!transaction) {
    return (
      <SafeAreaView style={[styles.safe, { backgroundColor: colors.background }]}>
        <ScreenHeader title="Split Expense" onBack={() => navigation.goBack()} />
        <EmptyState
          icon="alert-triangle"
          title="Transaction not found"
          description="Unable to load this transaction for splitting."
          actionLabel="Go Back"
          onAction={() => navigation.goBack()}
        />
      </SafeAreaView>
    );
  }

  const applyCombinationPreset = (combo: MerchantFriendCombination) => {
    setSelectedFriendIds(combo.friendIds);
    setSelectedGroupId(combo.groupId);
    setSplitMode(combo.splitMode);
  };

  const toggleFriend = (friendId: string) => {
    setSelectedFriendIds((prev) =>
      prev.includes(friendId)
        ? prev.filter((id) => id !== friendId)
        : [...prev, friendId]
    );
  };

  const handleSwitchMode = (nextMode: SplitMode) => {
    if (nextMode === 'custom' && splitMode === 'equal') {
      const seeded: Record<string, string> = {};
      for (const p of equalShares) {
        seeded[p.participantId] = String(p.shareAmount);
      }
      setCustomInputs(seeded);
    }
    setSplitMode(nextMode);
  };

  const handleDistributeRemaining = (participantId: string) => {
    const currentParticipant = activeParticipants.find((p) => p.participantId === participantId);
    const currentVal = currentParticipant?.shareAmount ?? 0;
    const adjusted = Math.max(0, Number((currentVal + validation.remainingAmount).toFixed(2)));
    setCustomInputs((prev) => ({
      ...prev,
      [participantId]: String(adjusted),
    }));
  };

  const handleCreateFriend = async () => {
    const trimmed = newFriendName.trim();
    if (!trimmed) {
      setNewFriendError('Please enter a friend name.');
      return;
    }
    setAddingFriend(true);
    try {
      const created = await addFriend({
        name: trimmed,
        phone: newFriendPhone.trim() || undefined,
      });
      setSelectedFriendIds((prev) => [...prev, created.id]);
      setNewFriendName('');
      setNewFriendPhone('');
      setNewFriendError(null);
      setIsAddFriendVisible(false);
    } catch (err) {
      setNewFriendError(err instanceof Error ? err.message : 'Unable to add friend.');
    } finally {
      setAddingFriend(false);
    }
  };

  const selectedGroup = state.groups.find((g) => g.id === selectedGroupId) ?? null;

  const handleEnterReview = () => {
    setExplicitlyConfirmed(false);
    setSubmitError(null);
    setIdempotencyKey(`sw_${transaction.id}_${Date.now()}`);
    setStep('review');
  };

  const handleConfirmSplit = async () => {
    if (isBackendMode && !explicitlyConfirmed) {
      setSubmitError('Please confirm the checkbox before creating the Splitwise expense.');
      return;
    }
    setSubmitError(null);
    setSubmitting(true);
    try {
      const record = await confirmSplitTransaction({
        transactionId: transaction.id,
        groupId: selectedGroup?.id ?? null,
        groupName: selectedGroup?.name ?? null,
        mode: splitMode,
        includeSelf,
        explicitConfirmation: true,
        idempotencyKey: idempotencyKey || `sw_${transaction.id}_${Date.now()}`,
        participants: activeParticipants,
        totalAmount: transaction.amount,
        note: splitNote.trim() || undefined,
      });
      setConfirmedRecord(record);
      setStep('confirmed');
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : 'Failed to create Splitwise expense.');
    } finally {
      setSubmitting(false);
    }
  };

  // STEP 3: CONFIRMED SCREEN
  if (step === 'confirmed' && confirmedRecord) {
    const isRealSync = !confirmedRecord.isSimulated;
    return (
      <SafeAreaView style={[styles.safe, { backgroundColor: colors.background }]} edges={['top', 'bottom']}>
        <ScreenHeader title={isRealSync ? 'Splitwise Expense Created' : 'Split Confirmed'} />
        <ScrollView
          contentContainerStyle={[
            styles.content,
            {
              paddingHorizontal: horizontalPadding,
              maxWidth: isDesktop || isTablet ? 760 : undefined,
              width: '100%',
              alignSelf: 'center',
            },
          ]}
          showsVerticalScrollIndicator={false}
        >
          <Card elevated style={styles.confirmHero}>
            <View style={[styles.successIconWrap, { backgroundColor: colors.successSoft }]}>
              <Feather name="check-circle" size={34} color={colors.success} />
            </View>
            <Text style={[styles.confirmTitle, { color: colors.text }]}>
              {isRealSync ? 'Synced to Splitwise' : 'Expense Split Simulated'}
            </Text>
            <Text style={[styles.confirmSub, { color: colors.textSecondary }]}>
              {transaction.merchantName} ·{' '}
              {formatCurrency(transaction.amount, transaction.currency)}
            </Text>
            <Badge
              label={
                isRealSync && confirmedRecord.externalSplitwiseExpenseId
                  ? `Splitwise Expense #${confirmedRecord.externalSplitwiseExpenseId}`
                  : 'Simulated Action · Mock Data Only'
              }
              variant={isRealSync ? 'success' : 'primary'}
            />
          </Card>

          <View style={[styles.simNotice, { backgroundColor: colors.infoSoft, borderColor: colors.info + '44' }]}>
            <Feather name="info" size={16} color={colors.info} />
            <Text style={[styles.simNoticeText, { color: colors.info }]}>
              {isRealSync
                ? `Expense #${confirmedRecord.externalSplitwiseExpenseId} was created via the official Splitwise API and saved to PostgreSQL.`
                : 'Offline mock mode: This is a simulated Splitwise expense creation. Connect to the Django backend and Splitwise to sync live expenses.'}
            </Text>
          </View>

          <Card style={styles.sectionCard}>
            <Text style={[styles.sectionTitle, { color: colors.text }]}>Summary</Text>
            {confirmedRecord.externalSplitwiseExpenseId ? (
              <View style={styles.summaryMeta}>
                <Text style={[styles.metaLabel, { color: colors.textMuted }]}>Splitwise ID</Text>
                <Text style={[styles.metaVal, { color: colors.success }]}>
                  #{confirmedRecord.externalSplitwiseExpenseId}
                </Text>
              </View>
            ) : null}
            <View style={styles.summaryMeta}>
              <Text style={[styles.metaLabel, { color: colors.textMuted }]}>Expense Status</Text>
              <Text style={[styles.metaVal, { color: colors.text }]}>
                {confirmedRecord.expenseStatus ?? (isRealSync ? 'synced' : 'simulated_synced')}
              </Text>
            </View>
            <View style={styles.summaryMeta}>
              <Text style={[styles.metaLabel, { color: colors.textMuted }]}>Splitwise Group</Text>
              <Text style={[styles.metaVal, { color: colors.text }]}>
                {confirmedRecord.groupName ?? 'Individual (No Group)'}
              </Text>
            </View>
            <View style={styles.summaryMeta}>
              <Text style={[styles.metaLabel, { color: colors.textMuted }]}>Split Mode</Text>
              <Text style={[styles.metaVal, { color: colors.text }]}>
                {confirmedRecord.mode === 'equal' ? 'Equal Split' : 'Custom Split'}
              </Text>
            </View>
            <View style={[styles.divider, { backgroundColor: colors.borderSubtle }]} />
            {confirmedRecord.participants.map((p) => (
              <View key={p.participantId} style={styles.sharePreviewRow}>
                <Text style={[styles.shareName, { color: colors.text }]}>{p.name}</Text>
                <Text style={[styles.shareValue, { color: colors.primary }]}>
                  {formatCurrency(p.shareAmount, transaction.currency)}
                </Text>
              </View>
            ))}
          </Card>

          <View style={styles.confirmActions}>
            <Button
              title="Back to Home"
              onPress={() => navigation.navigate('MainTabs', { screen: 'Home' })}
              size="lg"
            />
            <Button
              title="View Transaction Details"
              onPress={() =>
                navigation.replace('TransactionDetail', { transactionId: transaction.id })
              }
              variant="outline"
              size="md"
            />
          </View>
        </ScrollView>
      </SafeAreaView>
    );
  }

  // STEP 2: FINAL CONFIRMATION / REVIEW SCREEN
  if (step === 'review') {
    const unlinkedSelected = isBackendMode
      ? selectedFriends.filter((f) => !f.splitwiseFriendId)
      : [];

    return (
      <SafeAreaView style={[styles.safe, { backgroundColor: colors.background }]} edges={['top', 'bottom']}>
        <ScreenHeader
          title="Review & Confirm Split"
          subtitle={
            isBackendMode
              ? 'Confirm before posting to Splitwise'
              : 'Verify shares before simulating'
          }
          onBack={() => setStep('configure')}
        />
        <ScrollView
          contentContainerStyle={[
            styles.content,
            {
              paddingHorizontal: horizontalPadding,
              maxWidth: isDesktop || isTablet ? 760 : undefined,
              width: '100%',
              alignSelf: 'center',
            },
          ]}
          showsVerticalScrollIndicator={false}
        >
          {isBackendMode ? (
            <View
              style={[
                styles.simNotice,
                {
                  backgroundColor: isSplitwiseConnected ? colors.infoSoft : colors.dangerSoft,
                  borderColor: (isSplitwiseConnected ? colors.info : colors.danger) + '55',
                },
              ]}
            >
              <Feather
                name={isSplitwiseConnected ? 'shield' : 'alert-triangle'}
                size={16}
                color={isSplitwiseConnected ? colors.info : colors.danger}
              />
              <Text
                style={[
                  styles.simNoticeText,
                  { color: isSplitwiseConnected ? colors.info : colors.danger },
                ]}
              >
                {isSplitwiseConnected
                  ? `Connected to Splitwise (${state.splitwiseConnection.displayLabel}). Confirming will create a real expense on your Splitwise account.`
                  : 'Splitwise is not connected or authorization expired. Go to Profile to connect Splitwise before creating an expense.'}
              </Text>
            </View>
          ) : (
            <View style={[styles.simNotice, { backgroundColor: colors.warningSoft, borderColor: colors.warning + '55' }]}>
              <Feather name="shield" size={16} color={colors.warning} />
              <Text style={[styles.simNoticeText, { color: colors.warning }]}>
                Offline Mock Preview: Confirming updates local mock data only and does not sync with Splitwise.
              </Text>
            </View>
          )}

          {unlinkedSelected.length > 0 ? (
            <View style={[styles.simNotice, { backgroundColor: colors.warningSoft, borderColor: colors.warning + '55' }]}>
              <Feather name="alert-circle" size={16} color={colors.warning} />
              <Text style={[styles.simNoticeText, { color: colors.warning }]}>
                Friends without a Splitwise ID ({unlinkedSelected.map((f) => f.name).join(', ')}) cannot be synced until you sync friends from Splitwise.
              </Text>
            </View>
          ) : null}

          <Card elevated style={styles.sectionCard}>
            <View style={styles.txBanner}>
              <CategoryIcon category={transaction.category} size={44} />
              <View style={styles.txBannerInfo}>
                <Text style={[styles.txMerchant, { color: colors.text }]}>
                  {transaction.merchantName}
                </Text>
                <Text style={[styles.txMeta, { color: colors.textMuted }]}>
                  {formatDateTime(transaction.dateTime)} · {transaction.paymentMethod}
                </Text>
              </View>
              <Text style={[styles.txTotal, { color: colors.text }]}>
                {formatCurrency(transaction.amount, transaction.currency)}
              </Text>
            </View>

            <View style={[styles.divider, { backgroundColor: colors.borderSubtle }]} />

            <View style={styles.summaryMeta}>
              <Text style={[styles.metaLabel, { color: colors.textMuted }]}>Group</Text>
              <Text style={[styles.metaVal, { color: colors.text }]}>
                {selectedGroup?.name ?? 'No Group (1-on-1)'}
              </Text>
            </View>
            <View style={styles.summaryMeta}>
              <Text style={[styles.metaLabel, { color: colors.textMuted }]}>Split Type</Text>
              <Text style={[styles.metaVal, { color: colors.text }]}>
                {splitMode === 'equal' ? 'Equal Split' : 'Custom Amounts'}
              </Text>
            </View>
            {splitNote.trim() ? (
              <View style={styles.summaryMeta}>
                <Text style={[styles.metaLabel, { color: colors.textMuted }]}>Note</Text>
                <Text style={[styles.metaVal, { color: colors.text }]}>{splitNote.trim()}</Text>
              </View>
            ) : null}
          </Card>

          <Card style={styles.sectionCard}>
            <Text style={[styles.sectionTitle, { color: colors.text }]}>
              Participant Shares ({activeParticipants.length})
            </Text>
            {activeParticipants.map((p) => (
              <View key={p.participantId} style={styles.sharePreviewRow}>
                <View style={styles.participantChipLeft}>
                  <Avatar
                    name={p.name}
                    color={
                      p.isSelf
                        ? state.user.avatarColor
                        : state.friends.find((f) => f.id === p.participantId)?.avatarColor ??
                          colors.accent
                    }
                    size={32}
                  />
                  <Text style={[styles.shareName, { color: colors.text }]}>{p.name}</Text>
                </View>
                <Text style={[styles.shareValue, { color: colors.text }]}>
                  {formatCurrency(p.shareAmount, transaction.currency)}
                </Text>
              </View>
            ))}
            <View style={[styles.divider, { backgroundColor: colors.borderSubtle }]} />
            <View style={styles.sharePreviewRow}>
              <Text style={[styles.totalCheckLabel, { color: colors.textSecondary }]}>
                Total Allocated
              </Text>
              <Text style={[styles.totalCheckVal, { color: colors.success }]}>
                {formatCurrency(validation.allocatedTotal, transaction.currency)} /{' '}
                {formatCurrency(transaction.amount, transaction.currency)}
              </Text>
            </View>
          </Card>

          {submitError ? (
            <View style={[styles.simNotice, { backgroundColor: colors.dangerSoft, borderColor: colors.danger + '44' }]}>
              <Feather name="alert-circle" size={16} color={colors.danger} />
              <Text style={[styles.simNoticeText, { color: colors.danger }]}>
                {submitError}
              </Text>
            </View>
          ) : null}

          {isBackendMode ? (
            <TouchableOpacity
              onPress={() => setExplicitlyConfirmed((prev) => !prev)}
              activeOpacity={0.8}
              style={[
                styles.confirmCheckCard,
                {
                  backgroundColor: colors.surface,
                  borderColor: explicitlyConfirmed ? colors.primary : colors.border,
                },
              ]}
            >
              <View
                style={[
                  styles.checkbox,
                  {
                    backgroundColor: explicitlyConfirmed ? colors.primary : colors.surface,
                    borderColor: explicitlyConfirmed ? colors.primary : colors.border,
                  },
                ]}
              >
                {explicitlyConfirmed ? (
                  <Feather name="check" size={14} color={colors.primaryText} />
                ) : null}
              </View>
              <Text style={[styles.confirmCheckText, { color: colors.text }]}>
                I explicitly confirm creating this {formatCurrency(transaction.amount, transaction.currency)} expense on Splitwise.
              </Text>
            </TouchableOpacity>
          ) : null}

          <View style={styles.confirmActions}>
            <Button
              title={isBackendMode ? 'Create Expense on Splitwise' : 'Confirm Simulated Split'}
              onPress={handleConfirmSplit}
              loading={submitting}
              disabled={isBackendMode && (!explicitlyConfirmed || !isSplitwiseConnected || unlinkedSelected.length > 0)}
              size="lg"
              icon={<Feather name="check" size={18} color={colors.primaryText} />}
            />
            <Button
              title="Edit Split Details"
              onPress={() => setStep('configure')}
              variant="outline"
              size="md"
            />
          </View>
        </ScrollView>
      </SafeAreaView>
    );
  }

  // STEP 1: CONFIGURE SPLIT
  const currencySymbol = getCurrencySymbol(transaction.currency);
  const suggestedIdSet = new Set(suggestion.suggestedFriends.map((f) => f.id));

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: colors.background }]} edges={['top', 'bottom']}>
      <ScreenHeader
        title="Split Expense"
        subtitle={transaction.merchantName}
        onBack={() => navigation.goBack()}
      />

      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView
          contentContainerStyle={[
            styles.content,
            {
              paddingHorizontal: horizontalPadding,
              maxWidth: isDesktop || isTablet ? 760 : undefined,
              width: '100%',
              alignSelf: 'center',
            },
          ]}
          showsVerticalScrollIndicator={false}
        >
          {/* Merchant & Transaction Details */}
          <Card elevated style={styles.sectionCard}>
            <View style={styles.txBanner}>
              <CategoryIcon category={transaction.category} size={46} />
              <View style={styles.txBannerInfo}>
                <Text style={[styles.txMerchant, { color: colors.text }]}>
                  {transaction.merchantName}
                </Text>
                <Text style={[styles.txMeta, { color: colors.textMuted }]}>
                  {transaction.category} · {formatDateTime(transaction.dateTime)}
                </Text>
                <Text style={[styles.txMeta, { color: colors.textMuted }]}>
                  Paid via {transaction.paymentMethod}
                </Text>
              </View>
              <View style={styles.txRight}>
                <Text style={[styles.txTotal, { color: colors.text }]}>
                  {formatCurrency(transaction.amount, transaction.currency)}
                </Text>
                <Badge label="You Paid" variant="primary" />
              </View>
            </View>
          </Card>

          {/* Suggested Friends & Combinations from Merchant Memory */}
          {suggestion.historyEntry && suggestion.suggestedFriends.length > 0 ? (
            <Card style={[styles.sectionCard, { borderColor: colors.primary + '44' }]}>
              <View style={styles.suggestionHeader}>
                <View style={styles.suggestionTitleRow}>
                  <Feather name="zap" size={15} color={colors.primary} />
                  <Text style={[styles.suggestionTitle, { color: colors.text }]}>
                    Smart Suggestions for {transaction.merchantName}
                  </Text>
                </View>
                <Badge
                  label={`${suggestion.historyEntry.splitCount} past split${suggestion.historyEntry.splitCount === 1 ? '' : 's'}`}
                  variant="primary"
                />
              </View>
              <Text style={[styles.suggestionSub, { color: colors.textMuted }]}>
                Ranked by frequency & recency. Preselected as editable choices — tap to add or remove, or pick a past group preset.
              </Text>

              {suggestion.suggestedCombinations.length > 1 ? (
                <View style={styles.comboList}>
                  <Text style={[styles.comboSectionLabel, { color: colors.textSecondary }]}>
                    Saved Friend & Group Combinations
                  </Text>
                  <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    contentContainerStyle={styles.comboScroll}
                  >
                    {suggestion.suggestedCombinations.map((combo, idx) => {
                      const comboActive =
                        combo.groupId === selectedGroupId &&
                        combo.friendIds.length === selectedFriendIds.length &&
                        combo.friendIds.every((id) => selectedFriendIds.includes(id));
                      const names = combo.friends
                        .map((f) => f.name.split(' ')[0])
                        .join(', ');
                      return (
                        <TouchableOpacity
                          key={combo.id}
                          onPress={() => applyCombinationPreset(combo)}
                          style={[
                            styles.comboChip,
                            {
                              backgroundColor: comboActive
                                ? colors.primarySoft
                                : colors.surfaceSecondary,
                              borderColor: comboActive ? colors.primary : colors.border,
                            },
                          ]}
                        >
                          <View style={styles.comboTopRow}>
                            <Text
                              style={[
                                styles.comboTitle,
                                { color: comboActive ? colors.primary : colors.text },
                              ]}
                            >
                              {combo.groupName ?? 'No Group'} · {combo.selectionCount}x
                            </Text>
                            {idx === 0 ? <Badge label="Top" variant="primary" /> : null}
                          </View>
                          <Text style={[styles.comboFriends, { color: colors.textMuted }]}>
                            {names}
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                  </ScrollView>
                </View>
              ) : null}

              <View style={styles.suggestedChipsRow}>
                {suggestion.suggestedFriends.map((friend) => {
                  const selected = selectedFriendIds.includes(friend.id);
                  return (
                    <TouchableOpacity
                      key={friend.id}
                      onPress={() => toggleFriend(friend.id)}
                      style={[
                        styles.suggestedChip,
                        {
                          backgroundColor: selected ? colors.primarySoft : colors.surfaceSecondary,
                          borderColor: selected ? colors.primary : colors.border,
                        },
                      ]}
                    >
                      <Avatar name={friend.name} color={friend.avatarColor} size={24} />
                      <Text
                        style={[
                          styles.suggestedChipText,
                          { color: selected ? colors.primary : colors.text },
                        ]}
                      >
                        {friend.name.split(' ')[0]} ({friend.selectionCount}x)
                      </Text>
                      <Feather
                        name={selected ? 'check-circle' : 'circle'}
                        size={14}
                        color={selected ? colors.primary : colors.textMuted}
                      />
                    </TouchableOpacity>
                  );
                })}
              </View>
            </Card>
          ) : null}

          {/* Friends Selector + Add Friend */}
          <Card style={styles.sectionCard}>
            <View style={styles.cardHeaderRow}>
              <View>
                <Text style={[styles.sectionTitle, { color: colors.text }]}>
                  Select Friends ({selectedFriendIds.length})
                </Text>
                <Text style={[styles.cardSub, { color: colors.textMuted }]}>
                  Choose who shares this expense
                </Text>
              </View>
              <TouchableOpacity
                onPress={() => setIsAddFriendVisible(true)}
                style={[styles.addFriendBtn, { backgroundColor: colors.primarySoft }]}
              >
                <Feather name="user-plus" size={14} color={colors.primary} />
                <Text style={[styles.addFriendText, { color: colors.primary }]}>
                  Add Friend
                </Text>
              </TouchableOpacity>
            </View>

            <View style={styles.friendsList}>
              {state.friends.map((friend) => {
                const isSelected = selectedFriendIds.includes(friend.id);
                const isSuggested = suggestedIdSet.has(friend.id);
                return (
                  <TouchableOpacity
                    key={friend.id}
                    onPress={() => toggleFriend(friend.id)}
                    activeOpacity={0.75}
                    style={[
                      styles.friendRow,
                      {
                        backgroundColor: isSelected
                          ? `${colors.primary}12`
                          : colors.surfaceSecondary,
                        borderColor: isSelected ? colors.primary : 'transparent',
                      },
                    ]}
                  >
                    <View style={styles.friendLeft}>
                      <Avatar name={friend.name} color={friend.avatarColor} size={36} />
                      <View style={styles.friendMeta}>
                        <View style={styles.friendNameRow}>
                          <Text style={[styles.friendName, { color: colors.text }]}>
                            {friend.name}
                          </Text>
                          {isSuggested ? <Badge label="Suggested" variant="info" /> : null}
                        </View>
                        <Text style={[styles.friendSub, { color: colors.textMuted }]}>
                          Splitwise: {friend.splitwiseStatus.replace('_', ' ')}
                        </Text>
                      </View>
                    </View>
                    <View
                      style={[
                        styles.checkbox,
                        {
                          backgroundColor: isSelected ? colors.primary : colors.surface,
                          borderColor: isSelected ? colors.primary : colors.border,
                        },
                      ]}
                    >
                      {isSelected ? (
                        <Feather name="check" size={14} color={colors.primaryText} />
                      ) : null}
                    </View>
                  </TouchableOpacity>
                );
              })}
            </View>
          </Card>

          {/* Splitwise Group Selector */}
          <Card style={styles.sectionCard}>
            <Text style={[styles.sectionTitle, { color: colors.text }]}>
              Splitwise Group
            </Text>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.groupChips}
            >
              <TouchableOpacity
                onPress={() => setSelectedGroupId(null)}
                style={[
                  styles.groupChip,
                  {
                    backgroundColor:
                      selectedGroupId === null ? colors.primary : colors.surfaceSecondary,
                    borderColor: selectedGroupId === null ? colors.primary : colors.border,
                  },
                ]}
              >
                <Text
                  style={[
                    styles.groupChipText,
                    {
                      color: selectedGroupId === null ? colors.primaryText : colors.text,
                    },
                  ]}
                >
                  No Group (1-on-1)
                </Text>
              </TouchableOpacity>

              {state.groups.map((grp) => {
                const active = selectedGroupId === grp.id;
                return (
                  <TouchableOpacity
                    key={grp.id}
                    onPress={() => setSelectedGroupId(grp.id)}
                    style={[
                      styles.groupChip,
                      {
                        backgroundColor: active ? colors.primary : colors.surfaceSecondary,
                        borderColor: active ? colors.primary : colors.border,
                      },
                    ]}
                  >
                    <Feather
                      name="layers"
                      size={13}
                      color={active ? colors.primaryText : colors.textSecondary}
                    />
                    <Text
                      style={[
                        styles.groupChipText,
                        { color: active ? colors.primaryText : colors.text },
                      ]}
                    >
                      {grp.name}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          </Card>

          {/* Split Mode & Shares */}
          <Card style={styles.sectionCard}>
            <View style={styles.cardHeaderRow}>
              <Text style={[styles.sectionTitle, { color: colors.text }]}>Split Method</Text>
              <View style={styles.includeSelfRow}>
                <Text style={[styles.includeSelfLabel, { color: colors.textSecondary }]}>
                  Include me
                </Text>
                <Switch
                  value={includeSelf}
                  onValueChange={setIncludeSelf}
                  trackColor={{ false: colors.border, true: colors.primary }}
                  thumbColor="#FFFFFF"
                />
              </View>
            </View>

            <View style={[styles.segmented, { backgroundColor: colors.surfaceSecondary }]}>
              <TouchableOpacity
                onPress={() => handleSwitchMode('equal')}
                style={[
                  styles.segmentBtn,
                  splitMode === 'equal' && {
                    backgroundColor: colors.surface,
                    borderColor: colors.border,
                    borderWidth: 1,
                  },
                ]}
              >
                <Text
                  style={[
                    styles.segmentLabel,
                    { color: splitMode === 'equal' ? colors.primary : colors.textMuted },
                  ]}
                >
                  Equal Split
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() => handleSwitchMode('custom')}
                style={[
                  styles.segmentBtn,
                  splitMode === 'custom' && {
                    backgroundColor: colors.surface,
                    borderColor: colors.border,
                    borderWidth: 1,
                  },
                ]}
              >
                <Text
                  style={[
                    styles.segmentLabel,
                    { color: splitMode === 'custom' ? colors.primary : colors.textMuted },
                  ]}
                >
                  Custom Split
                </Text>
              </TouchableOpacity>
            </View>

            {/* Individual Share Breakdown */}
            <View style={styles.sharesContainer}>
              {activeParticipants.length === 0 ? (
                <Text style={[styles.emptyHint, { color: colors.textMuted }]}>
                  Select at least one friend above to calculate shares.
                </Text>
              ) : (
                activeParticipants.map((p) => (
                  <View
                    key={p.participantId}
                    style={[
                      styles.shareRow,
                      { borderBottomColor: colors.borderSubtle },
                    ]}
                  >
                    <View style={styles.participantChipLeft}>
                      <Avatar
                        name={p.name}
                        color={
                          p.isSelf
                            ? state.user.avatarColor
                            : state.friends.find((f) => f.id === p.participantId)
                                ?.avatarColor ?? colors.accent
                        }
                        size={32}
                      />
                      <Text style={[styles.shareName, { color: colors.text }]} numberOfLines={1}>
                        {p.name}
                      </Text>
                    </View>

                    {splitMode === 'equal' ? (
                      <Text style={[styles.shareValue, { color: colors.text }]}>
                        {formatCurrency(p.shareAmount, transaction.currency)}
                      </Text>
                    ) : (
                      <View style={styles.customInputWrap}>
                        {Math.abs(validation.remainingAmount) > 0.01 ? (
                          <TouchableOpacity
                            onPress={() => handleDistributeRemaining(p.participantId)}
                            style={[styles.fillBtn, { backgroundColor: colors.surfaceSecondary }]}
                          >
                            <Text style={[styles.fillBtnText, { color: colors.primary }]}>
                              Match
                            </Text>
                          </TouchableOpacity>
                        ) : null}
                        <View
                          style={[
                            styles.amountInputBox,
                            {
                              backgroundColor: colors.inputBackground,
                              borderColor: colors.border,
                            },
                          ]}
                        >
                          <Text style={[styles.currencyPrefix, { color: colors.textMuted }]}>
                            {currencySymbol}
                          </Text>
                          <TextInput
                            value={
                              customInputs[p.participantId] ?? String(p.shareAmount)
                            }
                            onChangeText={(val) =>
                              setCustomInputs((prev) => ({
                                ...prev,
                                [p.participantId]: val.replace(/[^0-9.]/g, ''),
                              }))
                            }
                            keyboardType="decimal-pad"
                            style={[styles.amountInput, { color: colors.text }]}
                            placeholder="0"
                            placeholderTextColor={colors.textMuted}
                          />
                        </View>
                      </View>
                    )}
                  </View>
                ))
              )}
            </View>

            {/* Total & Validation Bar */}
            <View
              style={[
                styles.validationBox,
                {
                  backgroundColor: validation.isValid
                    ? colors.successSoft
                    : colors.dangerSoft,
                },
              ]}
            >
              <View style={styles.validationTop}>
                <View style={styles.validationLeft}>
                  <Feather
                    name={validation.isValid ? 'check-circle' : 'alert-circle'}
                    size={16}
                    color={validation.isValid ? colors.success : colors.danger}
                  />
                  <Text
                    style={[
                      styles.validationTitle,
                      { color: validation.isValid ? colors.success : colors.danger },
                    ]}
                  >
                    {validation.isValid ? 'Shares Match Total' : 'Validation Required'}
                  </Text>
                </View>
                <Text
                  style={[
                    styles.validationAmounts,
                    { color: validation.isValid ? colors.success : colors.danger },
                  ]}
                >
                  {formatCurrency(validation.allocatedTotal, transaction.currency)} /{' '}
                  {formatCurrency(transaction.amount, transaction.currency)}
                </Text>
              </View>
              {!validation.isValid && validation.errorMessage ? (
                <Text style={[styles.validationMsg, { color: colors.danger }]}>
                  {validation.errorMessage}
                </Text>
              ) : null}
            </View>
          </Card>

          {/* Optional Split Note */}
          <Card style={styles.sectionCard}>
            <Text style={[styles.sectionTitle, { color: colors.text }]}>Note (Optional)</Text>
            <TextInput
              value={splitNote}
              onChangeText={setSplitNote}
              placeholder="Add a note for this split..."
              placeholderTextColor={colors.textMuted}
              style={[
                styles.noteInput,
                {
                  backgroundColor: colors.inputBackground,
                  borderColor: colors.border,
                  color: colors.text,
                },
              ]}
            />
          </Card>

          <Button
            title="Review & Confirm Split"
            onPress={handleEnterReview}
            disabled={!validation.isValid}
            size="lg"
            icon={<Feather name="arrow-right" size={18} color={colors.primaryText} />}
          />
        </ScrollView>
      </KeyboardAvoidingView>

      {/* Add Another Friend Modal */}
      <Modal
        visible={isAddFriendVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setIsAddFriendVisible(false)}
      >
        <View style={styles.modalBackdrop}>
          <View
            style={[
              styles.modalCard,
              { backgroundColor: colors.surface, borderColor: colors.border },
            ]}
          >
            <View style={styles.modalHeader}>
              <Text style={[styles.modalTitle, { color: colors.text }]}>
                Add Another Friend
              </Text>
              <TouchableOpacity onPress={() => setIsAddFriendVisible(false)}>
                <Feather name="x" size={20} color={colors.textMuted} />
              </TouchableOpacity>
            </View>

            <Text style={[styles.inputLabel, { color: colors.textSecondary }]}>
              Friend Name *
            </Text>
            <TextInput
              value={newFriendName}
              onChangeText={(text) => {
                setNewFriendName(text);
                setNewFriendError(null);
              }}
              placeholder="e.g., Siddharth Rao"
              placeholderTextColor={colors.textMuted}
              style={[
                styles.modalInput,
                {
                  backgroundColor: colors.inputBackground,
                  borderColor: colors.border,
                  color: colors.text,
                },
              ]}
            />

            <Text style={[styles.inputLabel, { color: colors.textSecondary }]}>
              Phone Number (Optional)
            </Text>
            <TextInput
              value={newFriendPhone}
              onChangeText={setNewFriendPhone}
              placeholder="e.g., +91 98123 45678"
              placeholderTextColor={colors.textMuted}
              keyboardType="phone-pad"
              style={[
                styles.modalInput,
                {
                  backgroundColor: colors.inputBackground,
                  borderColor: colors.border,
                  color: colors.text,
                },
              ]}
            />

            {newFriendError ? (
              <Text style={[styles.errorText, { color: colors.danger }]}>
                {newFriendError}
              </Text>
            ) : null}

            <View style={styles.modalActions}>
              <Button
                title="Cancel"
                onPress={() => setIsAddFriendVisible(false)}
                variant="outline"
                style={styles.flex}
              />
              <Button
                title="Add & Select"
                onPress={handleCreateFriend}
                loading={addingFriend}
                style={styles.flex}
              />
            </View>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  safe: {
    flex: 1,
  },
  flex: {
    flex: 1,
  },
  content: {
    padding: Spacing.base,
    paddingBottom: Spacing.xxl,
    gap: Spacing.base,
  },
  sectionCard: {
    gap: Spacing.md,
  },
  txBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
  },
  txBannerInfo: {
    flex: 1,
    gap: 2,
  },
  txMerchant: {
    ...Typography.h3,
  },
  txMeta: {
    ...Typography.caption,
  },
  txRight: {
    alignItems: 'flex-end',
    gap: 4,
  },
  txTotal: {
    ...Typography.h2,
  },
  suggestionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: Spacing.sm,
  },
  suggestionTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flex: 1,
  },
  suggestionTitle: {
    ...Typography.bodyMedium,
    fontWeight: '700',
    flex: 1,
  },
  suggestionSub: {
    ...Typography.caption,
  },
  suggestedChipsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.sm,
  },
  comboList: {
    gap: Spacing.xs,
  },
  comboSectionLabel: {
    ...Typography.micro,
  },
  comboScroll: {
    gap: Spacing.sm,
  },
  comboChip: {
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
    borderRadius: Radius.md,
    borderWidth: 1,
    gap: 4,
    minWidth: 160,
  },
  comboTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.xs,
  },
  comboTitle: {
    ...Typography.caption,
    fontWeight: '700',
  },
  comboFriends: {
    ...Typography.micro,
  },
  suggestedChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: Spacing.sm,
    paddingVertical: 6,
    borderRadius: Radius.full,
    borderWidth: 1,
  },
  suggestedChipText: {
    ...Typography.caption,
    fontWeight: '600',
  },
  cardHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: Spacing.sm,
  },
  sectionTitle: {
    ...Typography.h3,
  },
  cardSub: {
    ...Typography.caption,
    marginTop: 2,
  },
  addFriendBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: Spacing.md,
    paddingVertical: 7,
    borderRadius: Radius.full,
  },
  addFriendText: {
    ...Typography.caption,
    fontWeight: '700',
  },
  friendsList: {
    gap: Spacing.sm,
  },
  friendRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: Spacing.sm,
    borderRadius: Radius.md,
    borderWidth: 1,
  },
  friendLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    flex: 1,
  },
  friendMeta: {
    flex: 1,
    gap: 2,
  },
  friendNameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs,
    flexWrap: 'wrap',
  },
  friendName: {
    ...Typography.bodyMedium,
    fontWeight: '600',
  },
  friendSub: {
    ...Typography.micro,
    textTransform: 'capitalize',
  },
  checkbox: {
    width: 22,
    height: 22,
    borderRadius: 6,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  groupChips: {
    gap: Spacing.sm,
  },
  groupChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: Spacing.md,
    paddingVertical: 8,
    borderRadius: Radius.full,
    borderWidth: 1,
  },
  groupChipText: {
    ...Typography.caption,
    fontWeight: '600',
  },
  includeSelfRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs,
  },
  includeSelfLabel: {
    ...Typography.caption,
  },
  segmented: {
    flexDirection: 'row',
    padding: 4,
    borderRadius: Radius.md,
    gap: 4,
  },
  segmentBtn: {
    flex: 1,
    paddingVertical: 8,
    borderRadius: Radius.sm,
    alignItems: 'center',
  },
  segmentLabel: {
    ...Typography.caption,
    fontWeight: '700',
  },
  sharesContainer: {
    gap: Spacing.xs,
  },
  emptyHint: {
    ...Typography.body,
    textAlign: 'center',
    paddingVertical: Spacing.md,
  },
  shareRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: Spacing.sm,
    borderBottomWidth: 1,
    gap: Spacing.sm,
  },
  participantChipLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    flex: 1,
  },
  shareName: {
    ...Typography.bodyMedium,
    flex: 1,
  },
  shareValue: {
    ...Typography.bodyMedium,
    fontWeight: '700',
  },
  customInputWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs,
  },
  fillBtn: {
    paddingHorizontal: Spacing.sm,
    paddingVertical: 6,
    borderRadius: Radius.sm,
  },
  fillBtnText: {
    ...Typography.micro,
  },
  amountInputBox: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderRadius: Radius.sm,
    paddingHorizontal: Spacing.sm,
    height: 36,
    width: 96,
  },
  currencyPrefix: {
    ...Typography.bodyMedium,
    marginRight: 4,
  },
  amountInput: {
    flex: 1,
    ...Typography.bodyMedium,
    fontWeight: '600',
    paddingVertical: 0,
    textAlign: 'right',
  },
  validationBox: {
    padding: Spacing.md,
    borderRadius: Radius.md,
    gap: 4,
  },
  validationTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: Spacing.sm,
  },
  validationLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  validationTitle: {
    ...Typography.caption,
    fontWeight: '700',
  },
  validationAmounts: {
    ...Typography.caption,
    fontWeight: '700',
  },
  validationMsg: {
    ...Typography.caption,
  },
  noteInput: {
    borderWidth: 1,
    borderRadius: Radius.md,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
    ...Typography.body,
  },
  simNotice: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Spacing.sm,
    padding: Spacing.md,
    borderRadius: Radius.md,
    borderWidth: 1,
  },
  simNoticeText: {
    ...Typography.caption,
    flex: 1,
    lineHeight: 18,
  },
  divider: {
    height: 1,
  },
  summaryMeta: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: Spacing.sm,
  },
  metaLabel: {
    ...Typography.body,
  },
  metaVal: {
    ...Typography.bodyMedium,
    fontWeight: '600',
  },
  sharePreviewRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 4,
  },
  totalCheckLabel: {
    ...Typography.bodyMedium,
    fontWeight: '600',
  },
  totalCheckVal: {
    ...Typography.bodyMedium,
    fontWeight: '700',
  },
  confirmHero: {
    alignItems: 'center',
    paddingVertical: Spacing.xl,
    gap: Spacing.sm,
  },
  successIconWrap: {
    width: 64,
    height: 64,
    borderRadius: 32,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: Spacing.xs,
  },
  confirmTitle: {
    ...Typography.h1,
  },
  confirmSub: {
    ...Typography.bodyMedium,
  },
  confirmActions: {
    gap: Spacing.sm,
    marginTop: Spacing.xs,
  },
  confirmCheckCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
    padding: Spacing.md,
    borderRadius: Radius.md,
    borderWidth: 1,
  },
  confirmCheckText: {
    ...Typography.bodyMedium,
    flex: 1,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.55)',
    justifyContent: 'center',
    padding: Spacing.lg,
  },
  modalCard: {
    borderRadius: Radius.lg,
    borderWidth: 1,
    padding: Spacing.lg,
    gap: Spacing.sm,
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: Spacing.xs,
  },
  modalTitle: {
    ...Typography.h2,
  },
  inputLabel: {
    ...Typography.caption,
    marginTop: Spacing.xs,
  },
  modalInput: {
    borderWidth: 1,
    borderRadius: Radius.md,
    paddingHorizontal: Spacing.md,
    height: 42,
    ...Typography.body,
  },
  errorText: {
    ...Typography.caption,
  },
  modalActions: {
    flexDirection: 'row',
    gap: Spacing.sm,
    marginTop: Spacing.md,
  },
});
