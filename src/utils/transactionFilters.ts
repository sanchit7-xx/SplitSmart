import { ALL_CATEGORIES, CategoryColors } from '../theme';
import {
  CategoryBreakdownItem,
  Friend,
  MerchantSpendingItem,
  MonthlySpendingPoint,
  Transaction,
  TransactionFilters,
  WeeklyTrendPoint,
} from '../types';

export function filterTransactions(
  transactions: Transaction[],
  filters: TransactionFilters,
  referenceDate: Date = new Date('2026-12-15T14:55:00+05:30')
): Transaction[] {
  const query = filters.searchQuery.trim().toLowerCase();

  return transactions
    .filter((tx) => {
      if (query) {
        const matchesMerchant = tx.merchantName.toLowerCase().includes(query);
        const matchesCategory = tx.category.toLowerCase().includes(query);
        const matchesNotes = (tx.notes ?? '').toLowerCase().includes(query);
        if (!matchesMerchant && !matchesCategory && !matchesNotes) {
          return false;
        }
      }

      if (filters.category !== 'All' && tx.category !== filters.category) {
        return false;
      }

      if (filters.splitStatus !== 'all' && tx.splitStatus !== filters.splitStatus) {
        return false;
      }

      if (filters.dateRange !== 'all') {
        const txDate = new Date(tx.dateTime);
        const startOfRef = new Date(
          referenceDate.getFullYear(),
          referenceDate.getMonth(),
          referenceDate.getDate()
        );
        const startOfTx = new Date(txDate.getFullYear(), txDate.getMonth(), txDate.getDate());
        const diffDays = Math.round(
          (startOfRef.getTime() - startOfTx.getTime()) / (1000 * 60 * 60 * 24)
        );

        if (filters.dateRange === 'today' && diffDays !== 0) {
          return false;
        }
        if (filters.dateRange === 'week' && (diffDays < 0 || diffDays > 6)) {
          return false;
        }
        if (
          filters.dateRange === 'month' &&
          (txDate.getMonth() !== referenceDate.getMonth() ||
            txDate.getFullYear() !== referenceDate.getFullYear())
        ) {
          return false;
        }
      }

      return true;
    })
    .sort((a, b) => new Date(b.dateTime).getTime() - new Date(a.dateTime).getTime());
}

export interface DashboardSummary {
  totalExpensesThisMonth: number;
  totalPaidByUserThisMonth: number;
  amountSharedWithFriendsThisMonth: number;
  netPendingBalance: number;
  owedToYou: number;
  youOwe: number;
  waitingToSplitCount: number;
  waitingToSplitAmount: number;
}

export function computeDashboardSummary(
  transactions: Transaction[],
  friends: Friend[],
  referenceDate: Date = new Date('2026-12-15T14:55:00+05:30')
): DashboardSummary {
  const thisMonthTxs = transactions.filter((tx) => {
    const d = new Date(tx.dateTime);
    return (
      d.getMonth() === referenceDate.getMonth() &&
      d.getFullYear() === referenceDate.getFullYear()
    );
  });

  const totalPaidByUserThisMonth = thisMonthTxs
    .filter((tx) => tx.paymentStatus === 'Paid')
    .reduce((sum, tx) => sum + tx.amount, 0);

  let amountSharedWithFriendsThisMonth = 0;
  for (const tx of thisMonthTxs) {
    if (tx.splitStatus === 'split' && tx.splitDetails) {
      const friendsShare = tx.splitDetails.participants
        .filter((p) => !p.isSelf)
        .reduce((sum, p) => sum + p.shareAmount, 0);
      amountSharedWithFriendsThisMonth += friendsShare;
    }
  }

  // User's net personal + self-share expense this month
  const totalExpensesThisMonth = Number(
    Math.max(0, totalPaidByUserThisMonth - amountSharedWithFriendsThisMonth).toFixed(2)
  );

  const owedToYou = friends
    .filter((f) => f.netBalance > 0)
    .reduce((sum, f) => sum + f.netBalance, 0);
  const youOwe = friends
    .filter((f) => f.netBalance < 0)
    .reduce((sum, f) => sum + Math.abs(f.netBalance), 0);

  const waitingTxs = transactions.filter((tx) => tx.splitStatus === 'waiting');

  return {
    totalExpensesThisMonth,
    totalPaidByUserThisMonth: Number(totalPaidByUserThisMonth.toFixed(2)),
    amountSharedWithFriendsThisMonth: Number(amountSharedWithFriendsThisMonth.toFixed(2)),
    netPendingBalance: Number((owedToYou - youOwe).toFixed(2)),
    owedToYou: Number(owedToYou.toFixed(2)),
    youOwe: Number(youOwe.toFixed(2)),
    waitingToSplitCount: waitingTxs.length,
    waitingToSplitAmount: Number(waitingTxs.reduce((s, t) => s + t.amount, 0).toFixed(2)),
  };
}

export function computeMonthlySpending(
  transactions: Transaction[],
  referenceDate: Date = new Date('2026-12-15T14:55:00+05:30'),
  monthCount: number = 6
): MonthlySpendingPoint[] {
  const points: MonthlySpendingPoint[] = [];

  for (let i = monthCount - 1; i >= 0; i--) {
    const d = new Date(referenceDate.getFullYear(), referenceDate.getMonth() - i, 1);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    const label = d.toLocaleDateString('en-IN', { month: 'short' });

    const total = transactions
      .filter((tx) => {
        const txDate = new Date(tx.dateTime);
        return txDate.getFullYear() === d.getFullYear() && txDate.getMonth() === d.getMonth();
      })
      .reduce((sum, tx) => sum + tx.amount, 0);

    points.push({
      monthKey: key,
      label,
      total: Number(total.toFixed(2)),
    });
  }

  return points;
}

export function computeCategoryBreakdown(
  transactions: Transaction[],
  referenceDate?: Date
): CategoryBreakdownItem[] {
  const filtered = referenceDate
    ? transactions.filter((tx) => {
        const d = new Date(tx.dateTime);
        return (
          d.getMonth() === referenceDate.getMonth() &&
          d.getFullYear() === referenceDate.getFullYear()
        );
      })
    : transactions;

  const grandTotal = filtered.reduce((sum, tx) => sum + tx.amount, 0);

  return ALL_CATEGORIES.map((category) => {
    const matching = filtered.filter((tx) => tx.category === category);
    const total = Number(matching.reduce((sum, tx) => sum + tx.amount, 0).toFixed(2));
    const percentage = grandTotal > 0 ? Number(((total / grandTotal) * 100).toFixed(1)) : 0;

    return {
      category,
      total,
      percentage,
      color: CategoryColors[category],
      transactionCount: matching.length,
    };
  })
    .filter((item) => item.total > 0)
    .sort((a, b) => b.total - a.total);
}

export function computeMerchantSpending(
  transactions: Transaction[],
  limit: number = 6
): MerchantSpendingItem[] {
  const map = new Map<string, MerchantSpendingItem>();

  for (const tx of transactions) {
    const existing = map.get(tx.merchantName);
    if (existing) {
      existing.total = Number((existing.total + tx.amount).toFixed(2));
      existing.transactionCount += 1;
    } else {
      map.set(tx.merchantName, {
        merchantName: tx.merchantName,
        category: tx.category,
        total: tx.amount,
        transactionCount: 1,
      });
    }
  }

  return Array.from(map.values())
    .sort((a, b) => b.total - a.total)
    .slice(0, limit);
}

export function computeWeeklyTrend(
  transactions: Transaction[],
  referenceDate: Date = new Date('2026-12-15T14:55:00+05:30')
): WeeklyTrendPoint[] {
  const points: WeeklyTrendPoint[] = [];

  for (let i = 6; i >= 0; i--) {
    const day = new Date(
      referenceDate.getFullYear(),
      referenceDate.getMonth(),
      referenceDate.getDate() - i
    );
    const label = day.toLocaleDateString('en-IN', { weekday: 'short' });

    const total = transactions
      .filter((tx) => {
        const d = new Date(tx.dateTime);
        return (
          d.getFullYear() === day.getFullYear() &&
          d.getMonth() === day.getMonth() &&
          d.getDate() === day.getDate()
        );
      })
      .reduce((sum, tx) => sum + tx.amount, 0);

    points.push({
      label,
      total: Number(total.toFixed(2)),
    });
  }

  return points;
}
