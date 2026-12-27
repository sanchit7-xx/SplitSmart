import {
  Friend,
  MerchantFriendCombination,
  MerchantFriendHistory,
  SplitMode,
  SplitParticipant,
  SuggestedFriendItem,
} from '../types';

export interface SplitValidationResult {
  isValid: boolean;
  allocatedTotal: number;
  remainingAmount: number;
  errorMessage: string | null;
}

const PAYMENT_PREFIX_RE = /^(?:upi|pos|imps|neft|rtgs|pay|ach|bil|onl)[\s\-*/:]+/i;

/**
 * Mirrors backend merchant normalization so aliases and bank/UPI descriptors match consistently.
 */
export function normalizeMerchantName(rawText: string): string {
  let text = (rawText || '').trim().toLowerCase();
  while (true) {
    const updated = text.replace(PAYMENT_PREFIX_RE, '').trim();
    if (updated === text) break;
    text = updated;
  }
  return text.replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();
}

/**
 * Deterministic rule-based ranking score matching backend suggestions.services:
 * score = (selectionCount * 10) + (15 / (1 + daysAgo / 7))
 */
export function computeFrequencyRecencyScore(
  selectionCount: number,
  lastSelectedAt: string,
  referenceDate: Date = new Date()
): number {
  const parsed = new Date(lastSelectedAt);
  const daysAgo = Number.isNaN(parsed.getTime())
    ? 30
    : Math.max(0, (referenceDate.getTime() - parsed.getTime()) / (1000 * 60 * 60 * 24));
  const freqScore = selectionCount * 10;
  const recencyScore = 15 / (1 + daysAgo / 7);
  return Number((freqScore + recencyScore).toFixed(2));
}

/**
 * Splits a total amount equally across participants, distributing any rounding remainder
 * of 0.01 across the first participants so the sum always matches totalAmount exactly.
 */
export function calculateEqualShares(
  totalAmount: number,
  participants: { participantId: string; name: string; isSelf: boolean }[]
): SplitParticipant[] {
  if (participants.length === 0) return [];

  const totalPaise = Math.round(totalAmount * 100);
  const count = participants.length;
  const basePaise = Math.floor(totalPaise / count);
  const remainder = totalPaise - basePaise * count;

  return participants.map((participant, index) => {
    const sharePaise = basePaise + (index < remainder ? 1 : 0);
    return {
      ...participant,
      shareAmount: Number((sharePaise / 100).toFixed(2)),
    };
  });
}

/**
 * Validates that participants exist (including at least one friend) and that
 * the sum of all individual shares equals the transaction total.
 */
export function validateSplitShares(
  totalAmount: number,
  participants: SplitParticipant[]
): SplitValidationResult {
  const friendCount = participants.filter((p) => !p.isSelf).length;
  const allocatedTotal = Number(
    participants
      .reduce((sum, p) => sum + (Number.isFinite(p.shareAmount) ? p.shareAmount : 0), 0)
      .toFixed(2)
  );
  const remainingAmount = Number((totalAmount - allocatedTotal).toFixed(2));

  if (friendCount === 0) {
    return {
      isValid: false,
      allocatedTotal,
      remainingAmount,
      errorMessage: 'Select at least one friend to split this expense.',
    };
  }

  const hasNegative = participants.some((p) => p.shareAmount < 0 || Number.isNaN(p.shareAmount));
  if (hasNegative) {
    return {
      isValid: false,
      allocatedTotal,
      remainingAmount,
      errorMessage: 'Individual shares cannot be negative.',
    };
  }

  if (Math.abs(remainingAmount) > 0.01) {
    const direction = remainingAmount > 0 ? 'remaining to allocate' : 'over the transaction total';
    return {
      isValid: false,
      allocatedTotal,
      remainingAmount,
      errorMessage: `Shares must equal total (${Math.abs(remainingAmount).toFixed(2)} ${direction}).`,
    };
  }

  return {
    isValid: true,
    allocatedTotal,
    remainingAmount: 0,
    errorMessage: null,
  };
}

/**
 * Finds ranked friend suggestions and ranked (group, friend) combinations for a merchant
 * using frequency and recency.
 */
export function getSuggestedFriendsForMerchant(
  merchantName: string,
  merchantId: string,
  history: MerchantFriendHistory[],
  allFriends: Friend[],
  referenceDate: Date = new Date()
): {
  historyEntry: MerchantFriendHistory | null;
  suggestedFriends: SuggestedFriendItem[];
  suggestedCombinations: MerchantFriendCombination[];
  suggestedGroupId: string | null;
  suggestedSplitMode: SplitMode | null;
} {
  const normalizedTarget = normalizeMerchantName(merchantName);
  const entry =
    history.find(
      (item) =>
        (merchantId && item.merchantId === merchantId) ||
        normalizeMerchantName(item.merchantName) === normalizedTarget
    ) ?? null;

  if (!entry) {
    return {
      historyEntry: null,
      suggestedFriends: [],
      suggestedCombinations: [],
      suggestedGroupId: null,
      suggestedSplitMode: null,
    };
  }

  // Build ranked combinations
  let combos: MerchantFriendCombination[] = [];
  if (entry.combinations && entry.combinations.length > 0) {
    combos = entry.combinations
      .map((c) => ({
        ...c,
        score: computeFrequencyRecencyScore(c.selectionCount, c.lastSelectedAt, referenceDate),
      }))
      .sort((a, b) => {
        if (b.score !== a.score) return b.score - a.score;
        if (b.selectionCount !== a.selectionCount) return b.selectionCount - a.selectionCount;
        return new Date(b.lastSelectedAt).getTime() - new Date(a.lastSelectedAt).getTime();
      });
  } else if (entry.previouslySelectedFriendIds.length > 0) {
    const friendsById = new Map(allFriends.map((f) => [f.id, f]));
    const comboFriends = entry.previouslySelectedFriendIds
      .map((fid) => friendsById.get(fid))
      .filter((f): f is Friend => Boolean(f));
    if (comboFriends.length > 0) {
      combos = [
        {
          id: `combo_${entry.merchantId}`,
          groupId: entry.lastGroupId,
          groupName: null,
          splitMode: entry.lastSplitMode,
          selectionCount: entry.splitCount,
          lastSelectedAt: entry.lastSplitAt,
          score: computeFrequencyRecencyScore(entry.splitCount, entry.lastSplitAt, referenceDate),
          friendIds: comboFriends.map((f) => f.id),
          friends: comboFriends.map((f) => ({
            id: f.id,
            name: f.name,
            avatarColor: f.avatarColor,
          })),
        },
      ];
    }
  }

  const topCombo = combos[0] ?? null;
  const preselectedSet = new Set(
    topCombo ? topCombo.friendIds : entry.previouslySelectedFriendIds
  );

  let suggestedFriends: SuggestedFriendItem[] = [];
  if (entry.rankedFriends && entry.rankedFriends.length > 0) {
    suggestedFriends = entry.rankedFriends.map((rf) => ({
      ...rf,
      isPreselected: preselectedSet.has(rf.id),
    }));
  } else {
    // Compute per-friend frequency & recency across recorded combinations (or fallback to history)
    const friendStats = new Map<string, { count: number; lastAt: string }>();
    if (combos.length > 0) {
      for (const combo of combos) {
        for (const fid of combo.friendIds) {
          const prev = friendStats.get(fid);
          if (!prev) {
            friendStats.set(fid, { count: combo.selectionCount, lastAt: combo.lastSelectedAt });
          } else {
            const newer =
              new Date(combo.lastSelectedAt).getTime() > new Date(prev.lastAt).getTime()
                ? combo.lastSelectedAt
                : prev.lastAt;
            friendStats.set(fid, { count: prev.count + combo.selectionCount, lastAt: newer });
          }
        }
      }
    } else {
      for (const fid of entry.previouslySelectedFriendIds) {
        friendStats.set(fid, { count: entry.splitCount, lastAt: entry.lastSplitAt });
      }
    }

    const friendMap = new Map(allFriends.map((f) => [f.id, f]));
    const items: SuggestedFriendItem[] = [];
    for (const [fid, stat] of friendStats.entries()) {
      const friend = friendMap.get(fid);
      if (!friend) continue;
      items.push({
        ...friend,
        selectionCount: stat.count,
        lastSelectedAt: stat.lastAt,
        score: computeFrequencyRecencyScore(stat.count, stat.lastAt, referenceDate),
        isPreselected: preselectedSet.has(fid),
      });
    }
    suggestedFriends = items.sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      return b.selectionCount - a.selectionCount;
    });
  }

  return {
    historyEntry: entry,
    suggestedFriends,
    suggestedCombinations: combos,
    suggestedGroupId: topCombo ? topCombo.groupId : entry.lastGroupId,
    suggestedSplitMode: topCombo ? topCombo.splitMode : entry.lastSplitMode,
  };
}
