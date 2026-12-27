import secrets
from datetime import timedelta
from decimal import Decimal
from urllib.parse import urlencode
from django.conf import settings
from django.shortcuts import redirect
from django.utils import timezone
from rest_framework import generics, permissions, status
from rest_framework.exceptions import NotFound
from rest_framework.response import Response
from rest_framework.views import APIView
from merchants.services import resolve_or_create_merchant
from transactions.models import (
    DetectionSourceChoices,
    SplitStatusChoices,
    Transaction,
    TransactionStatusChoices,
    compute_transaction_dedup_hash,
)
from .models import BankConnection, BankOAuthState, BankSyncLog
from .providers import (
    BankProviderError,
    get_provider_instance,
    get_providers_for_country,
    normalize_country_code,
)
from .serializers import (
    BankConnectionSerializer,
    BankSyncLogSerializer,
    PlaidLinkTokenCreateSerializer,
    PlaidPublicTokenExchangeSerializer,
    ProviderCoverageCheckSerializer,
    TrueLayerExchangeSerializer,
)
from .services import (
    disconnect_bank_connection,
    process_bank_webhook,
    sync_bank_connection,
)

MOCK_BANK_FEED_SAMPLES = [
    {
        'raw_merchant': 'ABC GROCERY BLR',
        'amount': Decimal('1200.00'),
        'category': 'Grocery',
        'payment_method': 'UPI',
        'external_reference': 'MOCK-AA-ABC-1200',
        'notes': 'Mock bank feed import - ABC Grocery',
    },
    {
        'raw_merchant': 'SWIGGY INSTAMART',
        'amount': Decimal('540.00'),
        'category': 'Food',
        'payment_method': 'UPI',
        'external_reference': 'MOCK-AA-SWIGGY-540',
        'notes': 'Mock bank feed import - Swiggy',
    },
]


class BankProvidersForCountryView(APIView):
    permission_classes = (permissions.IsAuthenticated,)

    def get(self, request):
        raw_country = request.query_params.get('country')
        if not raw_country:
            profile = getattr(request.user, 'profile', None)
            raw_country = getattr(profile, 'country', 'India')
        return Response(get_providers_for_country(raw_country))


class BankProviderCoverageCheckView(APIView):
    permission_classes = (permissions.IsAuthenticated,)

    def post(self, request):
        serializer = ProviderCoverageCheckSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        provider_code = serializer.validated_data['provider']
        country_code = normalize_country_code(serializer.validated_data['country_code'])
        institution_id = serializer.validated_data.get('institution_id') or None

        try:
            provider = get_provider_instance(provider_code)
            result = provider.check_coverage(country_code, institution_id=institution_id)
        except BankProviderError as exc:
            return Response({'detail': exc.message}, status=exc.status_code)
        return Response(result)


class PlaidLinkTokenCreateView(APIView):
    permission_classes = (permissions.IsAuthenticated,)

    def post(self, request):
        serializer = PlaidLinkTokenCreateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        country_code = normalize_country_code(serializer.validated_data['country_code'])
        redirect_uri = serializer.validated_data.get('redirect_uri') or None

        try:
            provider = get_provider_instance('plaid')
            session = provider.create_connect_session(
                user=request.user,
                country_code=country_code,
                redirect_uri=redirect_uri,
            )
        except BankProviderError as exc:
            return Response({'detail': exc.message}, status=exc.status_code)
        return Response(session, status=status.HTTP_201_CREATED)


class PlaidPublicTokenExchangeView(APIView):
    permission_classes = (permissions.IsAuthenticated,)

    def post(self, request):
        serializer = PlaidPublicTokenExchangeSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        country_code = normalize_country_code(data['country_code'])

        try:
            provider = get_provider_instance('plaid')
            token_result = provider.exchange_token(data)
        except BankProviderError as exc:
            return Response({'detail': exc.message}, status=exc.status_code)

        connection = BankConnection.objects.create(
            user=request.user,
            provider='plaid',
            environment=getattr(settings, 'PLAID_ENV', 'sandbox'),
            country_code=country_code,
            institution_id=token_result.get('institution_id', ''),
            bank_name=token_result.get('institution_name') or 'Plaid Bank',
            account_mask=token_result.get('account_mask') or '0000',
            account_type=token_result.get('account_type') or 'savings',
            external_item_id=token_result.get('item_id', ''),
            external_account_id=token_result.get('external_account_id', ''),
            status='active',
            is_simulated=False,
        )
        connection.set_tokens(
            token_result['access_token'],
            token_result.get('refresh_token', ''),
        )
        connection.save(update_fields=['encrypted_access_token', 'encrypted_refresh_token'])

        sync_log = None
        if data.get('run_initial_sync', True):
            try:
                sync_log = sync_bank_connection(connection)
            except BankProviderError:
                pass

        return Response(
            {
                'connection': BankConnectionSerializer(connection).data,
                'initial_sync': BankSyncLogSerializer(sync_log).data if sync_log else None,
            },
            status=status.HTTP_201_CREATED,
        )


class TrueLayerAuthorizeView(APIView):
    permission_classes = (permissions.IsAuthenticated,)

    def get(self, request):
        raw_country = request.query_params.get('country') or getattr(
            getattr(request.user, 'profile', None), 'country', 'United Kingdom'
        )
        country_code = normalize_country_code(raw_country)
        redirect_uri = request.query_params.get('redirect_uri') or settings.TRUELAYER_REDIRECT_URI
        state_token = secrets.token_urlsafe(32)

        try:
            provider = get_provider_instance('truelayer')
            session = provider.create_connect_session(
                user=request.user,
                country_code=country_code,
                redirect_uri=redirect_uri,
                state_token=state_token,
            )
        except BankProviderError as exc:
            return Response({'detail': exc.message}, status=exc.status_code)

        BankOAuthState.objects.create(
            user=request.user,
            provider='truelayer',
            country_code=country_code,
            state=state_token,
            redirect_uri=redirect_uri,
            expires_at=timezone.now() + timedelta(minutes=10),
        )
        return Response(session)


def _complete_truelayer_exchange(user, code: str, country_code: str, redirect_uri: str | None) -> tuple[BankConnection, BankSyncLog | None]:
    provider = get_provider_instance('truelayer')
    token_result = provider.exchange_token({'code': code, 'redirect_uri': redirect_uri})
    expires_in = token_result.get('expires_in')

    connection = BankConnection.objects.create(
        user=user,
        provider='truelayer',
        environment=getattr(settings, 'TRUELAYER_ENV', 'sandbox'),
        country_code=country_code,
        institution_id=token_result.get('institution_id', ''),
        bank_name=token_result.get('institution_name') or 'TrueLayer Bank',
        account_mask=token_result.get('account_mask') or '0000',
        account_type=token_result.get('account_type') or 'savings',
        external_item_id=token_result.get('item_id', ''),
        external_account_id=token_result.get('external_account_id', ''),
        token_expires_at=(
            timezone.now() + timedelta(seconds=int(expires_in)) if expires_in else None
        ),
        status='active',
        is_simulated=False,
    )
    connection.set_tokens(
        token_result['access_token'],
        token_result.get('refresh_token', ''),
    )
    connection.save(update_fields=['encrypted_access_token', 'encrypted_refresh_token'])

    sync_log = None
    try:
        sync_log = sync_bank_connection(connection)
    except BankProviderError:
        pass
    return connection, sync_log


class TrueLayerCallbackView(APIView):
    permission_classes = (permissions.AllowAny,)

    def get(self, request):
        error_param = request.query_params.get('error')
        code = request.query_params.get('code')
        state_param = request.query_params.get('state')

        if error_param:
            return redirect(
                f"{settings.SPLITWISE_FRONTEND_REDIRECT_URI}?{urlencode({'bank_error': error_param})}"
            )

        if not code or not state_param:
            return Response(
                {'detail': 'Missing code or state parameter from TrueLayer callback.'},
                status=status.HTTP_400_BAD_REQUEST,
            )

        oauth_state = BankOAuthState.objects.select_related('user').filter(
            provider='truelayer',
            state=state_param,
            consumed_at__isnull=True,
            expires_at__gt=timezone.now(),
        ).first()
        if not oauth_state:
            return Response(
                {'detail': 'Invalid or expired TrueLayer OAuth state.'},
                status=status.HTTP_400_BAD_REQUEST,
            )

        oauth_state.consumed_at = timezone.now()
        oauth_state.save(update_fields=['consumed_at'])

        try:
            connection, _ = _complete_truelayer_exchange(
                oauth_state.user,
                code,
                oauth_state.country_code,
                oauth_state.redirect_uri,
            )
        except BankProviderError as exc:
            return redirect(
                f"{settings.SPLITWISE_FRONTEND_REDIRECT_URI}?{urlencode({'bank_error': exc.message})}"
            )

        if request.query_params.get('format') == 'json':
            return Response(BankConnectionSerializer(connection).data)

        return redirect(
            f"{settings.SPLITWISE_FRONTEND_REDIRECT_URI}?{urlencode({'bank_connected': 'truelayer'})}"
        )


class TrueLayerExchangeView(APIView):
    permission_classes = (permissions.IsAuthenticated,)

    def post(self, request):
        serializer = TrueLayerExchangeSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        code = serializer.validated_data['code']
        state_param = serializer.validated_data['state']

        oauth_state = BankOAuthState.objects.filter(
            user=request.user,
            provider='truelayer',
            state=state_param,
            consumed_at__isnull=True,
            expires_at__gt=timezone.now(),
        ).first()
        if not oauth_state:
            return Response(
                {'detail': 'Invalid or expired TrueLayer OAuth state.'},
                status=status.HTTP_400_BAD_REQUEST,
            )

        oauth_state.consumed_at = timezone.now()
        oauth_state.save(update_fields=['consumed_at'])

        try:
            connection, sync_log = _complete_truelayer_exchange(
                request.user,
                code,
                oauth_state.country_code,
                serializer.validated_data.get('redirect_uri') or oauth_state.redirect_uri,
            )
        except BankProviderError as exc:
            return Response({'detail': exc.message}, status=exc.status_code)

        return Response(
            {
                'connection': BankConnectionSerializer(connection).data,
                'initial_sync': BankSyncLogSerializer(sync_log).data if sync_log else None,
            },
            status=status.HTTP_201_CREATED,
        )


class BankConnectionListCreateView(generics.ListCreateAPIView):
    serializer_class = BankConnectionSerializer
    permission_classes = (permissions.IsAuthenticated,)

    def get_queryset(self):
        return BankConnection.objects.filter(user=self.request.user).prefetch_related('sync_logs')

    def perform_create(self, serializer):
        serializer.save(user=self.request.user, is_simulated=True, status='mock_linked')


class BankConnectionSyncView(APIView):
    permission_classes = (permissions.IsAuthenticated,)

    def post(self, request, pk):
        connection = BankConnection.objects.filter(id=pk, user=request.user).first()
        if not connection:
            raise NotFound('Bank connection not found.')

        try:
            log = sync_bank_connection(connection)
        except BankProviderError as exc:
            return Response(
                {
                    'detail': exc.message,
                    'reauth_required': exc.is_reauth_required,
                },
                status=exc.status_code,
            )

        return Response(
            {
                'connection': BankConnectionSerializer(connection).data,
                'sync_log': BankSyncLogSerializer(log).data,
            },
            status=status.HTTP_200_OK,
        )


class BankConnectionDisconnectView(APIView):
    permission_classes = (permissions.IsAuthenticated,)

    def post(self, request, pk):
        connection = BankConnection.objects.filter(id=pk, user=request.user).first()
        if not connection:
            raise NotFound('Bank connection not found.')

        result = disconnect_bank_connection(connection)
        return Response(
            {
                **result,
                'connection': BankConnectionSerializer(connection).data,
            },
            status=status.HTTP_200_OK,
        )


class BankWebhookView(APIView):
    permission_classes = (permissions.AllowAny,)

    def post(self, request, provider):
        raw_body = request._request.body
        payload = request.data if isinstance(request.data, dict) else {}
        try:
            result = process_bank_webhook(
                provider_code=provider,
                headers=dict(request.headers),
                raw_body=raw_body,
                payload=payload,
            )
        except BankProviderError as exc:
            return Response({'detail': exc.message}, status=exc.status_code)
        return Response(result, status=status.HTTP_200_OK)


class BankMockSyncView(APIView):
    permission_classes = (permissions.IsAuthenticated,)

    def post(self, request, pk):
        connection = BankConnection.objects.filter(id=pk, user=request.user).first()
        if not connection:
            raise NotFound('Bank connection not found.')
        if not connection.is_simulated and connection.provider in ('plaid', 'truelayer'):
            return Response(
                {'detail': 'Use /sync/ for live provider connections.'},
                status=status.HTTP_400_BAD_REQUEST,
            )

        imported = 0
        skipped = 0
        now = timezone.now()

        for sample in MOCK_BANK_FEED_SAMPLES:
            merchant, _ = resolve_or_create_merchant(
                sample['raw_merchant'],
                default_category=sample['category'],
            )
            ext_ref = f"{connection.id.hex[:8]}-{sample['external_reference']}"
            dedup_hash = compute_transaction_dedup_hash(
                user_id=request.user.id,
                merchant_name=merchant.name,
                amount=sample['amount'],
                occurred_at=now,
                payment_method=sample['payment_method'],
                external_reference=ext_ref,
            )
            if Transaction.objects.filter(user=request.user, dedup_hash=dedup_hash).exists():
                skipped += 1
                continue

            Transaction.objects.create(
                user=request.user,
                merchant=merchant,
                merchant_name=merchant.name,
                raw_merchant_descriptor=sample['raw_merchant'],
                amount=sample['amount'],
                currency='INR',
                occurred_at=now,
                payment_method=sample['payment_method'],
                category=sample['category'],
                detection_source=DetectionSourceChoices.BANK_SYNC,
                status=TransactionStatusChoices.POSTED,
                split_status=SplitStatusChoices.WAITING,
                notes=sample['notes'],
                external_reference=ext_ref,
                dedup_hash=dedup_hash,
            )
            imported += 1

        connection.last_synced_at = now
        connection.save(update_fields=['last_synced_at'])

        log = BankSyncLog.objects.create(
            connection=connection,
            transactions_imported=imported,
            duplicates_skipped=skipped,
            note='Simulated mock bank feed sync.',
        )
        return Response(
            {
                'connection_id': str(connection.id),
                'is_simulated': True,
                'sync_log': BankSyncLogSerializer(log).data,
            },
            status=status.HTTP_200_OK,
        )
