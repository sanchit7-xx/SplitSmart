from .base import (
    BankProviderError,
    BaseBankProvider,
    ProviderCapabilities,
    ProviderSyncResult,
)


class ManualEntryProvider(BaseBankProvider):
    """Always-available manual transaction provider across all countries."""

    def get_capabilities(self) -> ProviderCapabilities:
        return ProviderCapabilities(
            provider_code='manual',
            display_name='Manual Entry',
            auth_flow='manual',
            supported_countries=['*'],
            supports_webhooks=False,
            supports_revocation=False,
            supports_pending_reconciliation=False,
            environment='local',
            coverage_note='Always available globally for cash, UPI, card, or offline receipts.',
        )

    def is_configured(self) -> bool:
        return True

    def check_coverage(
        self,
        country_code: str,
        institution_id: str | None = None,
    ) -> dict:
        return {
            'provider': 'manual',
            'country_code': country_code.upper(),
            'supported': True,
            'configured': True,
            'transactions_supported': True,
            'environment': 'local',
            'reason': 'Manual transaction entry is supported in every country.',
        }

    def create_connect_session(
        self,
        *,
        user,
        country_code: str,
        redirect_uri: str | None = None,
        state_token: str | None = None,
    ) -> dict:
        return {
            'provider': 'manual',
            'auth_flow': 'manual',
            'environment': 'local',
            'country_code': country_code.upper(),
            'message': 'Use POST /api/transactions/ to record manual transactions.',
        }

    def exchange_token(self, payload: dict) -> dict:
        raise BankProviderError('Manual entry does not require OAuth token exchange.', status_code=400)

    def sync_transactions(
        self,
        *,
        access_token: str,
        cursor: str = '',
        external_account_id: str = '',
        since_iso: str | None = None,
    ) -> ProviderSyncResult:
        return ProviderSyncResult(note='Manual entry provider has no remote feed to sync.')

    def parse_webhook(self, headers: dict, raw_body: bytes, payload: dict) -> dict:
        raise BankProviderError('Manual entry provider does not support webhooks.', status_code=400)

    def revoke_access(self, access_token: str) -> bool:
        return False
