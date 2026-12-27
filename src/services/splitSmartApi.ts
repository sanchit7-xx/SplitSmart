import {
  AccountSplitwiseStatus,
  AppSettings,
  BackendPaymentStatus,
  BankConnectionInfo,
  BankConnectionStatus,
  BankProviderCode,
  BankProviderOption,
  BankSyncLogInfo,
  Category,
  CurrencyCode,
  ExpenseCreationStatus,
  Friend,
  Merchant,
  MerchantFriendCombination,
  MerchantFriendHistory,
  PaymentMethod,
  PaymentStatus,
  SplitMode,
  SplitRecord,
  SplitStatus,
  SplitwiseConnectionInfo,
  SplitwiseGroup,
  SuggestedFriendItem,
  Transaction,
  UserProfile,
} from '../types';
import { apiRequest, setAuthTokens } from './apiClient';

export interface BackendAnalyticsSummaryDTO {
  scope: string;
  date_from: string | null;
  date_to: string | null;
  currency_filter: string | null;
  transaction_count: number;
  totals: {
    total_monthly_spending: number;
    total_paid_by_user: number;
    net_user_spending: number;
    personal_spending: number;
    user_share_of_splits: number;
    total_shared_with_friends: number;
  };
  pending_balances: {
    owed_to_you: number;
    you_owe: number;
    net_pending_balance: number;
  };
  excluded_summary: {
    refunded_total: number;
    reversed_total: number;
    failed_total: number;
    refunded_count: number;
    reversed_count: number;
    failed_count: number;
  };
  monthly_comparison: {
    current_month_label: string;
    current_month_total: number;
    previous_month_label: string;
    previous_month_total: number;
    delta_amount: number;
    delta_percentage: number;
    direction: 'up' | 'down' | 'flat';
  };
  monthly_spending: {
    month_key: string;
    label: string;
    total: number;
    net_user_total: number;
    shared_total: number;
  }[];
  category_breakdown: {
    category: Category;
    total: number;
    personal_total: number;
    shared_total: number;
    percentage: number;
    color: string;
    transaction_count: number;
  }[];
  merchant_spending: {
    merchant_name: string;
    category: Category;
    currency: CurrencyCode;
    total: number;
    personal_total: number;
    shared_total: number;
    transaction_count: number;
  }[];
  top_merchants: {
    merchant_name: string;
    category: Category;
    currency: CurrencyCode;
    total: number;
    personal_total: number;
    shared_total: number;
    transaction_count: number;
  }[];
  daily_trend: { label: string; date: string; total: number }[];
  weekly_buckets: { label: string; date_from: string; date_to: string; total: number }[];
  spending_by_currency: {
    currency: CurrencyCode;
    total_paid: number;
    personal_total: number;
    shared_total: number;
    transaction_count: number;
  }[];
}

interface BackendProfileDTO {
  id: string;
  email: string;
  full_name: string;
  phone: string;
  upi_id: string;
  avatar_color: string;
  country: string;
  default_currency: CurrencyCode;
  theme_preference: 'light' | 'dark' | 'system';
  notify_split_reminders: boolean;
  notify_expense_alerts: boolean;
  notify_weekly_digest: boolean;
  default_payment_method: PaymentMethod;
  auto_suggest_friends: boolean;
  default_split_mode: SplitMode;
}

interface BackendAuthResponse {
  access: string;
  refresh: string;
  user: BackendProfileDTO;
}

interface PaginatedResponse<T> {
  count: number;
  next: string | null;
  previous: string | null;
  results: T[];
}

interface BackendSplitwiseConnectionDTO {
  status: AccountSplitwiseStatus;
  splitwise_user_id: string;
  splitwise_email: string;
  display_label: string;
  last_synced_at: string | null;
  last_error: string;
  is_simulated: boolean;
}

interface BackendConfirmationDTO {
  id: string;
  transaction: string;
  group: string | null;
  group_name: string | null;
  split_mode: SplitMode;
  include_self: boolean;
  total_amount: string;
  expense_status: ExpenseCreationStatus;
  external_splitwise_expense_id: string;
  error_message: string;
  is_simulated: boolean;
  note: string;
  created_at: string;
  participants: {
    participant_id: string;
    is_self: boolean;
    participant_name: string;
    share_amount: string;
  }[];
}

interface BackendTransactionDTO {
  id: string;
  merchant: string | null;
  merchant_name: string;
  amount: string;
  currency: CurrencyCode;
  occurred_at: string;
  category: Category;
  payment_method: PaymentMethod;
  status: BackendPaymentStatus;
  split_status: 'waiting' | 'split' | 'personal';
  notes: string;
  detection_source: string;
  split_details: BackendConfirmationDTO | null;
}

interface BackendFriendDTO {
  id: string;
  name: string;
  email: string;
  phone: string;
  avatar_color: string;
  splitwise_friend_id: string;
  splitwise_status: 'connected' | 'pending' | 'not_linked';
  net_balance: string;
  last_activity_at: string;
}

interface BackendGroupDTO {
  id: string;
  name: string;
  splitwise_group_id: string;
  group_type: 'home' | 'trip' | 'office' | 'friends';
  members_detail: { friend_id: string }[];
}

interface BackendMerchantDTO {
  id: string;
  name: string;
  default_category: Category;
  location: string;
}

interface BackendSuggestedFriendDTO {
  id: string;
  name: string;
  email: string;
  phone: string;
  avatar_color: string;
  splitwise_friend_id?: string;
  splitwise_status: 'connected' | 'pending' | 'not_linked';
  net_balance: number;
  selection_count: number;
  last_selected_at: string | null;
  score: number;
  is_preselected: boolean;
}

interface BackendCombinationDTO {
  id: string;
  group_id: string | null;
  group_name: string | null;
  split_mode: SplitMode;
  selection_count: number;
  last_selected_at: string;
  score: number;
  friend_ids: string[];
  friends: { id: string; name: string; avatar_color: string }[];
}

interface BackendBankProviderDTO {
  provider_code: BankProviderCode;
  display_name: string;
  auth_flow: 'plaid_link' | 'oauth2' | 'manual' | 'coming_soon';
  supported_countries: string[];
  supports_webhooks: boolean;
  supports_revocation: boolean;
  supports_pending_reconciliation: boolean;
  environment: string;
  coverage_note: string;
  priority: number;
  supported_for_country: boolean;
  configured: boolean;
  recommended: boolean;
  coverage_reason: string;
}

interface BackendBankSyncLogDTO {
  id: string;
  transactions_imported: number;
  transactions_updated: number;
  pending_reconciled: number;
  refunds_processed: number;
  duplicates_skipped: number;
  synced_at: string;
  note: string;
}

interface BackendBankConnectionDTO {
  id: string;
  provider: BankProviderCode;
  environment: string;
  country_code: string;
  institution_id: string;
  bank_name: string;
  account_mask: string;
  account_type: 'savings' | 'credit_card' | 'upi';
  status: BankConnectionStatus;
  last_error: string;
  is_simulated: boolean;
  last_synced_at: string | null;
  sync_logs: BackendBankSyncLogDTO[];
}
interface BackendHistoryDTO {
  merchant_id: string;
  merchant_name: string;
  previously_selected_friend_ids: string[];
  last_split_mode: SplitMode;
  last_group_id: string | null;
  split_count: number;
  last_split_at: string;
  ranked_friends?: BackendSuggestedFriendDTO[];
  combinations?: BackendCombinationDTO[];
}

const STATUS_TO_UI: Record<BackendPaymentStatus, PaymentStatus> = {
  posted: 'Paid',
  pending: 'Pending',
  failed: 'Failed',
  refunded: 'Refunded',
  reversed: 'Reversed',
};

export function mapBankProvider(dto: BackendBankProviderDTO): BankProviderOption {
  return {
    providerCode: dto.provider_code,
    displayName: dto.display_name,
    authFlow: dto.auth_flow,
    supportedCountries: dto.supported_countries,
    supportsWebhooks: dto.supports_webhooks,
    supportsRevocation: dto.supports_revocation,
    supportsPendingReconciliation: dto.supports_pending_reconciliation,
    environment: dto.environment,
    coverageNote: dto.coverage_note,
    priority: dto.priority,
    supportedForCountry: dto.supported_for_country,
    configured: dto.configured,
    recommended: dto.recommended,
    coverageReason: dto.coverage_reason,
  };
}

export function mapBankSyncLog(dto: BackendBankSyncLogDTO): BankSyncLogInfo {
  return {
    id: dto.id,
    transactionsImported: dto.transactions_imported,
    transactionsUpdated: dto.transactions_updated,
    pendingReconciled: dto.pending_reconciled,
    refundsProcessed: dto.refunds_processed,
    duplicatesSkipped: dto.duplicates_skipped,
    syncedAt: dto.synced_at,
    note: dto.note,
  };
}

export function mapBankConnection(dto: BackendBankConnectionDTO): BankConnectionInfo {
  return {
    id: dto.id,
    provider: dto.provider,
    environment: dto.environment,
    countryCode: dto.country_code,
    institutionId: dto.institution_id,
    bankName: dto.bank_name,
    accountMask: dto.account_mask,
    accountType: dto.account_type,
    status: dto.status,
    lastError: dto.last_error || '',
    isSimulated: Boolean(dto.is_simulated),
    lastSyncedAt: dto.last_synced_at,
    syncLogs: (dto.sync_logs ?? []).map(mapBankSyncLog),
  };
}

export function mapSplitwiseConnection(
  dto: BackendSplitwiseConnectionDTO
): SplitwiseConnectionInfo {
  return {
    status: dto.status,
    splitwiseUserId: dto.splitwise_user_id || '',
    splitwiseEmail: dto.splitwise_email || '',
    displayLabel: dto.display_label || 'Splitwise Account',
    lastSyncedAt: dto.last_synced_at,
    lastError: dto.last_error || '',
    isSimulated: Boolean(dto.is_simulated),
  };
}

export function mapBackendProfile(dto: BackendProfileDTO): {
  user: UserProfile;
  settings: AppSettings;
} {
  return {
    user: {
      id: dto.id,
      name: dto.full_name,
      email: dto.email,
      phone: dto.phone,
      upiId: dto.upi_id,
      avatarColor: dto.avatar_color,
    },
    settings: {
      currency: dto.default_currency,
      country: dto.country,
      theme: dto.theme_preference,
      notifications: {
        splitReminders: dto.notify_split_reminders,
        expenseAlerts: dto.notify_expense_alerts,
        weeklyDigest: dto.notify_weekly_digest,
      },
      manualTransaction: {
        defaultPaymentMethod: dto.default_payment_method,
        autoSuggestFriends: dto.auto_suggest_friends,
        defaultSplitMode: dto.default_split_mode,
      },
    },
  };
}

export function mapBackendConfirmation(dto: BackendConfirmationDTO): SplitRecord {
  return {
    id: dto.id,
    transactionId: dto.transaction,
    groupId: dto.group,
    groupName: dto.group_name,
    mode: dto.split_mode,
    includeSelf: dto.include_self,
    totalAmount: Number.parseFloat(dto.total_amount),
    createdAt: dto.created_at,
    isSimulated: Boolean(dto.is_simulated),
    expenseStatus: dto.expense_status,
    externalSplitwiseExpenseId: dto.external_splitwise_expense_id || undefined,
    errorMessage: dto.error_message || undefined,
    note: dto.note || undefined,
    participants: dto.participants.map((p) => ({
      participantId: p.participant_id,
      name: p.participant_name,
      isSelf: p.is_self,
      shareAmount: Number.parseFloat(p.share_amount),
    })),
  };
}

export function mapBackendTransaction(dto: BackendTransactionDTO): Transaction {
  return {
    id: dto.id,
    merchantId: dto.merchant ?? '',
    merchantName: dto.merchant_name,
    amount: Number.parseFloat(dto.amount),
    currency: dto.currency,
    dateTime: dto.occurred_at,
    category: dto.category,
    paymentMethod: dto.payment_method,
    paymentStatus: STATUS_TO_UI[dto.status] ?? 'Paid',
    splitStatus: dto.split_status,
    notes: dto.notes || undefined,
    isManual: dto.detection_source === 'manual',
    splitDetails: dto.split_details ? mapBackendConfirmation(dto.split_details) : undefined,
  };
}

export function mapBackendFriend(dto: BackendFriendDTO): Friend {
  return {
    id: dto.id,
    name: dto.name,
    email: dto.email,
    phone: dto.phone,
    avatarColor: dto.avatar_color,
    splitwiseFriendId: dto.splitwise_friend_id || undefined,
    splitwiseStatus: dto.splitwise_status,
    netBalance: Number.parseFloat(dto.net_balance),
    lastActivityAt: dto.last_activity_at,
  };
}

export const splitSmartApi = {
  async login(email: string, password: string) {
    const data = await apiRequest<BackendAuthResponse>('/auth/login/', {
      method: 'POST',
      body: { email, password },
      auth: false,
    });
    setAuthTokens(data.access, data.refresh);
    return mapBackendProfile(data.user);
  },

  async register(payload: {
    email: string;
    password: string;
    full_name: string;
    phone?: string;
    country?: string;
    default_currency?: CurrencyCode;
  }) {
    const data = await apiRequest<BackendAuthResponse>('/auth/register/', {
      method: 'POST',
      body: payload,
      auth: false,
    });
    setAuthTokens(data.access, data.refresh);
    return mapBackendProfile(data.user);
  },

  async logout(refresh: string | null) {
    if (refresh) {
      try {
        await apiRequest('/auth/logout/', {
          method: 'POST',
          body: { refresh },
        });
      } catch {
        // Ignore logout token errors when clearing local session
      }
    }
    setAuthTokens(null, null);
  },

  async seedDemoData() {
    return apiRequest<{ seeded: boolean; created_transactions: number }>('/accounts/seed-demo/', {
      method: 'POST',
    });
  },

  async fetchAllWorkspaceData(): Promise<{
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
  }> {
    const [
      profileDto,
      swConnDto,
      bankProvidersResp,
      bankConnsResp,
      txResp,
      friendsResp,
      groupsResp,
      merchantsResp,
      historyResp,
    ] = await Promise.all([
      apiRequest<BackendProfileDTO>('/accounts/profile/'),
      apiRequest<BackendSplitwiseConnectionDTO>('/splitwise/connection/'),
      apiRequest<{ country_code: string; providers: BackendBankProviderDTO[] }>(
        '/bank/providers/'
      ),
      apiRequest<PaginatedResponse<BackendBankConnectionDTO>>('/bank/connections/?page_size=50'),
      apiRequest<PaginatedResponse<BackendTransactionDTO>>('/transactions/?page_size=100'),
      apiRequest<PaginatedResponse<BackendFriendDTO>>('/splitwise/friends/?page_size=100'),
      apiRequest<PaginatedResponse<BackendGroupDTO>>('/splitwise/groups/?page_size=100'),
      apiRequest<PaginatedResponse<BackendMerchantDTO>>('/merchants/?page_size=100'),
      apiRequest<PaginatedResponse<BackendHistoryDTO>>('/suggestions/merchants/?page_size=100'),
    ]);

    const { user, settings } = mapBackendProfile(profileDto);
    return {
      user,
      settings,
      splitwiseConnection: mapSplitwiseConnection(swConnDto),
      bankCountryCode: bankProvidersResp.country_code,
      bankProviders: bankProvidersResp.providers.map(mapBankProvider),
      bankConnections: bankConnsResp.results.map(mapBankConnection),
      transactions: txResp.results.map(mapBackendTransaction),
      friends: friendsResp.results.map(mapBackendFriend),
      groups: groupsResp.results.map((g) => ({
        id: g.id,
        name: g.name,
        splitwiseGroupId: g.splitwise_group_id || undefined,
        type: g.group_type,
        memberIds: g.members_detail.map((m) => m.friend_id),
      })),
      merchants: merchantsResp.results.map((m) => ({
        id: m.id,
        name: m.name,
        defaultCategory: m.default_category,
        location: m.location || undefined,
      })),
      merchantHistory: historyResp.results.map((h) => ({
        merchantId: h.merchant_id,
        merchantName: h.merchant_name,
        previouslySelectedFriendIds: h.previously_selected_friend_ids,
        lastSplitMode: h.last_split_mode,
        lastGroupId: h.last_group_id,
        splitCount: h.split_count,
        lastSplitAt: h.last_split_at,
        rankedFriends: (h.ranked_friends ?? []).map(
          (rf): SuggestedFriendItem => ({
            id: rf.id,
            name: rf.name,
            email: rf.email,
            phone: rf.phone,
            avatarColor: rf.avatar_color,
            splitwiseFriendId: rf.splitwise_friend_id || undefined,
            splitwiseStatus: rf.splitwise_status,
            netBalance: rf.net_balance,
            lastActivityAt: rf.last_selected_at ?? h.last_split_at,
            selectionCount: rf.selection_count,
            lastSelectedAt: rf.last_selected_at,
            score: rf.score,
            isPreselected: rf.is_preselected,
          })
        ),
        combinations: (h.combinations ?? []).map(
          (c): MerchantFriendCombination => ({
            id: c.id,
            groupId: c.group_id,
            groupName: c.group_name,
            splitMode: c.split_mode,
            selectionCount: c.selection_count,
            lastSelectedAt: c.last_selected_at,
            score: c.score,
            friendIds: c.friend_ids,
            friends: c.friends.map((f) => ({
              id: f.id,
              name: f.name,
              avatarColor: f.avatar_color,
            })),
          })
        ),
      })),
    };
  },

  async getSplitwiseAuthorizeUrl() {
    return apiRequest<{ authorize_url: string; state: string; redirect_uri: string }>(
      '/splitwise/oauth/authorize/'
    );
  },

  async connectSplitwisePersonalToken(apiKey: string) {
    return apiRequest<{
      connection: BackendSplitwiseConnectionDTO;
      sync: { friends_synced: number; groups_synced: number };
    }>('/splitwise/connection/personal-token/', {
      method: 'POST',
      body: { api_key: apiKey },
    });
  },

  async disconnectSplitwise() {
    const dto = await apiRequest<BackendSplitwiseConnectionDTO>('/splitwise/oauth/disconnect/', {
      method: 'POST',
    });
    return mapSplitwiseConnection(dto);
  },

  async syncSplitwise() {
    const data = await apiRequest<{
      connection: BackendSplitwiseConnectionDTO;
      friends_synced: number;
      groups_synced: number;
      expenses_synced?: number;
    }>('/splitwise/sync/', {
      method: 'POST',
    });
    return {
      connection: mapSplitwiseConnection(data.connection),
      friendsSynced: data.friends_synced,
      groupsSynced: data.groups_synced,
      expensesSynced: data.expenses_synced ?? 0,
    };
  },

  async createManualTransaction(payload: {
    merchantName: string;
    amount: number;
    currency: CurrencyCode;
    dateTime: string;
    category: Category;
    paymentMethod: PaymentMethod;
    notes?: string;
  }): Promise<Transaction> {
    const dto = await apiRequest<BackendTransactionDTO>('/transactions/', {
      method: 'POST',
      body: {
        merchant_name: payload.merchantName,
        amount: payload.amount.toFixed(2),
        currency: payload.currency,
        occurred_at: payload.dateTime,
        category: payload.category,
        payment_method: payload.paymentMethod,
        detection_source: 'manual',
        notes: payload.notes ?? '',
      },
    });
    return mapBackendTransaction(dto);
  },

  async updateTransactionStatus(
    transactionId: string,
    status: BackendPaymentStatus,
    reason?: string
  ): Promise<Transaction> {
    const dto = await apiRequest<BackendTransactionDTO>(
      `/transactions/${transactionId}/status/`,
      {
        method: 'POST',
        body: { status, reason: reason ?? '' },
      }
    );
    return mapBackendTransaction(dto);
  },

  async markTransactionPersonal(transactionId: string): Promise<Transaction> {
    const dto = await apiRequest<BackendTransactionDTO>(
      `/transactions/${transactionId}/mark-personal/`,
      { method: 'POST' }
    );
    return mapBackendTransaction(dto);
  },

  async createFriend(payload: { name: string; email?: string; phone?: string }): Promise<Friend> {
    const dto = await apiRequest<BackendFriendDTO>('/splitwise/friends/', {
      method: 'POST',
      body: {
        name: payload.name,
        email: payload.email || '',
        phone: payload.phone || '',
      },
    });
    return mapBackendFriend(dto);
  },

  async confirmSplit(payload: {
    transactionId: string;
    groupId: string | null;
    mode: SplitMode;
    includeSelf: boolean;
    explicitConfirmation: boolean;
    idempotencyKey?: string;
    participants: { participantId: string; isSelf: boolean; shareAmount: number }[];
    note?: string;
  }): Promise<SplitRecord> {
    const dto = await apiRequest<BackendConfirmationDTO>('/splitwise/confirmations/', {
      method: 'POST',
      body: {
        transaction_id: payload.transactionId,
        group_id: payload.groupId,
        split_mode: payload.mode,
        include_self: payload.includeSelf,
        explicit_confirmation: payload.explicitConfirmation,
        idempotency_key: payload.idempotencyKey ?? null,
        note: payload.note ?? '',
        participants: payload.participants.map((p) => ({
          is_self: p.isSelf,
          friend_id: p.isSelf ? null : p.participantId,
          share_amount: p.shareAmount.toFixed(2),
        })),
      },
    });
    return mapBackendConfirmation(dto);
  },

  async fetchBankProviders(country?: string) {
    const qs = country ? `?country=${encodeURIComponent(country)}` : '';
    const data = await apiRequest<{ country_code: string; providers: BackendBankProviderDTO[] }>(
      `/bank/providers/${qs}`
    );
    return {
      countryCode: data.country_code,
      providers: data.providers.map(mapBankProvider),
    };
  },

  async checkBankCoverage(
    provider: BankProviderCode,
    countryCode: string,
    institutionId?: string
  ) {
    return apiRequest<{
      provider: string;
      country_code: string;
      supported: boolean;
      configured: boolean;
      transactions_supported: boolean;
      reason: string;
      institution_name?: string;
    }>('/bank/providers/coverage/', {
      method: 'POST',
      body: {
        provider,
        country_code: countryCode,
        institution_id: institutionId ?? '',
      },
    });
  },

  async createPlaidLinkToken(countryCode: string) {
    return apiRequest<{
      provider: 'plaid';
      environment: string;
      link_token: string;
      expiration: string;
      country_code: string;
    }>('/bank/plaid/link-token/', {
      method: 'POST',
      body: { country_code: countryCode },
    });
  },

  async exchangePlaidPublicToken(payload: {
    publicToken: string;
    countryCode: string;
    institutionId?: string;
    institutionName?: string;
  }) {
    const data = await apiRequest<{
      connection: BackendBankConnectionDTO;
      initial_sync: BackendBankSyncLogDTO | null;
    }>('/bank/plaid/exchange/', {
      method: 'POST',
      body: {
        public_token: payload.publicToken,
        country_code: payload.countryCode,
        institution_id: payload.institutionId ?? '',
        institution_name: payload.institutionName ?? '',
      },
    });
    return {
      connection: mapBankConnection(data.connection),
      initialSync: data.initial_sync ? mapBankSyncLog(data.initial_sync) : null,
    };
  },

  async getTrueLayerAuthorizeUrl(country: string) {
    return apiRequest<{
      provider: 'truelayer';
      environment: string;
      authorize_url: string;
      state: string;
      country_code: string;
    }>(`/bank/truelayer/authorize/?country=${encodeURIComponent(country)}`);
  },

  async syncBankConnection(connectionId: string) {
    const data = await apiRequest<{
      connection: BackendBankConnectionDTO;
      sync_log: BackendBankSyncLogDTO;
    }>(`/bank/connections/${connectionId}/sync/`, {
      method: 'POST',
    });
    return {
      connection: mapBankConnection(data.connection),
      syncLog: mapBankSyncLog(data.sync_log),
    };
  },

  async disconnectBankConnection(connectionId: string) {
    const data = await apiRequest<{
      disconnected: boolean;
      provider_revoked: boolean;
      warning: string | null;
      connection: BackendBankConnectionDTO;
    }>(`/bank/connections/${connectionId}/disconnect/`, {
      method: 'POST',
    });
    return {
      ...data,
      connection: mapBankConnection(data.connection),
    };
  },

  async fetchDetectionEvents(params?: { needsAttention?: boolean }) {
    const qs = params?.needsAttention ? '?needs_attention=true&page_size=50' : '?page_size=50';
    return apiRequest<
      PaginatedResponse<{
        id: string;
        source_app: string;
        source_package: string;
        parser_version: string;
        notification_title: string;
        raw_payload: string;
        parsed_merchant_text: string;
        parsed_amount: string | null;
        currency: string;
        external_reference: string;
        confidence: string;
        needs_attention: boolean;
        linked_transaction: string | null;
        detection_status: string;
        error_message: string;
        created_at: string;
      }>
    >(`/detection/events/${qs}`);
  },

  async ingestAndroidNotification(payload: {
    packageName: string;
    title: string;
    text: string;
    postedAt?: string;
  }) {
    return apiRequest<{
      created: boolean;
      duplicate: boolean;
      needs_attention: boolean;
      action_notification: {
        title: string;
        body: string;
        deep_link: string;
        action_type: string;
      } | null;
      event: {
        id: string;
        source_app: string;
        detection_status: string;
        parsed_merchant_text: string;
        parsed_amount: string | null;
        confidence: string;
        needs_attention: boolean;
        error_message: string;
      };
      transaction: BackendTransactionDTO | null;
    }>('/detection/android-notification/', {
      method: 'POST',
      body: {
        package_name: payload.packageName,
        title: payload.title,
        text: payload.text,
        posted_at: payload.postedAt,
      },
    });
  },

  async testParseAndroidNotification(payload: {
    packageName: string;
    title: string;
    text: string;
  }) {
    return apiRequest<{
      ok: boolean;
      outcome: string;
      source_app: string;
      confidence: string;
      needs_attention: boolean;
      merchant_text: string;
      amount: string | null;
      currency: string;
      external_reference: string;
      error: string;
    }>('/detection/test-parse/', {
      method: 'POST',
      body: {
        package_name: payload.packageName,
        title: payload.title,
        text: payload.text,
      },
    });
  },

  async dismissDetectionEvent(eventId: string) {
    return apiRequest(`/detection/events/${eventId}/dismiss/`, {
      method: 'POST',
    });
  },

  async fetchAnalyticsSummary(params: {
    scope?: 'today' | 'week' | 'month' | '3months' | 'year' | 'all';
    dateFrom?: string;
    dateTo?: string;
    currency?: CurrencyCode;
    referenceDate?: string;
  } = {}) {
    const query = new URLSearchParams();
    if (params.scope) query.set('scope', params.scope);
    if (params.dateFrom) query.set('date_from', params.dateFrom);
    if (params.dateTo) query.set('date_to', params.dateTo);
    if (params.currency) query.set('currency', params.currency);
    if (params.referenceDate) query.set('reference_date', params.referenceDate);
    const qs = query.toString();
    return apiRequest<BackendAnalyticsSummaryDTO>(`/analytics/summary/${qs ? `?${qs}` : ''}`);
  },

  async fetchDashboardSummary(referenceDate?: string) {
    const qs = referenceDate ? `?reference_date=${encodeURIComponent(referenceDate)}` : '';
    return apiRequest<{
      total_expenses_this_month: number;
      total_paid_by_user_this_month: number;
      personal_spending_this_month: number;
      amount_shared_with_friends_this_month: number;
      net_pending_balance: number;
      owed_to_you: number;
      you_owe: number;
      waiting_to_split_count: number;
      waiting_to_split_amount: number;
    }>(`/analytics/dashboard/${qs}`);
  },

  async ingestTransaction(payload: {
    merchant_name: string;
    amount: string;
    currency?: CurrencyCode;
    occurred_at?: string;
    payment_method?: PaymentMethod;
    category?: Category;
    detection_source?: 'manual' | 'upi_notification' | 'sms_detection' | 'bank_sync' | 'import';
    status?: BackendPaymentStatus;
    notes?: string;
    external_reference?: string | null;
    allow_cross_source_dedup?: boolean;
  }) {
    return apiRequest<{
      created: boolean;
      duplicate: boolean;
      duplicate_reason: string;
      status_transitioned: boolean;
      old_status: string;
      new_status: string;
      requires_explicit_confirmation: boolean;
      expense_created: boolean;
      transaction: BackendTransactionDTO;
      review: Record<string, unknown>;
    }>('/transactions/ingest/', {
      method: 'POST',
      body: payload,
    });
  },

  async fetchTransactionReview(transactionId: string) {
    return apiRequest<{
      transaction: BackendTransactionDTO;
      review: {
        transaction_id: string;
        merchant: {
          id: string;
          name: string;
          normalized_name: string;
          default_category: Category;
        };
        status: BackendPaymentStatus;
        split_status: SplitStatus;
        currency: CurrencyCode;
        amount: string;
        is_splittable: boolean;
        requires_explicit_confirmation: boolean;
        expense_created: boolean;
        expense_status: string;
        splitwise_expense_id: string | null;
        suggestions: Record<string, unknown>;
      };
    }>(`/transactions/${transactionId}/review/`);
  },

  async updateProfileSettings(partial: Partial<AppSettings>) {
    const body: Record<string, unknown> = {};
    if (partial.country !== undefined) body.country = partial.country;
    if (partial.currency !== undefined) body.default_currency = partial.currency;
    if (partial.theme !== undefined) body.theme_preference = partial.theme;
    if (partial.notifications) {
      body.notify_split_reminders = partial.notifications.splitReminders;
      body.notify_expense_alerts = partial.notifications.expenseAlerts;
      body.notify_weekly_digest = partial.notifications.weeklyDigest;
    }
    if (partial.manualTransaction) {
      body.default_payment_method = partial.manualTransaction.defaultPaymentMethod;
      body.auto_suggest_friends = partial.manualTransaction.autoSuggestFriends;
      body.default_split_mode = partial.manualTransaction.defaultSplitMode;
    }
    const dto = await apiRequest<BackendProfileDTO>('/accounts/profile/', {
      method: 'PATCH',
      body,
    });
    return mapBackendProfile(dto);
  },
};
