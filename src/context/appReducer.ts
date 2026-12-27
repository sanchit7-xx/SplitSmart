import {
  INITIAL_APP_SETTINGS,
  INITIAL_TRANSACTIONS,
  MOCK_FRIENDS,
  MOCK_MERCHANTS,
  MOCK_MERCHANT_FRIEND_HISTORY,
  MOCK_SPLITWISE_GROUPS,
  MOCK_USER_PROFILE,
} from '../data/mockData';
import {
  AppSettings,
  BankConnectionInfo,
  BankProviderOption,
  Friend,
  Merchant,
  MerchantFriendCombination,
  MerchantFriendHistory,
  SplitRecord,
  SplitwiseConnectionInfo,
  SplitwiseGroup,
  Transaction,
  TransactionFilters,
  UserProfile,
} from '../types';
import {
  computeFrequencyRecencyScore,
  normalizeMerchantName,
} from '../utils/splitCalculations';

export type AuthMode = 'unauthenticated' | 'backend' | 'mock';

export interface AppState {
  authMode: AuthMode;
  user: UserProfile;
  splitwiseConnection: SplitwiseConnectionInfo;
  bankCountryCode: string;
  bankProviders: BankProviderOption[];
  bankConnections: BankConnectionInfo[];
  transactions: Transaction[];
  friends: Friend[];
  merchants: Merchant[];
  merchantHistory: MerchantFriendHistory[];
  groups: SplitwiseGroup[];
  settings: AppSettings;
  filters: TransactionFilters;
  isLoading: boolean;
  error: string | null;
}

export const DEFAULT_FILTERS: TransactionFilters = {
  searchQuery: '',
  dateRange: 'all',
  category: 'All',
  splitStatus: 'all',
};

export const initialAppState: AppState = {
  authMode: 'mock',
  user: MOCK_USER_PROFILE,
  splitwiseConnection: {
    status: 'not_connected',
    splitwiseUserId: '',
    splitwiseEmail: '',
    displayLabel: 'Splitwise Account',
    lastSyncedAt: null,
    lastError: '',
    isSimulated: true,
  },
  bankCountryCode: 'IN',
  bankProviders: [],
  bankConnections: [],
  transactions: INITIAL_TRANSACTIONS,
  friends: MOCK_FRIENDS,
  merchants: MOCK_MERCHANTS,
  merchantHistory: MOCK_MERCHANT_FRIEND_HISTORY,
  groups: MOCK_SPLITWISE_GROUPS,
  settings: INITIAL_APP_SETTINGS,
  filters: DEFAULT_FILTERS,
  isLoading: false,
  error: null,
};

export type AppAction =
  | { type: 'ADD_TRANSACTION'; payload: Transaction }
  | {
      type: 'CONFIRM_SPLIT';
      payload: {
        transactionId: string;
        splitRecord: SplitRecord;
        selectedFriendIds: string[];
      };
    }
  | { type: 'MARK_PERSONAL'; payload: { transactionId: string } }
  | { type: 'ADD_FRIEND'; payload: Friend }
  | { type: 'UPDATE_SETTINGS'; payload: Partial<AppSettings> }
  | { type: 'SET_FILTERS'; payload: Partial<TransactionFilters> }
  | { type: 'RESET_FILTERS' }
  | { type: 'SET_LOADING'; payload: boolean }
  | { type: 'SET_ERROR'; payload: string | null }
  | { type: 'SET_AUTH_MODE'; payload: AuthMode }
  | {
      type: 'HYDRATE_BACKEND_DATA';
      payload: {
        user: UserProfile;
        settings: AppSettings;
        splitwiseConnection: SplitwiseConnectionInfo;
        bankCountryCode: string;
        bankProviders: BankProviderOption[];
        bankConnections: BankConnectionInfo[];
        transactions: Transaction[];
        friends: Friend[];
        groups: SplitwiseGroup[];
        merchants: Merchant[];
        merchantHistory: MerchantFriendHistory[];
      };
    }
  | {
      type: 'SET_BANK_PROVIDERS';
      payload: { countryCode: string; providers: BankProviderOption[] };
    }
  | { type: 'UPSERT_BANK_CONNECTION'; payload: BankConnectionInfo }
  | { type: 'SET_SPLITWISE_CONNECTION'; payload: SplitwiseConnectionInfo }
  | { type: 'UPDATE_TRANSACTION'; payload: Transaction }
  | { type: 'RESET_TO_MOCK' };

export function appReducer(state: AppState, action: AppAction): AppState {
  switch (action.type) {
    case 'ADD_TRANSACTION': {
      const tx = action.payload;
      const merchantExists = state.merchants.some(
        (m) => m.name.toLowerCase() === tx.merchantName.toLowerCase()
      );
      const updatedMerchants = merchantExists
        ? state.merchants
        : [
            {
              id: tx.merchantId,
              name: tx.merchantName,
              defaultCategory: tx.category,
            },
            ...state.merchants,
          ];
      return {
        ...state,
        transactions: [tx, ...state.transactions],
        merchants: updatedMerchants,
      };
    }

    case 'CONFIRM_SPLIT': {
      const { transactionId, splitRecord, selectedFriendIds } = action.payload;
      const targetTx = state.transactions.find((t) => t.id === transactionId);
      if (!targetTx) return state;

      const updatedTransactions = state.transactions.map((tx) =>
        tx.id === transactionId
          ? {
              ...tx,
              splitStatus: 'split' as const,
              splitDetails: splitRecord,
            }
          : tx
      );

      const shareByFriendId = new Map<string, number>();
      for (const participant of splitRecord.participants) {
        if (!participant.isSelf) {
          shareByFriendId.set(participant.participantId, participant.shareAmount);
        }
      }

      const updatedFriends = state.friends.map((friend) => {
        const addedShare = shareByFriendId.get(friend.id);
        if (!addedShare) return friend;
        return {
          ...friend,
          netBalance: Number((friend.netBalance + addedShare).toFixed(2)),
          lastActivityAt: splitRecord.createdAt,
        };
      });

      const existingHistoryIndex = state.merchantHistory.findIndex(
        (h) =>
          h.merchantId === targetTx.merchantId ||
          normalizeMerchantName(h.merchantName) ===
            normalizeMerchantName(targetTx.merchantName)
      );

      const sortedIds = [...selectedFriendIds].sort();
      const comboSignature = `${splitRecord.groupId ?? 'none'}|${sortedIds.join('|')}`;
      const selectedFriendObjs = state.friends.filter((f) => sortedIds.includes(f.id));
      const newComboBase: MerchantFriendCombination = {
        id: `combo_${Date.now()}`,
        groupId: splitRecord.groupId,
        groupName: splitRecord.groupName,
        splitMode: splitRecord.mode,
        selectionCount: 1,
        lastSelectedAt: splitRecord.createdAt,
        score: computeFrequencyRecencyScore(1, splitRecord.createdAt),
        friendIds: sortedIds,
        friends: selectedFriendObjs.map((f) => ({
          id: f.id,
          name: f.name,
          avatarColor: f.avatarColor,
        })),
      };

      let updatedHistory: MerchantFriendHistory[];
      if (existingHistoryIndex >= 0) {
        updatedHistory = state.merchantHistory.map((item, idx) => {
          if (idx !== existingHistoryIndex) return item;

          const existingCombos = item.combinations ?? [];
          let matched = false;
          const nextCombos = existingCombos.map((c) => {
            const cSig = `${c.groupId ?? 'none'}|${[...c.friendIds].sort().join('|')}`;
            if (cSig !== comboSignature) return c;
            matched = true;
            const nextCount = c.selectionCount + 1;
            return {
              ...c,
              splitMode: splitRecord.mode,
              selectionCount: nextCount,
              lastSelectedAt: splitRecord.createdAt,
              score: computeFrequencyRecencyScore(nextCount, splitRecord.createdAt),
            };
          });
          if (!matched && sortedIds.length > 0) {
            nextCombos.push(newComboBase);
          }
          nextCombos.sort((a, b) => b.score - a.score);

          return {
            ...item,
            previouslySelectedFriendIds:
              nextCombos[0]?.friendIds ?? selectedFriendIds,
            lastSplitMode: splitRecord.mode,
            lastGroupId: splitRecord.groupId,
            splitCount: item.splitCount + 1,
            lastSplitAt: splitRecord.createdAt,
            combinations: nextCombos,
          };
        });
      } else {
        updatedHistory = [
          {
            merchantId: targetTx.merchantId,
            merchantName: targetTx.merchantName,
            previouslySelectedFriendIds: selectedFriendIds,
            lastSplitMode: splitRecord.mode,
            lastGroupId: splitRecord.groupId,
            splitCount: 1,
            lastSplitAt: splitRecord.createdAt,
            combinations: sortedIds.length > 0 ? [newComboBase] : [],
          },
          ...state.merchantHistory,
        ];
      }

      return {
        ...state,
        transactions: updatedTransactions,
        friends: updatedFriends,
        merchantHistory: updatedHistory,
      };
    }

    case 'MARK_PERSONAL':
      return {
        ...state,
        transactions: state.transactions.map((tx) =>
          tx.id === action.payload.transactionId
            ? { ...tx, splitStatus: 'personal', splitDetails: undefined }
            : tx
        ),
      };

    case 'ADD_FRIEND':
      return {
        ...state,
        friends: [action.payload, ...state.friends],
      };

    case 'UPDATE_SETTINGS':
      return {
        ...state,
        settings: {
          ...state.settings,
          ...action.payload,
          notifications: {
            ...state.settings.notifications,
            ...(action.payload.notifications ?? {}),
          },
          manualTransaction: {
            ...state.settings.manualTransaction,
            ...(action.payload.manualTransaction ?? {}),
          },
        },
      };

    case 'SET_FILTERS':
      return {
        ...state,
        filters: {
          ...state.filters,
          ...action.payload,
        },
      };

    case 'RESET_FILTERS':
      return {
        ...state,
        filters: DEFAULT_FILTERS,
      };

    case 'SET_LOADING':
      return {
        ...state,
        isLoading: action.payload,
      };

    case 'SET_ERROR':
      return {
        ...state,
        error: action.payload,
      };

    case 'SET_AUTH_MODE':
      return {
        ...state,
        authMode: action.payload,
      };

    case 'HYDRATE_BACKEND_DATA':
      return {
        ...state,
        authMode: 'backend',
        user: action.payload.user,
        settings: action.payload.settings,
        splitwiseConnection: action.payload.splitwiseConnection,
        bankCountryCode: action.payload.bankCountryCode,
        bankProviders: action.payload.bankProviders,
        bankConnections: action.payload.bankConnections,
        transactions: action.payload.transactions,
        friends: action.payload.friends,
        groups: action.payload.groups,
        merchants: action.payload.merchants,
        merchantHistory: action.payload.merchantHistory,
        isLoading: false,
        error: null,
      };

    case 'SET_BANK_PROVIDERS':
      return {
        ...state,
        bankCountryCode: action.payload.countryCode,
        bankProviders: action.payload.providers,
      };

    case 'UPSERT_BANK_CONNECTION': {
      const exists = state.bankConnections.some((c) => c.id === action.payload.id);
      return {
        ...state,
        bankConnections: exists
          ? state.bankConnections.map((c) =>
              c.id === action.payload.id ? action.payload : c
            )
          : [action.payload, ...state.bankConnections],
      };
    }

    case 'SET_SPLITWISE_CONNECTION':
      return {
        ...state,
        splitwiseConnection: action.payload,
      };

    case 'UPDATE_TRANSACTION':
      return {
        ...state,
        transactions: state.transactions.map((tx) =>
          tx.id === action.payload.id ? action.payload : tx
        ),
      };

    case 'RESET_TO_MOCK':
      return {
        ...initialAppState,
        authMode: 'mock',
      };

    default:
      return state;
  }
}
