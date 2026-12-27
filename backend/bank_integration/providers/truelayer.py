import hashlib
import hmac
from datetime import datetime
from decimal import Decimal
from urllib.parse import urlencode
import requests
from django.conf import settings
from django.utils import timezone
from .base import (
    BankProviderError,
    BaseBankProvider,
    NormalizedBankTransaction,
    ProviderCapabilities,
    ProviderSyncResult,
)

TRUELAYER_HOSTS = {
    'sandbox': {
        'auth': 'https://auth.truelayer-sandbox.com',
        'api': 'https://api.truelayer-sandbox.com',
    },
    'live': {
        'auth': 'https://auth.truelayer.com',
        'api': 'https://api.truelayer.com',
    },
}

TRUELAYER_SUPPORTED_COUNTRIES = [
    'GB',
    'FR',
    'DE',
    'ES',
    'NL',
    'IE',
    'IT',
    'PT',
    'BE',
    'AT',
    'FI',
    'LT',
    'PL',
]


def _map_truelayer_category(tx: dict) -> str:
    raw_cat = str(tx.get('transaction_category') or '').upper()
    classifications = ' '.join(tx.get('transaction_classification') or []).lower()
    desc = str(tx.get('description') or '').lower()
    combined = f'{classifications} {desc}'

    if 'grocer' in combined or 'supermarket' in combined or 'tesco' in combined:
        return 'Grocery'
    if 'food' in combined or 'restaurant' in combined or 'coffee' in combined or 'cafe' in combined:
        return 'Food'
    if 'travel' in combined or 'transport' in combined or 'uber' in combined or 'rail' in combined:
        return 'Travel'
    if 'shop' in combined or 'retail' in combined:
        return 'Shopping'
    if 'entertainment' in combined or 'cinema' in combined:
        return 'Entertainment'
    if 'rent' in combined:
        return 'Rent'
    if 'utilit' in combined or 'electric' in combined or 'water' in combined:
        return 'Utilities'
    if raw_cat in ('BILL_PAYMENT', 'DIRECT_DEBIT'):
        return 'Utilities'
    return 'Others'


def _parse_truelayer_dt(raw_ts: str | None) -> datetime:
    if raw_ts:
        try:
            dt = datetime.fromisoformat(str(raw_ts).replace('Z', '+00:00'))
            if timezone.is_naive(dt):
                dt = timezone.make_aware(dt, timezone.get_current_timezone())
            return dt
        except ValueError:
            pass
    return timezone.now()


class TrueLayerProvider(BaseBankProvider):
    """Official TrueLayer Data API v1 integration (UK & supported EU Open Banking)."""

    def __init__(self, timeout: int = 15):
        self.timeout = timeout
        self.env = getattr(settings, 'TRUELAYER_ENV', 'sandbox').lower()
        hosts = TRUELAYER_HOSTS.get(self.env, TRUELAYER_HOSTS['sandbox'])
        self.auth_url = hosts['auth']
        self.api_url = hosts['api']
        self.session = requests.Session()

    def get_capabilities(self) -> ProviderCapabilities:
        return ProviderCapabilities(
            provider_code='truelayer',
            display_name='TrueLayer',
            auth_flow='oauth2',
            supported_countries=TRUELAYER_SUPPORTED_COUNTRIES,
            supports_webhooks=True,
            supports_revocation=True,
            supports_pending_reconciliation=True,
            environment=self.env,
            coverage_note=(
                'Supports UK and supported EEA Open Banking institutions. '
                'Availability depends on bank Open Banking API coverage.'
            ),
        )

    def is_configured(self) -> bool:
        return bool(
            getattr(settings, 'TRUELAYER_CLIENT_ID', '')
            and getattr(settings, 'TRUELAYER_CLIENT_SECRET', '')
        )

    def check_coverage(
        self,
        country_code: str,
        institution_id: str | None = None,
    ) -> dict:
        code = country_code.upper()
        supported = code in TRUELAYER_SUPPORTED_COUNTRIES
        if not supported:
            return {
                'provider': 'truelayer',
                'country_code': code,
                'supported': False,
                'configured': self.is_configured(),
                'transactions_supported': False,
                'reason': f'TrueLayer does not support country "{code}".',
            }

        if institution_id and self.is_configured():
            try:
                resp = self.session.request(
                    'GET',
                    f'{self.auth_url}/api/providers',
                    params={'country': code},
                    timeout=self.timeout,
                )
                providers_list = resp.json() if resp.status_code < 400 else []
                match = next(
                    (
                        p
                        for p in providers_list
                        if str(p.get('provider_id', '')).lower() == institution_id.lower()
                    ),
                    None,
                )
                if not match:
                    return {
                        'provider': 'truelayer',
                        'country_code': code,
                        'institution_id': institution_id,
                        'supported': False,
                        'configured': True,
                        'transactions_supported': False,
                        'environment': self.env,
                        'reason': f'Institution "{institution_id}" is not listed in TrueLayer for {code}.',
                    }
                scopes = [str(s).lower() for s in match.get('scopes', [])]
                tx_ok = 'transactions' in scopes if scopes else True
                return {
                    'provider': 'truelayer',
                    'country_code': code,
                    'institution_id': institution_id,
                    'institution_name': match.get('display_name', institution_id),
                    'supported': tx_ok,
                    'configured': True,
                    'transactions_supported': tx_ok,
                    'environment': self.env,
                    'reason': 'Institution supports TrueLayer transactions.' if tx_ok else 'Missing transactions scope.',
                }
            except requests.RequestException as exc:
                raise BankProviderError(
                    f'Failed checking TrueLayer institution coverage: {exc}',
                    status_code=502,
                ) from exc

        return {
            'provider': 'truelayer',
            'country_code': code,
            'supported': True,
            'configured': self.is_configured(),
            'transactions_supported': True,
            'environment': self.env,
            'reason': 'Country is eligible for TrueLayer Open Banking; verify bank support during OAuth.',
        }

    def create_connect_session(
        self,
        *,
        user,
        country_code: str,
        redirect_uri: str | None = None,
        state_token: str | None = None,
    ) -> dict:
        if not self.is_configured():
            raise BankProviderError(
                'TrueLayer credentials (TRUELAYER_CLIENT_ID / TRUELAYER_CLIENT_SECRET) are not configured.',
                status_code=503,
            )
        code = country_code.upper()
        if code not in TRUELAYER_SUPPORTED_COUNTRIES:
            raise BankProviderError(
                f'TrueLayer is not supported for country "{code}".',
                status_code=400,
            )

        provider_prefix = f'{code.lower()}-ob-all'
        if self.env == 'sandbox':
            provider_prefix = f'{provider_prefix} uk-cs-mock'

        params = {
            'response_type': 'code',
            'client_id': settings.TRUELAYER_CLIENT_ID,
            'scope': 'info accounts balance transactions offline_access',
            'redirect_uri': redirect_uri or settings.TRUELAYER_REDIRECT_URI,
            'providers': provider_prefix,
            'state': state_token or '',
        }
        return {
            'provider': 'truelayer',
            'auth_flow': 'oauth2',
            'environment': self.env,
            'authorize_url': f'{self.auth_url}/?{urlencode(params)}',
            'state': state_token or '',
            'country_code': code,
        }

    def _get_data(self, access_token: str, path: str, params: dict | None = None) -> dict:
        url = f'{self.api_url}/data/v1/{path.lstrip("/")}'
        try:
            resp = self.session.request(
                'GET',
                url,
                headers={
                    'Authorization': f'Bearer {access_token}',
                    'Accept': 'application/json',
                },
                params=params,
                timeout=self.timeout,
            )
        except requests.RequestException as exc:
            raise BankProviderError(
                f'Network error communicating with TrueLayer: {exc}',
                status_code=502,
            ) from exc

        if resp.status_code in (401, 403):
            raise BankProviderError(
                'TrueLayer authorization expired or revoked. Please reconnect your bank.',
                status_code=401,
                is_reauth_required=True,
            )

        try:
            data = resp.json()
        except ValueError as exc:
            raise BankProviderError(
                f'Invalid non-JSON response from TrueLayer ({resp.status_code}).',
                status_code=502,
            ) from exc

        if resp.status_code >= 400:
            msg = str(
                data.get('error_description')
                or data.get('error')
                or f'TrueLayer API error ({resp.status_code}).'
            )
            raise BankProviderError(msg, status_code=400, raw_error=data)

        return data

    def exchange_token(self, payload: dict) -> dict:
        if not self.is_configured():
            raise BankProviderError(
                'TrueLayer credentials are not configured on the server.',
                status_code=503,
            )
        code = (payload.get('code') or '').strip()
        if not code:
            raise BankProviderError('TrueLayer authorization code is required.', status_code=400)

        try:
            resp = self.session.request(
                'POST',
                f'{self.auth_url}/connect/token',
                data={
                    'grant_type': 'authorization_code',
                    'client_id': settings.TRUELAYER_CLIENT_ID,
                    'client_secret': settings.TRUELAYER_CLIENT_SECRET,
                    'redirect_uri': payload.get('redirect_uri') or settings.TRUELAYER_REDIRECT_URI,
                    'code': code,
                },
                timeout=self.timeout,
            )
            token_data = resp.json()
        except (requests.RequestException, ValueError) as exc:
            raise BankProviderError(
                f'Failed exchanging TrueLayer authorization code: {exc}',
                status_code=502,
            ) from exc

        if resp.status_code >= 400 or 'access_token' not in token_data:
            msg = str(
                token_data.get('error_description')
                or token_data.get('error')
                or 'TrueLayer token exchange failed.'
            )
            raise BankProviderError(msg, status_code=400, raw_error=token_data)

        access_token = token_data['access_token']
        refresh_token = token_data.get('refresh_token', '')
        expires_in = token_data.get('expires_in')

        accounts_data = self._get_data(access_token, '/accounts')
        results = accounts_data.get('results') or []
        if not results:
            raise BankProviderError('No TrueLayer bank accounts returned for this consent.', status_code=400)

        primary = results[0]
        acc_num = primary.get('account_number') or {}
        raw_num = str(acc_num.get('number') or acc_num.get('iban') or '')
        mask = raw_num[-4:] if len(raw_num) >= 4 else '0000'
        provider_meta = primary.get('provider') or {}

        return {
            'access_token': access_token,
            'refresh_token': refresh_token,
            'item_id': str(primary.get('account_id', '')),
            'external_account_id': str(primary.get('account_id', '')),
            'institution_id': str(provider_meta.get('provider_id', '')),
            'institution_name': str(
                provider_meta.get('display_name') or primary.get('display_name') or 'TrueLayer Bank'
            ),
            'account_mask': mask,
            'account_type': 'credit_card' if str(primary.get('account_type', '')).upper() == 'CREDIT' else 'savings',
            'expires_in': int(expires_in) if expires_in else None,
        }

    def refresh_access_token(self, refresh_token: str) -> dict:
        if not self.is_configured() or not refresh_token:
            raise BankProviderError(
                'TrueLayer refresh token missing; reconnection required.',
                status_code=401,
                is_reauth_required=True,
            )
        try:
            resp = self.session.request(
                'POST',
                f'{self.auth_url}/connect/token',
                data={
                    'grant_type': 'refresh_token',
                    'client_id': settings.TRUELAYER_CLIENT_ID,
                    'client_secret': settings.TRUELAYER_CLIENT_SECRET,
                    'refresh_token': refresh_token,
                },
                timeout=self.timeout,
            )
            data = resp.json()
        except (requests.RequestException, ValueError) as exc:
            raise BankProviderError(f'TrueLayer token refresh failed: {exc}', status_code=502) from exc

        if resp.status_code >= 400 or 'access_token' not in data:
            raise BankProviderError(
                'TrueLayer refresh token expired. Please reconnect your bank.',
                status_code=401,
                is_reauth_required=True,
                raw_error=data,
            )
        return data

    def sync_transactions(
        self,
        *,
        access_token: str,
        cursor: str = '',
        external_account_id: str = '',
        since_iso: str | None = None,
    ) -> ProviderSyncResult:
        account_id = external_account_id
        if not account_id:
            acc_data = self._get_data(access_token, '/accounts')
            accounts = acc_data.get('results') or []
            if not accounts:
                return ProviderSyncResult(note='TrueLayer: no accounts available.')
            account_id = str(accounts[0].get('account_id', ''))

        params = {'from': since_iso} if since_iso else None
        pending_resp = self._get_data(
            access_token, f'/accounts/{account_id}/transactions/pending', params=params
        )
        posted_resp = self._get_data(
            access_token, f'/accounts/{account_id}/transactions', params=params
        )

        normalized: list[NormalizedBankTransaction] = []

        for tx in pending_resp.get('results') or []:
            amt = Decimal(str(tx.get('amount', '0.00')))
            if amt == Decimal('0.00'):
                continue
            tx_type = str(tx.get('transaction_type') or 'DEBIT').upper()
            tx_status = 'refunded' if (tx_type == 'CREDIT' or amt > 0 and tx_type == 'REFUND') else 'pending'
            merchant = str(tx.get('merchant_name') or tx.get('description') or 'Unknown Merchant').strip()
            normalized.append(
                NormalizedBankTransaction(
                    external_id=str(tx.get('transaction_id', '')),
                    merchant_name=merchant,
                    raw_descriptor=str(tx.get('description') or merchant),
                    amount=abs(amt).quantize(Decimal('0.01')),
                    currency=str(tx.get('currency') or 'GBP').upper()[:3],
                    occurred_at=_parse_truelayer_dt(tx.get('timestamp')),
                    payment_method='Debit Card',
                    category=_map_truelayer_category(tx),
                    status=tx_status,
                    notes=f'TrueLayer ({self.env}) pending sync',
                )
            )

        for tx in posted_resp.get('results') or []:
            amt = Decimal(str(tx.get('amount', '0.00')))
            if amt == Decimal('0.00'):
                continue
            tx_type = str(tx.get('transaction_type') or 'DEBIT').upper()
            tx_status = 'refunded' if tx_type == 'CREDIT' else 'posted'
            merchant = str(tx.get('merchant_name') or tx.get('description') or 'Unknown Merchant').strip()
            normalized.append(
                NormalizedBankTransaction(
                    external_id=str(tx.get('transaction_id', '')),
                    pending_external_id=(
                        str(tx['normalised_provider_transaction_id'])
                        if tx.get('normalised_provider_transaction_id')
                        else None
                    ),
                    merchant_name=merchant,
                    raw_descriptor=str(tx.get('description') or merchant),
                    amount=abs(amt).quantize(Decimal('0.01')),
                    currency=str(tx.get('currency') or 'GBP').upper()[:3],
                    occurred_at=_parse_truelayer_dt(tx.get('timestamp')),
                    payment_method='Debit Card',
                    category=_map_truelayer_category(tx),
                    status=tx_status,
                    notes=f'TrueLayer ({self.env}) posted sync',
                )
            )

        return ProviderSyncResult(
            transactions=normalized,
            next_cursor=timezone.now().date().isoformat(),
            has_more=False,
            note=f'TrueLayer /transactions + /pending ({self.env})',
        )

    def parse_webhook(self, headers: dict, raw_body: bytes, payload: dict) -> dict:
        webhook_secret = getattr(settings, 'TRUELAYER_WEBHOOK_SECRET', '')
        if webhook_secret:
            sig = (
                headers.get('Tl-Signature')
                or headers.get('X-TrueLayer-Signature')
                or headers.get('x-truelayer-signature')
                or ''
            )
            expected = hmac.new(
                webhook_secret.encode('utf-8'),
                raw_body,
                hashlib.sha256,
            ).hexdigest()
            if not sig or not hmac.compare_digest(sig, expected):
                raise BankProviderError('Invalid TrueLayer webhook signature.', status_code=401)

        event_type = str(payload.get('type') or payload.get('event_type') or '').lower()
        account_id = str(payload.get('account_id') or payload.get('credentials_id') or '')

        action = 'ignore'
        if 'transaction' in event_type or 'sync' in event_type:
            action = 'sync'
        elif 'revoked' in event_type or 'expired' in event_type or 'error' in event_type:
            action = 'mark_reauth'

        return {
            'provider': 'truelayer',
            'webhook_type': 'TRUELAYER_DATA',
            'webhook_code': event_type.upper() or 'EVENT',
            'external_item_id': account_id,
            'action': action,
            'error_message': str(payload.get('error') or ''),
        }

    def revoke_access(self, access_token: str) -> bool:
        if not access_token:
            return False
        # TrueLayer tokens are invalidated locally on disconnect; attempt API delete if supported
        try:
            self.session.request(
                'DELETE',
                f'{self.api_url}/data/v1/me',
                headers={'Authorization': f'Bearer {access_token}'},
                timeout=self.timeout,
            )
        except requests.RequestException:
            pass
        return True
