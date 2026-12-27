import hashlib
import hmac
from datetime import datetime
from decimal import Decimal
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

PLAID_HOSTS = {
    'sandbox': 'https://sandbox.plaid.com',
    'development': 'https://development.plaid.com',
    'production': 'https://production.plaid.com',
}

PLAID_SUPPORTED_COUNTRIES = [
    'US',
    'CA',
    'GB',
    'FR',
    'ES',
    'NL',
    'IE',
    'DE',
    'IT',
    'PL',
    'PT',
    'SE',
    'DK',
    'NO',
    'BE',
    'AT',
    'FI',
    'EE',
    'LT',
    'LV',
]


def _map_plaid_category(tx: dict) -> str:
    pfc = tx.get('personal_finance_category') or {}
    primary = str(pfc.get('primary') or '').upper()
    detailed = str(pfc.get('detailed') or '').upper()

    if 'GROCER' in detailed or 'SUPERMARKET' in detailed:
        return 'Grocery'
    if primary == 'FOOD_AND_DRINK':
        return 'Food'
    if primary in ('TRANSPORTATION', 'TRAVEL'):
        return 'Travel'
    if primary == 'GENERAL_MERCHANDISE':
        return 'Shopping'
    if primary == 'ENTERTAINMENT':
        return 'Entertainment'
    if primary == 'RENT_AND_UTILITIES':
        return 'Rent' if 'RENT' in detailed else 'Utilities'

    legacy = ' '.join(tx.get('category') or []).lower()
    if 'grocer' in legacy or 'supermarket' in legacy:
        return 'Grocery'
    if 'food' in legacy or 'restaurant' in legacy or 'coffee' in legacy:
        return 'Food'
    if 'travel' in legacy or 'taxi' in legacy or 'uber' in legacy:
        return 'Travel'
    if 'shop' in legacy:
        return 'Shopping'
    if 'entertainment' in legacy:
        return 'Entertainment'
    if 'rent' in legacy:
        return 'Rent'
    if 'utilit' in legacy:
        return 'Utilities'
    return 'Others'


def _map_plaid_payment_method(tx: dict) -> str:
    channel = str(tx.get('payment_channel') or '').lower()
    if channel == 'in store':
        return 'Debit Card'
    if channel == 'online':
        return 'Credit Card'
    return 'NetBanking'


def _parse_plaid_datetime(tx: dict) -> datetime:
    raw = tx.get('datetime') or tx.get('authorized_datetime') or tx.get('date') or ''
    if raw:
        try:
            dt = datetime.fromisoformat(str(raw).replace('Z', '+00:00'))
            if timezone.is_naive(dt):
                dt = timezone.make_aware(dt, timezone.get_current_timezone())
            return dt
        except ValueError:
            pass
    return timezone.now()


class PlaidProvider(BaseBankProvider):
    """Official Plaid API v2 integration (Link, /transactions/sync, /item/remove, webhooks)."""

    def __init__(self, timeout: int = 15):
        self.timeout = timeout
        self.env = getattr(settings, 'PLAID_ENV', 'sandbox').lower()
        self.base_url = PLAID_HOSTS.get(self.env, PLAID_HOSTS['sandbox'])
        self.session = requests.Session()

    def get_capabilities(self) -> ProviderCapabilities:
        return ProviderCapabilities(
            provider_code='plaid',
            display_name='Plaid',
            auth_flow='plaid_link',
            supported_countries=PLAID_SUPPORTED_COUNTRIES,
            supports_webhooks=True,
            supports_revocation=True,
            supports_pending_reconciliation=True,
            environment=self.env,
            coverage_note=(
                'Supports US, Canada, UK, and selected European countries where institutions '
                'support the Plaid transactions product. Coverage varies by institution.'
            ),
        )

    def is_configured(self) -> bool:
        return bool(
            getattr(settings, 'PLAID_CLIENT_ID', '')
            and getattr(settings, 'PLAID_SECRET', '')
        )

    def _post(self, path: str, body: dict) -> dict:
        if not self.is_configured():
            raise BankProviderError(
                'Plaid credentials (PLAID_CLIENT_ID / PLAID_SECRET) are not configured on the server.',
                status_code=503,
            )

        payload = {
            'client_id': settings.PLAID_CLIENT_ID,
            'secret': settings.PLAID_SECRET,
            **body,
        }
        url = f'{self.base_url}/{path.lstrip("/")}'
        try:
            resp = self.session.request(
                'POST',
                url,
                json=payload,
                headers={'Content-Type': 'application/json'},
                timeout=self.timeout,
            )
        except requests.RequestException as exc:
            raise BankProviderError(
                f'Network error communicating with Plaid: {exc}',
                status_code=502,
            ) from exc

        try:
            data = resp.json()
        except ValueError as exc:
            raise BankProviderError(
                f'Unexpected non-JSON response from Plaid ({resp.status_code}).',
                status_code=502,
            ) from exc

        if resp.status_code >= 400 or 'error_code' in data:
            error_code = str(data.get('error_code') or '')
            error_msg = str(
                data.get('display_message')
                or data.get('error_message')
                or f'Plaid API error ({resp.status_code}).'
            )
            reauth = error_code in (
                'ITEM_LOGIN_REQUIRED',
                'INVALID_ACCESS_TOKEN',
                'USER_PERMISSION_REVOKED',
            )
            raise BankProviderError(
                error_msg,
                status_code=401 if reauth else (400 if resp.status_code < 500 else 502),
                is_reauth_required=reauth,
                raw_error=data,
            )

        return data

    def check_coverage(
        self,
        country_code: str,
        institution_id: str | None = None,
    ) -> dict:
        code = country_code.upper()
        country_supported = code in PLAID_SUPPORTED_COUNTRIES
        if not country_supported:
            return {
                'provider': 'plaid',
                'country_code': code,
                'supported': False,
                'configured': self.is_configured(),
                'transactions_supported': False,
                'reason': f'Plaid does not support country "{code}".',
            }

        if not institution_id:
            return {
                'provider': 'plaid',
                'country_code': code,
                'supported': True,
                'configured': self.is_configured(),
                'transactions_supported': True,
                'environment': self.env,
                'reason': 'Country is eligible for Plaid; final availability depends on institution support.',
            }

        data = self._post(
            '/institutions/get_by_id',
            {
                'institution_id': institution_id,
                'country_codes': [code],
            },
        )
        inst = data.get('institution') or {}
        products = [str(p).lower() for p in inst.get('products', [])]
        inst_countries = [str(c).upper() for c in inst.get('country_codes', [])]
        tx_ok = 'transactions' in products
        country_ok = code in inst_countries if inst_countries else True

        return {
            'provider': 'plaid',
            'country_code': code,
            'institution_id': institution_id,
            'institution_name': inst.get('name', institution_id),
            'supported': tx_ok and country_ok,
            'configured': True,
            'transactions_supported': tx_ok,
            'products': products,
            'environment': self.env,
            'reason': (
                'Institution supports transactions product.'
                if tx_ok and country_ok
                else 'Institution does not support transactions in this country.'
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
        code = country_code.upper()
        if code not in PLAID_SUPPORTED_COUNTRIES:
            raise BankProviderError(
                f'Plaid is not supported for country "{code}".',
                status_code=400,
            )

        body: dict = {
            'user': {'client_user_id': str(user.id)},
            'client_name': 'SplitSmart',
            'products': ['transactions'],
            'country_codes': [code],
            'language': 'en',
        }
        webhook_url = getattr(settings, 'PLAID_WEBHOOK_URL', '')
        if webhook_url:
            body['webhook'] = webhook_url
        effective_redirect = redirect_uri or getattr(settings, 'PLAID_REDIRECT_URI', '')
        if effective_redirect and effective_redirect.startswith('https://'):
            body['redirect_uri'] = effective_redirect

        data = self._post('/link/token/create', body)
        return {
            'provider': 'plaid',
            'auth_flow': 'plaid_link',
            'environment': self.env,
            'link_token': data.get('link_token', ''),
            'expiration': data.get('expiration', ''),
            'country_code': code,
        }

    def exchange_token(self, payload: dict) -> dict:
        public_token = (payload.get('public_token') or '').strip()
        if not public_token:
            raise BankProviderError('Plaid public_token is required.', status_code=400)

        ex_data = self._post('/item/public_token/exchange', {'public_token': public_token})
        access_token = ex_data.get('access_token', '')
        item_id = ex_data.get('item_id', '')
        if not access_token or not item_id:
            raise BankProviderError('Plaid token exchange did not return access_token and item_id.')

        institution_name = payload.get('institution_name') or 'Plaid Connected Bank'
        institution_id = payload.get('institution_id') or ''
        account_mask = payload.get('account_mask') or '0000'
        account_type = payload.get('account_type') or 'savings'
        external_account_id = payload.get('external_account_id') or ''

        # Query /accounts/get to populate real mask/type when not passed from Link metadata
        try:
            acc_data = self._post('/accounts/get', {'access_token': access_token})
            accounts = acc_data.get('accounts') or []
            if accounts:
                primary_acc = accounts[0]
                external_account_id = external_account_id or str(primary_acc.get('account_id', ''))
                account_mask = str(primary_acc.get('mask') or account_mask)
                raw_type = str(primary_acc.get('type') or '').lower()
                account_type = 'credit_card' if raw_type == 'credit' else 'savings'
                if not payload.get('institution_name') and primary_acc.get('name'):
                    institution_name = str(primary_acc['name'])
        except BankProviderError:
            pass

        return {
            'access_token': access_token,
            'refresh_token': '',
            'item_id': item_id,
            'institution_id': institution_id,
            'institution_name': institution_name,
            'external_account_id': external_account_id,
            'account_mask': account_mask,
            'account_type': account_type,
            'expires_in': None,
        }

    def sync_transactions(
        self,
        *,
        access_token: str,
        cursor: str = '',
        external_account_id: str = '',
        since_iso: str | None = None,
    ) -> ProviderSyncResult:
        current_cursor = cursor
        has_more = True
        normalized_txs: list[NormalizedBankTransaction] = []
        removed_ids: list[str] = []
        pages = 0

        while has_more and pages < 10:
            pages += 1
            req_body: dict = {'access_token': access_token, 'count': 100}
            if current_cursor:
                req_body['cursor'] = current_cursor

            data = self._post('/transactions/sync', req_body)

            for tx in data.get('added', []) + data.get('modified', []):
                raw_amt = Decimal(str(tx.get('amount', '0.00')))
                if raw_amt == Decimal('0.00'):
                    continue
                is_refund = raw_amt < Decimal('0.00')
                is_pending = bool(tx.get('pending', False))
                tx_status = 'refunded' if is_refund else ('pending' if is_pending else 'posted')

                merchant_name = (
                    (tx.get('merchant_name') or '').strip()
                    or (tx.get('name') or '').strip()
                    or 'Unknown Merchant'
                )
                currency = (
                    (tx.get('iso_currency_code') or '').strip().upper()
                    or (tx.get('unofficial_currency_code') or '').strip().upper()
                    or 'USD'
                )
                normalized_txs.append(
                    NormalizedBankTransaction(
                        external_id=str(tx.get('transaction_id', '')),
                        pending_external_id=(
                            str(tx['pending_transaction_id'])
                            if tx.get('pending_transaction_id')
                            else None
                        ),
                        merchant_name=merchant_name,
                        raw_descriptor=str(tx.get('original_description') or tx.get('name') or merchant_name),
                        amount=abs(raw_amt).quantize(Decimal('0.01')),
                        currency=currency[:3],
                        occurred_at=_parse_plaid_datetime(tx),
                        payment_method=_map_plaid_payment_method(tx),
                        category=_map_plaid_category(tx),
                        status=tx_status,
                        notes=f'Plaid ({self.env}) sync',
                    )
                )

            for rem in data.get('removed', []):
                rem_id = rem.get('transaction_id') if isinstance(rem, dict) else str(rem)
                if rem_id:
                    removed_ids.append(str(rem_id))

            current_cursor = data.get('next_cursor') or current_cursor
            has_more = bool(data.get('has_more', False))

        return ProviderSyncResult(
            transactions=normalized_txs,
            removed_external_ids=removed_ids,
            next_cursor=current_cursor,
            has_more=has_more,
            note=f'Plaid /transactions/sync ({self.env})',
        )

    def parse_webhook(self, headers: dict, raw_body: bytes, payload: dict) -> dict:
        webhook_secret = getattr(settings, 'PLAID_WEBHOOK_SECRET', '')
        if webhook_secret:
            sig = (
                headers.get('X-Plaid-Webhook-Signature')
                or headers.get('x-plaid-webhook-signature')
                or ''
            )
            expected = hmac.new(
                webhook_secret.encode('utf-8'),
                raw_body,
                hashlib.sha256,
            ).hexdigest()
            if not sig or not hmac.compare_digest(sig, expected):
                raise BankProviderError('Invalid Plaid webhook signature.', status_code=401)

        webhook_type = str(payload.get('webhook_type') or '').upper()
        webhook_code = str(payload.get('webhook_code') or '').upper()
        item_id = str(payload.get('item_id') or '')

        action = 'ignore'
        if webhook_type == 'TRANSACTIONS' and webhook_code in (
            'SYNC_UPDATES_AVAILABLE',
            'INITIAL_UPDATE',
            'HISTORICAL_UPDATE',
            'DEFAULT_UPDATE',
            'TRANSACTIONS_REMOVED',
        ):
            action = 'sync'
        elif webhook_type == 'ITEM' and webhook_code in (
            'ERROR',
            'PENDING_EXPIRATION',
            'PENDING_DISCONNECT',
            'USER_PERMISSION_REVOKED',
        ):
            action = 'mark_reauth'

        return {
            'provider': 'plaid',
            'webhook_type': webhook_type,
            'webhook_code': webhook_code,
            'external_item_id': item_id,
            'action': action,
            'error_message': str((payload.get('error') or {}).get('error_message') or ''),
        }

    def revoke_access(self, access_token: str) -> bool:
        if not access_token:
            return False
        self._post('/item/remove', {'access_token': access_token})
        return True
