import React, { createContext, useCallback, useContext, useEffect, useMemo, useReducer } from 'react';
import { Platform, useColorScheme } from 'react-native';
import { getAuthTokens } from '../services/apiClient';
import { splitSmartApi } from '../services/splitSmartApi';
import { DarkColors, LightColors, ThemeColors } from '../theme';
import {
  AppSettings,
  BackendPaymentStatus,
  BankConnectionInfo,
  BankProviderCode,
  BankSyncLogInfo,
  Category,
  CurrencyCode,
  Friend,
  PaymentMethod,
  SplitMode,
  SplitParticipant,
  SplitRecord,
  SplitwiseConnectionInfo,
  Transaction,
  TransactionFilters,
} from '../types';
import { AppState, appReducer, initialAppState } from './appReducer';

const AVATAR_PALETTE = ['#0EA5E9', '#8B5CF6', '#F97316', '#EC4899', '#10B981', '#6366F1', '#14B8A6'];

export interface AddManualTransactionInput {
  merchantName: string;
  amount: number;
  currency: CurrencyCode;
  dateTime: string;
  category: Category;
  paymentMethod: PaymentMethod;
  notes?: string;
}

export interface ConfirmSplitInput {
  transactionId: string;
  groupId: string | null;
  groupName: string | null;
  mode: SplitMode;
  includeSelf: boolean;
  explicitConfirmation: boolean;
  idempotencyKey?: string;
  participants: SplitParticipant[];
  totalAmount: number;
  note?: string;
}

export interface AddFriendInput {
  name: string;
  email?: string;
  phone?: string;
}

interface AppContextValue {
  state: AppState;
  loginWithBackend: (email: string, password: string) => Promise<void>;
  registerWithBackend: (payload: {
    email: string;
    password: string;
    full_name: string;
    phone?: string;
    country?: string;
    default_currency?: CurrencyCode;
  }) => Promise<void>;
  continueOfflineMock: () => void;
  logout: () => Promise<void>;
  seedBackendDemoData: () => Promise<void>;
  getSplitwiseAuthorizeUrl: () => Promise<string>;
  connectSplitwiseWithToken: (
    apiKey: string
  ) => Promise<{ friendsSynced: number; groupsSynced: number }>;
  disconnectSplitwise: () => Promise<SplitwiseConnectionInfo>;
  syncSplitwiseData: () => Promise<{
    friendsSynced: number;
    groupsSynced: number;
    expensesSynced: number;
  }>;
  refreshBankProviders: (country?: string) => Promise<void>;
  checkBankProviderCoverage: (
    provider: BankProviderCode,
    countryCode: string,
    institutionId?: string
  ) => Promise<{
    supported: boolean;
    configured: boolean;
    transactions_supported: boolean;
    reason: string;
    institution_name?: string;
  }>;
  createPlaidLinkToken: (countryCode: string) => Promise<{
    link_token: string;
    expiration: string;
    environment: string;
  }>;
  exchangePlaidPublicToken: (payload: {
    publicToken: string;
    countryCode: string;
    institutionId?: string;
    institutionName?: string;
  }) => Promise<{ connection: BankConnectionInfo; initialSync: BankSyncLogInfo | null }>;
  getTrueLayerAuthorizeUrl: (country: string) => Promise<string>;
  syncBankConnection: (
    connectionId: string
  ) => Promise<{ connection: BankConnectionInfo; syncLog: BankSyncLogInfo }>;
  disconnectBankConnection: (
    connectionId: string
  ) => Promise<{ disconnected: boolean; provider_revoked: boolean; warning: string | null }>;
  addManualTransaction: (input: AddManualTransactionInput) => Promise<Transaction>;
  confirmSplitTransaction: (input: ConfirmSplitInput) => Promise<SplitRecord>;
  markTransactionPersonal: (transactionId: string) => Promise<void>;
  updateTransactionStatus: (
    transactionId: string,
    status: BackendPaymentStatus,
    reason?: string
  ) => Promise<void>;
  addFriend: (input: AddFriendInput) => Promise<Friend>;
  updateSettings: (partial: Partial<AppSettings>) => Promise<void>;
  setFilters: (partial: Partial<TransactionFilters>) => void;
  resetFilters: () => void;
  simulateRefresh: () => Promise<void>;
  simulateError: (message: string | null) => void;
}

const AppStateContext = createContext<AppContextValue | undefined>(undefined);

export const AppStateProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [state, dispatch] = useReducer(appReducer, {
    ...initialAppState,
    authMode: 'unauthenticated',
  });

  const hydrateBackend = useCallback(async (options?: { syncSplitwise?: boolean }) => {
    dispatch({ type: 'SET_LOADING', payload: true });
    try {
      let workspace = await splitSmartApi.fetchAllWorkspaceData();
      if (
        options?.syncSplitwise &&
        workspace.splitwiseConnection.status === 'connected'
      ) {
        try {
          await splitSmartApi.syncSplitwise();
          workspace = await splitSmartApi.fetchAllWorkspaceData();
        } catch {
          // Keep existing cached PostgreSQL data if Splitwise is temporarily unreachable
        }
      }
      dispatch({ type: 'HYDRATE_BACKEND_DATA', payload: workspace });
    } catch (err) {
      dispatch({ type: 'SET_LOADING', payload: false });
      dispatch({
        type: 'SET_ERROR',
        payload: err instanceof Error ? err.message : 'Failed to load backend workspace.',
      });
      throw err;
    }
  }, []);

  // Automatically restore JWT session on web (e.g. after returning from Splitwise OAuth redirect)
  useEffect(() => {
    const { accessToken, refreshToken } = getAuthTokens();
    if (!accessToken && !refreshToken) return;

    let active = true;
    const isOAuthReturn =
      Platform.OS === 'web' &&
      typeof window !== 'undefined' &&
      (window.location.search.includes('splitwise_connected=') ||
        window.location.search.includes('splitwise_error='));

    const restore = async () => {
      try {
        await hydrateBackend({ syncSplitwise: true });
        if (isOAuthReturn && typeof window !== 'undefined') {
          window.history.replaceState({}, document.title, window.location.pathname);
        }
      } catch {
        if (!active) return;
        dispatch({ type: 'SET_AUTH_MODE', payload: 'unauthenticated' });
      }
    };

    void restore();
    return () => {
      active = false;
    };
  }, [hydrateBackend]);

  const loginWithBackend = useCallback(
    async (email: string, password: string) => {
      await splitSmartApi.login(email, password);
      await hydrateBackend({ syncSplitwise: true });
    },
    [hydrateBackend]
  );

  const registerWithBackend = useCallback(
    async (payload: {
      email: string;
      password: string;
      full_name: string;
      phone?: string;
      country?: string;
      default_currency?: CurrencyCode;
    }) => {
      await splitSmartApi.register(payload);
      await hydrateBackend();
    },
    [hydrateBackend]
  );

  const continueOfflineMock = useCallback(() => {
    dispatch({ type: 'RESET_TO_MOCK' });
  }, []);

  const logout = useCallback(async () => {
    const { refreshToken } = getAuthTokens();
    if (state.authMode === 'backend') {
      try {
        await splitSmartApi.disconnectSplitwise();
      } catch {
        // Backend logout also clears Splitwise OAuth state
      }
      await splitSmartApi.logout(refreshToken);
    }
    dispatch({ type: 'RESET_TO_MOCK' });
    dispatch({ type: 'SET_AUTH_MODE', payload: 'unauthenticated' });
  }, [state.authMode]);

  const seedBackendDemoData = useCallback(async () => {
    if (state.authMode !== 'backend') return;
    await splitSmartApi.seedDemoData();
    await hydrateBackend();
  }, [state.authMode, hydrateBackend]);

  const getSplitwiseAuthorizeUrl = useCallback(async () => {
    const res = await splitSmartApi.getSplitwiseAuthorizeUrl();
    return res.authorize_url;
  }, []);

  const connectSplitwiseWithToken = useCallback(
    async (apiKey: string) => {
      const res = await splitSmartApi.connectSplitwisePersonalToken(apiKey);
      await hydrateBackend();
      return {
        friendsSynced: res.sync.friends_synced,
        groupsSynced: res.sync.groups_synced,
      };
    },
    [hydrateBackend]
  );

  const disconnectSplitwise = useCallback(async () => {
    const conn = await splitSmartApi.disconnectSplitwise();
    await hydrateBackend();
    return conn;
  }, [hydrateBackend]);

  const syncSplitwiseData = useCallback(async () => {
    const res = await splitSmartApi.syncSplitwise();
    await hydrateBackend();
    return {
      friendsSynced: res.friendsSynced,
      groupsSynced: res.groupsSynced,
      expensesSynced: res.expensesSynced,
    };
  }, [hydrateBackend]);

  const refreshBankProviders = useCallback(
    async (country?: string) => {
      if (state.authMode !== 'backend') return;
      const res = await splitSmartApi.fetchBankProviders(country);
      dispatch({ type: 'SET_BANK_PROVIDERS', payload: res });
    },
    [state.authMode]
  );

  const checkBankProviderCoverage = useCallback(
    async (provider: BankProviderCode, countryCode: string, institutionId?: string) => {
      return splitSmartApi.checkBankCoverage(provider, countryCode, institutionId);
    },
    []
  );

  const createPlaidLinkToken = useCallback(async (countryCode: string) => {
    return splitSmartApi.createPlaidLinkToken(countryCode);
  }, []);

  const exchangePlaidPublicToken = useCallback(
    async (payload: {
      publicToken: string;
      countryCode: string;
      institutionId?: string;
      institutionName?: string;
    }) => {
      const res = await splitSmartApi.exchangePlaidPublicToken(payload);
      await hydrateBackend();
      return res;
    },
    [hydrateBackend]
  );

  const getTrueLayerAuthorizeUrl = useCallback(async (country: string) => {
    const res = await splitSmartApi.getTrueLayerAuthorizeUrl(country);
    return res.authorize_url;
  }, []);

  const syncBankConnection = useCallback(
    async (connectionId: string) => {
      try {
        const res = await splitSmartApi.syncBankConnection(connectionId);
        await hydrateBackend();
        return res;
      } catch (err) {
        try {
          await hydrateBackend();
        } catch {
          // Preserve sync error
        }
        throw err;
      }
    },
    [hydrateBackend]
  );

  const disconnectBankConnection = useCallback(
    async (connectionId: string) => {
      const res = await splitSmartApi.disconnectBankConnection(connectionId);
      dispatch({ type: 'UPSERT_BANK_CONNECTION', payload: res.connection });
      return {
        disconnected: res.disconnected,
        provider_revoked: res.provider_revoked,
        warning: res.warning,
      };
    },
    []
  );

  const addManualTransaction = useCallback(
    async (input: AddManualTransactionInput): Promise<Transaction> => {
      if (state.authMode === 'backend') {
        const created = await splitSmartApi.createManualTransaction(input);
        await hydrateBackend();
        return created;
      }

      const slug = input.merchantName
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '_');
      const existingMerchant = state.merchants.find(
        (m) => m.name.toLowerCase() === input.merchantName.trim().toLowerCase()
      );
      const id = `tx_manual_${Date.now()}`;
      const newTx: Transaction = {
        id,
        merchantId: existingMerchant?.id ?? `m_${slug || 'custom'}`,
        merchantName: input.merchantName.trim(),
        amount: Number(input.amount.toFixed(2)),
        currency: input.currency,
        dateTime: input.dateTime,
        category: input.category,
        paymentMethod: input.paymentMethod,
        paymentStatus: 'Paid',
        splitStatus: 'waiting',
        notes: input.notes?.trim() || undefined,
        isManual: true,
      };
      dispatch({ type: 'ADD_TRANSACTION', payload: newTx });
      return newTx;
    },
    [state.authMode, state.merchants, hydrateBackend]
  );

  const confirmSplitTransaction = useCallback(
    async (input: ConfirmSplitInput): Promise<SplitRecord> => {
      if (state.authMode === 'backend') {
        try {
          const created = await splitSmartApi.confirmSplit({
            transactionId: input.transactionId,
            groupId: input.groupId,
            mode: input.mode,
            includeSelf: input.includeSelf,
            explicitConfirmation: input.explicitConfirmation,
            idempotencyKey: input.idempotencyKey,
            participants: input.participants,
            note: input.note,
          });
          await hydrateBackend();
          return created;
        } catch (err) {
          // Refresh connection status if Splitwise returned 401 expired
          try {
            await hydrateBackend();
          } catch {
            // Preserve original Splitwise error
          }
          throw err;
        }
      }

      const nowIso = new Date().toISOString();
      const splitRecord: SplitRecord = {
        id: `split_${Date.now()}`,
        transactionId: input.transactionId,
        groupId: input.groupId,
        groupName: input.groupName,
        mode: input.mode,
        includeSelf: input.includeSelf,
        participants: input.participants,
        totalAmount: input.totalAmount,
        createdAt: nowIso,
        isSimulated: true,
        note: input.note,
      };

      const selectedFriendIds = input.participants
        .filter((p) => !p.isSelf)
        .map((p) => p.participantId);

      dispatch({
        type: 'CONFIRM_SPLIT',
        payload: {
          transactionId: input.transactionId,
          splitRecord,
          selectedFriendIds,
        },
      });

      return splitRecord;
    },
    [state.authMode, hydrateBackend]
  );

  const markTransactionPersonal = useCallback(
    async (transactionId: string) => {
      if (state.authMode === 'backend') {
        const updated = await splitSmartApi.markTransactionPersonal(transactionId);
        dispatch({ type: 'UPDATE_TRANSACTION', payload: updated });
        return;
      }
      dispatch({ type: 'MARK_PERSONAL', payload: { transactionId } });
    },
    [state.authMode]
  );

  const updateTransactionStatus = useCallback(
    async (transactionId: string, nextStatus: BackendPaymentStatus, reason?: string) => {
      if (state.authMode === 'backend') {
        const updated = await splitSmartApi.updateTransactionStatus(
          transactionId,
          nextStatus,
          reason
        );
        dispatch({ type: 'UPDATE_TRANSACTION', payload: updated });
      }
    },
    [state.authMode]
  );

  const addFriend = useCallback(
    async (input: AddFriendInput): Promise<Friend> => {
      if (state.authMode === 'backend') {
        const created = await splitSmartApi.createFriend(input);
        dispatch({ type: 'ADD_FRIEND', payload: created });
        return created;
      }

      const newFriend: Friend = {
        id: `friend_${Date.now()}`,
        name: input.name.trim(),
        email: input.email?.trim() || 'not-provided@splitsmart.in',
        phone: input.phone?.trim() || '+91 90000 00000',
        avatarColor: AVATAR_PALETTE[state.friends.length % AVATAR_PALETTE.length],
        splitwiseStatus: 'not_linked',
        netBalance: 0,
        lastActivityAt: new Date().toISOString(),
      };
      dispatch({ type: 'ADD_FRIEND', payload: newFriend });
      return newFriend;
    },
    [state.authMode, state.friends.length]
  );

  const updateSettings = useCallback(
    async (partial: Partial<AppSettings>) => {
      dispatch({ type: 'UPDATE_SETTINGS', payload: partial });
      if (state.authMode === 'backend') {
        await splitSmartApi.updateProfileSettings(partial);
        if (partial.country !== undefined) {
          await refreshBankProviders(partial.country);
        }
      }
    },
    [state.authMode, refreshBankProviders]
  );

  const setFilters = useCallback((partial: Partial<TransactionFilters>) => {
    dispatch({ type: 'SET_FILTERS', payload: partial });
  }, []);

  const resetFilters = useCallback(() => {
    dispatch({ type: 'RESET_FILTERS' });
  }, []);

  const simulateRefresh = useCallback(async () => {
    if (state.authMode === 'backend') {
      await hydrateBackend({ syncSplitwise: true });
      return;
    }
    dispatch({ type: 'SET_ERROR', payload: null });
    dispatch({ type: 'SET_LOADING', payload: true });
    setTimeout(() => {
      dispatch({ type: 'SET_LOADING', payload: false });
    }, 450);
  }, [state.authMode, hydrateBackend]);

  const simulateError = useCallback((message: string | null) => {
    dispatch({ type: 'SET_ERROR', payload: message });
  }, []);

  const value = useMemo<AppContextValue>(
    () => ({
      state,
      loginWithBackend,
      registerWithBackend,
      continueOfflineMock,
      logout,
      seedBackendDemoData,
      getSplitwiseAuthorizeUrl,
      connectSplitwiseWithToken,
      disconnectSplitwise,
      syncSplitwiseData,
      refreshBankProviders,
      checkBankProviderCoverage,
      createPlaidLinkToken,
      exchangePlaidPublicToken,
      getTrueLayerAuthorizeUrl,
      syncBankConnection,
      disconnectBankConnection,
      addManualTransaction,
      confirmSplitTransaction,
      markTransactionPersonal,
      updateTransactionStatus,
      addFriend,
      updateSettings,
      setFilters,
      resetFilters,
      simulateRefresh,
      simulateError,
    }),
    [
      state,
      loginWithBackend,
      registerWithBackend,
      continueOfflineMock,
      logout,
      seedBackendDemoData,
      getSplitwiseAuthorizeUrl,
      connectSplitwiseWithToken,
      disconnectSplitwise,
      syncSplitwiseData,
      refreshBankProviders,
      checkBankProviderCoverage,
      createPlaidLinkToken,
      exchangePlaidPublicToken,
      getTrueLayerAuthorizeUrl,
      syncBankConnection,
      disconnectBankConnection,
      addManualTransaction,
      confirmSplitTransaction,
      markTransactionPersonal,
      updateTransactionStatus,
      addFriend,
      updateSettings,
      setFilters,
      resetFilters,
      simulateRefresh,
      simulateError,
    ]
  );

  return <AppStateContext.Provider value={value}>{children}</AppStateContext.Provider>;
};

export function useAppState(): AppContextValue {
  const ctx = useContext(AppStateContext);
  if (!ctx) {
    throw new Error('useAppState must be used within AppStateProvider');
  }
  return ctx;
}

export function useTheme(): { colors: ThemeColors; isDark: boolean } {
  const { state } = useAppState();
  const systemScheme = useColorScheme();
  const resolved =
    state.settings.theme === 'system'
      ? systemScheme === 'dark'
        ? 'dark'
        : 'light'
      : state.settings.theme;

  return {
    colors: resolved === 'dark' ? DarkColors : LightColors,
    isDark: resolved === 'dark',
  };
}
