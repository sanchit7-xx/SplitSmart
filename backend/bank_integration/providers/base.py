from abc import ABC, abstractmethod
from dataclasses import dataclass, field
from datetime import datetime
from decimal import Decimal


class BankProviderError(Exception):
    def __init__(
        self,
        message: str,
        *,
        status_code: int = 502,
        is_reauth_required: bool = False,
        raw_error: object = None,
    ):
        super().__init__(message)
        self.message = message
        self.status_code = status_code
        self.is_reauth_required = is_reauth_required
        self.raw_error = raw_error


@dataclass
class ProviderCapabilities:
    provider_code: str
    display_name: str
    auth_flow: str  # 'plaid_link' | 'oauth2' | 'manual' | 'coming_soon'
    supported_countries: list[str]
    supports_webhooks: bool
    supports_revocation: bool
    supports_pending_reconciliation: bool
    environment: str
    coverage_note: str


@dataclass
class NormalizedBankTransaction:
    external_id: str
    merchant_name: str
    raw_descriptor: str
    amount: Decimal
    currency: str
    occurred_at: datetime
    payment_method: str
    category: str
    status: str  # 'pending' | 'posted' | 'failed' | 'refunded' | 'reversed'
    pending_external_id: str | None = None
    notes: str = ''


@dataclass
class ProviderSyncResult:
    transactions: list[NormalizedBankTransaction] = field(default_factory=list)
    removed_external_ids: list[str] = field(default_factory=list)
    next_cursor: str = ''
    has_more: bool = False
    note: str = ''


class BaseBankProvider(ABC):
    """Common provider-independent interface for bank transaction detection."""

    @abstractmethod
    def get_capabilities(self) -> ProviderCapabilities:
        raise NotImplementedError

    @abstractmethod
    def is_configured(self) -> bool:
        raise NotImplementedError

    @abstractmethod
    def check_coverage(
        self,
        country_code: str,
        institution_id: str | None = None,
    ) -> dict:
        raise NotImplementedError

    @abstractmethod
    def create_connect_session(
        self,
        *,
        user,
        country_code: str,
        redirect_uri: str | None = None,
        state_token: str | None = None,
    ) -> dict:
        raise NotImplementedError

    @abstractmethod
    def exchange_token(self, payload: dict) -> dict:
        raise NotImplementedError

    @abstractmethod
    def sync_transactions(
        self,
        *,
        access_token: str,
        cursor: str = '',
        external_account_id: str = '',
        since_iso: str | None = None,
    ) -> ProviderSyncResult:
        raise NotImplementedError

    @abstractmethod
    def parse_webhook(self, headers: dict, raw_body: bytes, payload: dict) -> dict:
        raise NotImplementedError

    @abstractmethod
    def revoke_access(self, access_token: str) -> bool:
        raise NotImplementedError
