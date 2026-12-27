from .base import (
    BankProviderError,
    BaseBankProvider,
    ProviderCapabilities,
    ProviderSyncResult,
)


class FutureRegionalProvider(BaseBankProvider):
    """
    Extension point for future regional open-finance rails (e.g., India Account Aggregator,
    Singapore SGFinDex, UAE Open Finance) when regional aggregator partnerships are enabled.
    """

    def get_capabilities(self) -> ProviderCapabilities:
        return ProviderCapabilities(
            provider_code='regional_future',
            display_name='Regional Bank Sync (Coming Soon)',
            auth_flow='coming_soon',
            supported_countries=['IN', 'SG', 'AE'],
            supports_webhooks=True,
            supports_revocation=True,
            supports_pending_reconciliation=True,
            environment='unavailable',
            coverage_note=(
                'Regional Account Aggregator / Open Finance rails for India, Singapore, and UAE '
                'are planned for a future phase. Use Manual Entry or SMS detection today.'
            ),
        )

    def is_configured(self) -> bool:
        return False

    def check_coverage(
        self,
        country_code: str,
        institution_id: str | None = None,
    ) -> dict:
        return {
            'provider': 'regional_future',
            'country_code': country_code.upper(),
            'supported': False,
            'configured': False,
            'transactions_supported': False,
            'environment': 'unavailable',
            'reason': (
                f'Automated regional bank sync is not yet active for "{country_code.upper()}". '
                'Use Manual Entry instead.'
            ),
        }

    def create_connect_session(
        self,
        *,
        user,
        country_code: str,
        redirect_uri: str | None = None,
        state_token: str | None = None,
    ) -> dict:
        raise BankProviderError(
            'Regional Open Finance provider is not yet active. Please use Manual Entry.',
            status_code=501,
        )

    def exchange_token(self, payload: dict) -> dict:
        raise BankProviderError('Regional provider is not yet active.', status_code=501)

    def sync_transactions(
        self,
        *,
        access_token: str,
        cursor: str = '',
        external_account_id: str = '',
        since_iso: str | None = None,
    ) -> ProviderSyncResult:
        raise BankProviderError('Regional provider is not yet active.', status_code=501)

    def parse_webhook(self, headers: dict, raw_body: bytes, payload: dict) -> dict:
        raise BankProviderError('Regional provider is not yet active.', status_code=501)

    def revoke_access(self, access_token: str) -> bool:
        return False
