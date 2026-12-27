export type Category =
  | 'Food'
  | 'Grocery'
  | 'Travel'
  | 'Shopping'
  | 'Entertainment'
  | 'Rent'
  | 'Utilities'
  | 'Others';

export type PaymentMethod =
  | 'UPI'
  | 'Credit Card'
  | 'Debit Card'
  | 'Cash'
  | 'NetBanking';

export type PaymentStatus = 'Paid' | 'Pending' | 'Failed' | 'Refunded' | 'Reversed';

export type BackendPaymentStatus = 'pending' | 'posted' | 'failed' | 'refunded' | 'reversed';

export type SplitStatus = 'waiting' | 'split' | 'personal';

export type CurrencyCode = 'INR' | 'USD' | 'EUR' | 'GBP';

export type SplitwiseConnectionStatus = 'connected' | 'pending' | 'not_linked';

export type AccountSplitwiseStatus = 'not_connected' | 'connected' | 'expired' | 'error';

export type ExpenseCreationStatus =
  | 'draft'
  | 'pending_confirmation'
  | 'confirmed'
  | 'synced'
  | 'simulated_synced'
  | 'failed'
  | 'cancelled';

export interface SplitwiseConnectionInfo {
  status: AccountSplitwiseStatus;
  splitwiseUserId: string;
  splitwiseEmail: string;
  displayLabel: string;
  lastSyncedAt: string | null;
  lastError: string;
  isSimulated: boolean;
}

export type BankProviderCode = 'plaid' | 'truelayer' | 'manual' | 'regional_future';

export type BankConnectionStatus =
  | 'active'
  | 'syncing'
  | 'pending_reauth'
  | 'error'
  | 'disconnected'
  | 'placeholder_ready'
  | 'mock_linked';

export interface BankProviderOption {
  providerCode: BankProviderCode;
  displayName: string;
  authFlow: 'plaid_link' | 'oauth2' | 'manual' | 'coming_soon';
  supportedCountries: string[];
  supportsWebhooks: boolean;
  supportsRevocation: boolean;
  supportsPendingReconciliation: boolean;
  environment: string;
  coverageNote: string;
  priority: number;
  supportedForCountry: boolean;
  configured: boolean;
  recommended: boolean;
  coverageReason: string;
}

export interface BankSyncLogInfo {
  id: string;
  transactionsImported: number;
  transactionsUpdated: number;
  pendingReconciled: number;
  refundsProcessed: number;
  duplicatesSkipped: number;
  syncedAt: string;
  note: string;
}

export interface BankConnectionInfo {
  id: string;
  provider: BankProviderCode;
  environment: string;
  countryCode: string;
  institutionId: string;
  bankName: string;
  accountMask: string;
  accountType: 'savings' | 'credit_card' | 'upi';
  status: BankConnectionStatus;
  lastError: string;
  isSimulated: boolean;
  lastSyncedAt: string | null;
  syncLogs: BankSyncLogInfo[];
}

export type SplitMode = 'equal' | 'custom';

export type ThemePreference = 'light' | 'dark' | 'system';

export type DateFilterOption = 'all' | 'today' | 'week' | 'month';

export interface SplitParticipant {
  participantId: string; // 'self' or friend.id
  name: string;
  isSelf: boolean;
  shareAmount: number;
}

export interface SplitRecord {
  id: string;
  transactionId: string;
  groupId: string | null;
  groupName: string | null;
  mode: SplitMode;
  includeSelf: boolean;
  participants: SplitParticipant[];
  totalAmount: number;
  createdAt: string;
  isSimulated: boolean;
  expenseStatus?: ExpenseCreationStatus;
  externalSplitwiseExpenseId?: string;
  errorMessage?: string;
  note?: string;
}

export interface Transaction {
  id: string;
  merchantId: string;
  merchantName: string;
  amount: number;
  currency: CurrencyCode;
  dateTime: string; // ISO string
  category: Category;
  paymentMethod: PaymentMethod;
  paymentStatus: PaymentStatus;
  splitStatus: SplitStatus;
  notes?: string;
  isManual?: boolean;
  splitDetails?: SplitRecord;
}

export interface Friend {
  id: string;
  name: string;
  email: string;
  phone: string;
  avatarColor: string;
  splitwiseFriendId?: string;
  splitwiseStatus: SplitwiseConnectionStatus;
  netBalance: number; // positive => friend owes user, negative => user owes friend
  lastActivityAt: string;
}

export interface Merchant {
  id: string;
  name: string;
  defaultCategory: Category;
  location?: string;
}

export interface SuggestedFriendItem extends Friend {
  selectionCount: number;
  lastSelectedAt: string | null;
  score: number;
  isPreselected: boolean;
}

export interface MerchantFriendCombination {
  id: string;
  groupId: string | null;
  groupName: string | null;
  splitMode: SplitMode;
  selectionCount: number;
  lastSelectedAt: string;
  score: number;
  friendIds: string[];
  friends: { id: string; name: string; avatarColor: string }[];
}

export interface MerchantFriendHistory {
  merchantId: string;
  merchantName: string;
  previouslySelectedFriendIds: string[];
  lastSplitMode: SplitMode;
  lastGroupId: string | null;
  splitCount: number;
  lastSplitAt: string;
  rankedFriends?: SuggestedFriendItem[];
  combinations?: MerchantFriendCombination[];
}

export interface SplitwiseGroup {
  id: string;
  name: string;
  splitwiseGroupId?: string;
  memberIds: string[];
  type: 'home' | 'trip' | 'office' | 'friends';
}

export interface UserProfile {
  id: string;
  name: string;
  email: string;
  phone: string;
  upiId: string;
  avatarColor: string;
}

export interface AppSettings {
  currency: CurrencyCode;
  country: string;
  theme: ThemePreference;
  notifications: {
    splitReminders: boolean;
    expenseAlerts: boolean;
    weeklyDigest: boolean;
  };
  manualTransaction: {
    defaultPaymentMethod: PaymentMethod;
    autoSuggestFriends: boolean;
    defaultSplitMode: SplitMode;
  };
}

export interface TransactionFilters {
  searchQuery: string;
  dateRange: DateFilterOption;
  category: Category | 'All';
  splitStatus: SplitStatus | 'all';
}

export interface CategoryBreakdownItem {
  category: Category;
  total: number;
  percentage: number;
  color: string;
  transactionCount: number;
}

export interface MonthlySpendingPoint {
  monthKey: string;
  label: string;
  total: number;
}

export interface WeeklyTrendPoint {
  label: string;
  total: number;
}

export interface MerchantSpendingItem {
  merchantName: string;
  category: Category;
  total: number;
  transactionCount: number;
}
