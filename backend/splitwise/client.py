from decimal import Decimal
from urllib.parse import urlencode
import requests
from django.conf import settings


class SplitwiseApiError(Exception):
    def __init__(
        self,
        message: str,
        *,
        status_code: int = 502,
        is_auth_expired: bool = False,
        raw_errors: object = None,
    ):
        super().__init__(message)
        self.message = message
        self.status_code = status_code
        self.is_auth_expired = is_auth_expired
        self.raw_errors = raw_errors


def _extract_splitwise_error_message(payload: object, fallback: str) -> str:
    if not isinstance(payload, dict):
        return fallback
    errors = payload.get('errors')
    if isinstance(errors, dict) and errors:
        parts = []
        for field, msgs in errors.items():
            if isinstance(msgs, list) and msgs:
                parts.append(f'{field}: {msgs[0]}')
            elif msgs:
                parts.append(f'{field}: {msgs}')
        if parts:
            return '; '.join(parts)
    if isinstance(errors, list) and errors:
        return '; '.join(str(e) for e in errors)
    if payload.get('error_description'):
        return str(payload['error_description'])
    if payload.get('error'):
        return str(payload['error'])
    return fallback


class SplitwiseClient:
    """HTTP client for the official Splitwise API v3.0 & OAuth 2.0 flow."""

    def __init__(self, access_token: str | None = None, timeout: int = 15):
        self.access_token = access_token
        self.timeout = timeout
        self.session = requests.Session()
        self.base_url = settings.SPLITWISE_API_BASE_URL.rstrip('/')

    @staticmethod
    def ensure_oauth_configured():
        if not settings.SPLITWISE_CLIENT_ID or not settings.SPLITWISE_CLIENT_SECRET:
            raise SplitwiseApiError(
                'Splitwise OAuth credentials (SPLITWISE_CLIENT_ID / SPLITWISE_CLIENT_SECRET) are not configured on the server.',
                status_code=503,
            )

    @classmethod
    def build_authorize_url(cls, state: str, redirect_uri: str | None = None) -> str:
        cls.ensure_oauth_configured()
        params = {
            'client_id': settings.SPLITWISE_CLIENT_ID,
            'redirect_uri': redirect_uri or settings.SPLITWISE_REDIRECT_URI,
            'response_type': 'code',
            'state': state,
        }
        return f'{settings.SPLITWISE_OAUTH_AUTHORIZE_URL}?{urlencode(params)}'

    def exchange_code_for_token(self, code: str, redirect_uri: str | None = None) -> dict:
        self.ensure_oauth_configured()
        try:
            resp = self.session.request(
                'POST',
                settings.SPLITWISE_OAUTH_TOKEN_URL,
                data={
                    'grant_type': 'authorization_code',
                    'client_id': settings.SPLITWISE_CLIENT_ID,
                    'client_secret': settings.SPLITWISE_CLIENT_SECRET,
                    'code': code,
                    'redirect_uri': redirect_uri or settings.SPLITWISE_REDIRECT_URI,
                },
                timeout=self.timeout,
            )
        except requests.RequestException as exc:
            raise SplitwiseApiError(
                f'Failed to reach Splitwise OAuth token endpoint: {exc}',
                status_code=502,
            ) from exc

        try:
            data = resp.json()
        except ValueError as exc:
            raise SplitwiseApiError(
                'Invalid non-JSON response from Splitwise OAuth endpoint.',
                status_code=502,
            ) from exc

        if resp.status_code >= 400 or 'access_token' not in data:
            msg = _extract_splitwise_error_message(
                data, f'Splitwise OAuth token exchange failed ({resp.status_code}).'
            )
            raise SplitwiseApiError(msg, status_code=400, raw_errors=data)

        return data

    def _request(self, method: str, path: str, *, data: dict | None = None) -> dict:
        if not self.access_token:
            raise SplitwiseApiError(
                'Splitwise account is not connected.',
                status_code=401,
                is_auth_expired=True,
            )

        url = f'{self.base_url}/{path.lstrip("/")}'
        headers = {
            'Authorization': f'Bearer {self.access_token}',
            'Accept': 'application/json',
        }
        try:
            resp = self.session.request(
                method,
                url,
                headers=headers,
                data=data,
                timeout=self.timeout,
            )
        except requests.RequestException as exc:
            raise SplitwiseApiError(
                f'Network error communicating with Splitwise: {exc}',
                status_code=502,
            ) from exc

        if resp.status_code in (401, 403):
            raise SplitwiseApiError(
                'Splitwise authorization expired or was revoked. Please reconnect your Splitwise account.',
                status_code=401,
                is_auth_expired=True,
            )

        try:
            body = resp.json()
        except ValueError as exc:
            raise SplitwiseApiError(
                f'Unexpected non-JSON response from Splitwise ({resp.status_code}).',
                status_code=502,
            ) from exc

        # Splitwise frequently returns HTTP 200 with a populated "errors" dict.
        errors = body.get('errors') if isinstance(body, dict) else None
        has_errors = bool(errors) and (
            not isinstance(errors, dict) or any(bool(v) for v in errors.values())
        )
        if resp.status_code >= 400 or has_errors:
            msg = _extract_splitwise_error_message(
                body, f'Splitwise API error ({resp.status_code}).'
            )
            raise SplitwiseApiError(
                msg,
                status_code=400 if resp.status_code < 500 else 502,
                raw_errors=errors or body,
            )

        return body

    def get_current_user(self) -> dict:
        data = self._request('GET', '/get_current_user')
        user = data.get('user')
        if not isinstance(user, dict) or 'id' not in user:
            raise SplitwiseApiError('Splitwise get_current_user response missing user ID.')
        return user

    def get_friends(self) -> list[dict]:
        data = self._request('GET', '/get_friends')
        friends = data.get('friends', [])
        return friends if isinstance(friends, list) else []

    def get_groups(self) -> list[dict]:
        data = self._request('GET', '/get_groups')
        groups = data.get('groups', [])
        if not isinstance(groups, list):
            return []
        # Splitwise returns group id=0 for non-group expenses; exclude from selectable groups.
        return [g for g in groups if str(g.get('id', '0')) != '0']

    def get_expenses(self, limit: int = 100, dated_after: str | None = None) -> list[dict]:
        """Fetch expense history via GET /api/v3.0/get_expenses."""
        params: dict[str, str | int] = {'limit': limit}
        if dated_after:
            params['dated_after'] = dated_after
        data = self._request('GET', f'/get_expenses?{urlencode(params)}')
        expenses = data.get('expenses', [])
        return expenses if isinstance(expenses, list) else []

    def create_expense(
        self,
        *,
        cost: Decimal,
        description: str,
        currency_code: str,
        date_iso: str,
        group_id: str | None,
        payer_splitwise_user_id: str,
        shares: list[dict],
        details: str = '',
    ) -> dict:
        """
        Create an expense via POST /api/v3.0/create_expense using explicit user shares
        (users__i__user_id, users__i__paid_share, users__i__owed_share).
        """
        payload: dict[str, str | int] = {
            'cost': f'{Decimal(cost):.2f}',
            'description': description[:255],
            'currency_code': currency_code.upper(),
            'date': date_iso,
            'group_id': int(group_id) if group_id else 0,
        }
        if details:
            payload['details'] = details[:1000]

        for idx, share in enumerate(shares):
            sw_uid = str(share['splitwise_user_id'])
            paid = Decimal(share['paid_share']).quantize(Decimal('0.01'))
            owed = Decimal(share['owed_share']).quantize(Decimal('0.01'))
            payload[f'users__{idx}__user_id'] = sw_uid
            payload[f'users__{idx}__paid_share'] = f'{paid:.2f}'
            payload[f'users__{idx}__owed_share'] = f'{owed:.2f}'

        body = self._request('POST', '/create_expense', data=payload)
        expenses = body.get('expenses') if isinstance(body, dict) else None
        if not isinstance(expenses, list) or not expenses or 'id' not in expenses[0]:
            raise SplitwiseApiError(
                'Splitwise create_expense did not return a created expense ID.',
                status_code=502,
                raw_errors=body,
            )
        return expenses[0]
