/// <reference types="node" />
import assert from 'node:assert/strict';
import test from 'node:test';
import { appReducer, initialAppState } from '../../context/appReducer';
import {
  INITIAL_TRANSACTIONS,
  MOCK_FRIENDS,
  MOCK_MERCHANT_FRIEND_HISTORY,
  REFERENCE_CURRENT_DATE,
} from '../../data/mockData';
import { formatCurrency } from '../formatters';
import {
  calculateEqualShares,
  computeFrequencyRecencyScore,
  getSuggestedFriendsForMerchant,
  normalizeMerchantName,
  validateSplitShares,
} from '../splitCalculations';
import {
  computeCategoryBreakdown,
  computeDashboardSummary,
  computeMerchantSpending,
  computeMonthlySpending,
  computeWeeklyTrend,
  filterTransactions,
} from '../transactionFilters';

test('formatCurrency formats INR amounts cleanly', () => {
  assert.equal(formatCurrency(1200, 'INR'), '₹1,200');
  assert.equal(formatCurrency(18000, 'INR'), '₹18,000');
  assert.equal(formatCurrency(450, 'INR', { signed: true }), '+₹450');
  assert.equal(formatCurrency(-340, 'INR', { signed: true }), '-₹340');
});

test('calculateEqualShares splits ₹1,200 equally across 3 participants', () => {
  const shares = calculateEqualShares(1200, [
    { participantId: 'self', name: 'Rohan Mehta (You)', isSelf: true },
    { participantId: 'friend_1', name: 'Aarav Sharma', isSelf: false },
    { participantId: 'friend_2', name: 'Priya Nair', isSelf: false },
  ]);

  assert.equal(shares.length, 3);
  assert.deepEqual(
    shares.map((s) => s.shareAmount),
    [400, 400, 400]
  );
  const validation = validateSplitShares(1200, shares);
  assert.equal(validation.isValid, true);
  assert.equal(validation.allocatedTotal, 1200);
});

test('calculateEqualShares handles indivisible totals with exact paise sum', () => {
  const shares = calculateEqualShares(1000, [
    { participantId: 'self', name: 'You', isSelf: true },
    { participantId: 'friend_1', name: 'Aarav', isSelf: false },
    { participantId: 'friend_2', name: 'Priya', isSelf: false },
  ]);

  assert.deepEqual(
    shares.map((s) => s.shareAmount),
    [333.34, 333.33, 333.33]
  );
  const validation = validateSplitShares(1000, shares);
  assert.equal(validation.isValid, true);
  assert.equal(validation.allocatedTotal, 1000);
});

test('validateSplitShares rejects unequal custom splits and missing friends', () => {
  const unequal = validateSplitShares(1200, [
    { participantId: 'self', name: 'You', isSelf: true, shareAmount: 500 },
    { participantId: 'friend_1', name: 'Aarav', isSelf: false, shareAmount: 500 },
  ]);
  assert.equal(unequal.isValid, false);
  assert.equal(unequal.remainingAmount, 200);

  const noFriend = validateSplitShares(1200, [
    { participantId: 'self', name: 'You', isSelf: true, shareAmount: 1200 },
  ]);
  assert.equal(noFriend.isValid, false);

  const validCustom = validateSplitShares(1200, [
    { participantId: 'self', name: 'You', isSelf: true, shareAmount: 500 },
    { participantId: 'friend_1', name: 'Aarav', isSelf: false, shareAmount: 450 },
    { participantId: 'friend_2', name: 'Priya', isSelf: false, shareAmount: 250 },
  ]);
  assert.equal(validCustom.isValid, true);
  assert.equal(validCustom.allocatedTotal, 1200);
});

test('getSuggestedFriendsForMerchant returns ABC Grocery historical friends', () => {
  const result = getSuggestedFriendsForMerchant(
    'ABC Grocery',
    'm_abc_grocery',
    MOCK_MERCHANT_FRIEND_HISTORY,
    MOCK_FRIENDS
  );
  assert.ok(result.historyEntry);
  assert.equal(result.suggestedFriends.length, 3);
  assert.deepEqual(
    result.suggestedFriends.slice(0, 2).map((f) => f.name),
    ['Aarav Sharma', 'Priya Nair']
  );
  assert.equal(result.suggestedCombinations.length, 2);
  assert.equal(result.suggestedGroupId, 'grp_flat402');
});

test('normalizeMerchantName and frequency-recency ranking support multiple combinations', () => {
  assert.equal(normalizeMerchantName('UPI-ABC Grocery'), 'abc grocery');
  assert.equal(normalizeMerchantName('POS   ABC   Grocery*'), 'abc grocery');

  const ref = new Date('2026-12-17T12:00:00Z');
  const freq3Old = computeFrequencyRecencyScore(3, '2026-12-01T12:00:00Z', ref);
  const freq1Recent = computeFrequencyRecencyScore(1, '2026-12-16T12:00:00Z', ref);
  const freq1Old = computeFrequencyRecencyScore(1, '2026-11-20T12:00:00Z', ref);

  assert.ok(freq3Old > freq1Recent);
  assert.ok(freq1Recent > freq1Old);

  const historyRes = getSuggestedFriendsForMerchant(
    'UPI-ABC Grocery',
    'm_abc_grocery',
    MOCK_MERCHANT_FRIEND_HISTORY,
    MOCK_FRIENDS,
    ref
  );
  assert.equal(historyRes.suggestedCombinations[0].groupId, 'grp_flat402');
  assert.equal(historyRes.suggestedCombinations[0].selectionCount, 3);
  assert.equal(historyRes.suggestedCombinations[1].groupId, 'grp_weekend');
});

test('filterTransactions filters by search, category, split status, and date', () => {
  const waiting = filterTransactions(
    INITIAL_TRANSACTIONS,
    { searchQuery: '', dateRange: 'all', category: 'All', splitStatus: 'waiting' },
    REFERENCE_CURRENT_DATE
  );
  assert.ok(waiting.some((t) => t.merchantName === 'ABC Grocery' && t.amount === 1200));

  const searchAbc = filterTransactions(
    INITIAL_TRANSACTIONS,
    { searchQuery: 'ABC', dateRange: 'today', category: 'Grocery', splitStatus: 'waiting' },
    REFERENCE_CURRENT_DATE
  );
  assert.equal(searchAbc.length, 1);
  assert.equal(searchAbc[0].id, 'tx_abc_1200');
});

test('analytics and dashboard calculations return consistent totals', () => {
  const summary = computeDashboardSummary(
    INITIAL_TRANSACTIONS,
    MOCK_FRIENDS,
    REFERENCE_CURRENT_DATE
  );
  assert.ok(summary.totalPaidByUserThisMonth > 0);
  assert.ok(summary.amountSharedWithFriendsThisMonth > 0);
  assert.equal(summary.waitingToSplitCount, 4);

  const monthly = computeMonthlySpending(INITIAL_TRANSACTIONS, REFERENCE_CURRENT_DATE, 6);
  assert.equal(monthly.length, 6);

  const categories = computeCategoryBreakdown(INITIAL_TRANSACTIONS, REFERENCE_CURRENT_DATE);
  assert.ok(categories.length > 0);

  const merchants = computeMerchantSpending(INITIAL_TRANSACTIONS, 5);
  assert.equal(merchants.length, 5);

  const weekly = computeWeeklyTrend(INITIAL_TRANSACTIONS, REFERENCE_CURRENT_DATE);
  assert.equal(weekly.length, 7);
});

test('appReducer supports manual transaction, friend addition, and simulated split flow', () => {
  let state = initialAppState;

  // 1. Add manual transaction
  state = appReducer(state, {
    type: 'ADD_TRANSACTION',
    payload: {
      id: 'tx_manual_test',
      merchantId: 'm_chai_point',
      merchantName: 'Chai Point',
      amount: 240,
      currency: 'INR',
      dateTime: '2026-12-15T14:00:00+05:30',
      category: 'Food',
      paymentMethod: 'UPI',
      paymentStatus: 'Paid',
      splitStatus: 'waiting',
      isManual: true,
    },
  });
  assert.equal(state.transactions[0].merchantName, 'Chai Point');
  assert.ok(state.merchants.some((m) => m.name === 'Chai Point'));

  // 2. Add friend
  state = appReducer(state, {
    type: 'ADD_FRIEND',
    payload: {
      id: 'friend_new',
      name: 'Siddharth Rao',
      email: 'sid@example.com',
      phone: '+91 98123 45678',
      avatarColor: '#0EA5E9',
      splitwiseStatus: 'not_linked',
      netBalance: 0,
      lastActivityAt: '2026-12-15T14:10:00+05:30',
    },
  });
  assert.equal(state.friends[0].name, 'Siddharth Rao');

  // 3. Confirm simulated split on ABC Grocery ₹1,200
  const aaravBefore = state.friends.find((f) => f.id === 'friend_1')!.netBalance;
  const priyaBefore = state.friends.find((f) => f.id === 'friend_2')!.netBalance;

  state = appReducer(state, {
    type: 'CONFIRM_SPLIT',
    payload: {
      transactionId: 'tx_abc_1200',
      selectedFriendIds: ['friend_1', 'friend_2'],
      splitRecord: {
        id: 'split_test_1',
        transactionId: 'tx_abc_1200',
        groupId: 'grp_flat402',
        groupName: 'Flat 402 Crew',
        mode: 'equal',
        includeSelf: true,
        totalAmount: 1200,
        createdAt: '2026-12-15T14:30:00+05:30',
        isSimulated: true,
        participants: [
          { participantId: 'self', name: 'Rohan Mehta (You)', isSelf: true, shareAmount: 400 },
          { participantId: 'friend_1', name: 'Aarav Sharma', isSelf: false, shareAmount: 400 },
          { participantId: 'friend_2', name: 'Priya Nair', isSelf: false, shareAmount: 400 },
        ],
      },
    },
  });

  const abcTx = state.transactions.find((t) => t.id === 'tx_abc_1200')!;
  assert.equal(abcTx.splitStatus, 'split');
  assert.equal(abcTx.splitDetails?.isSimulated, true);
  assert.equal(state.friends.find((f) => f.id === 'friend_1')!.netBalance, aaravBefore + 400);
  assert.equal(state.friends.find((f) => f.id === 'friend_2')!.netBalance, priyaBefore + 400);
  const abcHistory = state.merchantHistory.find((h) => h.merchantId === 'm_abc_grocery')!;
  assert.equal(abcHistory.splitCount, 5);

  // 4. Confirm a second combination at ABC Grocery (Weekend Outings) and ensure both are kept
  state = appReducer(state, {
    type: 'ADD_TRANSACTION',
    payload: {
      id: 'tx_abc_850',
      merchantId: 'm_abc_grocery',
      merchantName: 'ABC Grocery',
      amount: 850,
      currency: 'INR',
      dateTime: '2026-12-17T10:00:00+05:30',
      category: 'Grocery',
      paymentMethod: 'UPI',
      paymentStatus: 'Paid',
      splitStatus: 'waiting',
    },
  });
  state = appReducer(state, {
    type: 'CONFIRM_SPLIT',
    payload: {
      transactionId: 'tx_abc_850',
      selectedFriendIds: ['friend_1', 'friend_6'],
      splitRecord: {
        id: 'split_test_2',
        transactionId: 'tx_abc_850',
        groupId: 'grp_weekend',
        groupName: 'Weekend Outings',
        mode: 'equal',
        includeSelf: true,
        totalAmount: 850,
        createdAt: '2026-12-17T10:15:00+05:30',
        isSimulated: true,
        participants: [
          { participantId: 'self', name: 'Rohan Mehta (You)', isSelf: true, shareAmount: 283.34 },
          { participantId: 'friend_1', name: 'Aarav Sharma', isSelf: false, shareAmount: 283.33 },
          { participantId: 'friend_6', name: 'Meera Krishnan', isSelf: false, shareAmount: 283.33 },
        ],
      },
    },
  });
  const abcHistoryAfter = state.merchantHistory.find((h) => h.merchantId === 'm_abc_grocery')!;
  assert.equal(abcHistoryAfter.splitCount, 6);
  assert.equal(abcHistoryAfter.combinations?.length, 2);
  const weekendCombo = abcHistoryAfter.combinations!.find((c) => c.groupId === 'grp_weekend')!;
  assert.equal(weekendCombo.selectionCount, 2);

  // 5. Update theme & currency settings
  state = appReducer(state, {
    type: 'UPDATE_SETTINGS',
    payload: { theme: 'dark', currency: 'USD' },
  });
  assert.equal(state.settings.theme, 'dark');
  assert.equal(state.settings.currency, 'USD');
});
