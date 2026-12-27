import secrets
from datetime import timedelta
from decimal import Decimal
from urllib.parse import urlencode
from django.conf import settings
from django.shortcuts import redirect
from django.utils import timezone
from rest_framework import generics, permissions, status
from rest_framework.exceptions import NotFound, ValidationError
from rest_framework.response import Response
from rest_framework.views import APIView
from accounts.models import SplitModeChoices
from transactions.models import Transaction
from .client import SplitwiseApiError, SplitwiseClient
from .models import (
    ExpenseConfirmation,
    ExpenseStatusChoices,
    Friend,
    SplitwiseConnection,
    SplitwiseGroup,
    SplitwiseOAuthState,
)
from .serializers import (
    ExpenseConfirmationSerializer,
    FriendSerializer,
    SplitConfirmSerializer,
    SplitPreviewSerializer,
    SplitwiseConnectionSerializer,
    SplitwiseGroupSerializer,
    SplitwiseOAuthExchangeSerializer,
    SplitwisePersonalTokenSerializer,
)
from .services import (
    calculate_equal_shares,
    clear_synced_splitwise_data,
    create_and_confirm_split,
    sync_splitwise_friends_and_groups,
    validate_split_participants,
)


def _complete_oauth_exchange(user, code: str, redirect_uri: str | None = None) -> SplitwiseConnection:
    client = SplitwiseClient()
    token_data = client.exchange_code_for_token(code=code, redirect_uri=redirect_uri)
    access_token = token_data['access_token']
    refresh_token = token_data.get('refresh_token', '')
    expires_in = token_data.get('expires_in')

    authed_client = SplitwiseClient(access_token=access_token)
    sw_user = authed_client.get_current_user()
    new_sw_uid = str(sw_user['id'])

    conn, _ = SplitwiseConnection.objects.get_or_create(user=user)
    if conn.splitwise_user_id and conn.splitwise_user_id != new_sw_uid:
        clear_synced_splitwise_data(user)
    conn.set_tokens(access_token, refresh_token)
    conn.status = 'connected'
    conn.splitwise_user_id = new_sw_uid
    conn.splitwise_email = (sw_user.get('email') or '').strip()
    full_name = f"{sw_user.get('first_name', '')} {sw_user.get('last_name', '')}".strip()
    conn.display_label = full_name or conn.splitwise_email or f"Splitwise #{sw_user['id']}"
    conn.token_type = token_data.get('token_type', 'Bearer')
    conn.token_expires_at = (
        timezone.now() + timedelta(seconds=int(expires_in)) if expires_in else None
    )
    conn.last_error = ''
    conn.is_simulated = False
    conn.save()
    return conn


class SplitwiseConnectionView(generics.RetrieveAPIView):
    serializer_class = SplitwiseConnectionSerializer
    permission_classes = (permissions.IsAuthenticated,)

    def get_object(self):
        conn, _ = SplitwiseConnection.objects.get_or_create(user=self.request.user)
        return conn


class SplitwiseOAuthAuthorizeView(APIView):
    permission_classes = (permissions.IsAuthenticated,)

    def get(self, request):
        redirect_uri = (
            request.query_params.get('redirect_uri') or settings.SPLITWISE_REDIRECT_URI
        )
        state_token = secrets.token_urlsafe(32)
        try:
            authorize_url = SplitwiseClient.build_authorize_url(
                state=state_token, redirect_uri=redirect_uri
            )
        except SplitwiseApiError as exc:
            return Response({'detail': exc.message}, status=exc.status_code)

        SplitwiseOAuthState.objects.create(
            user=request.user,
            state=state_token,
            redirect_uri=redirect_uri,
            expires_at=timezone.now() + timedelta(minutes=10),
        )
        return Response(
            {
                'authorize_url': authorize_url,
                'state': state_token,
                'redirect_uri': redirect_uri,
            }
        )


class SplitwiseOAuthCallbackView(APIView):
    """Browser OAuth2 callback from Splitwise (no JWT header; authenticated via signed state)."""

    permission_classes = (permissions.AllowAny,)

    def get(self, request):
        error_param = request.query_params.get('error')
        code = request.query_params.get('code')
        state_param = request.query_params.get('state')

        if error_param:
            return redirect(
                f"{settings.SPLITWISE_FRONTEND_REDIRECT_URI}?{urlencode({'splitwise_error': error_param})}"
            )

        if not code or not state_param:
            return Response(
                {'detail': 'Missing code or state parameter from Splitwise callback.'},
                status=status.HTTP_400_BAD_REQUEST,
            )

        oauth_state = SplitwiseOAuthState.objects.select_related('user').filter(
            state=state_param,
            consumed_at__isnull=True,
            expires_at__gt=timezone.now(),
        ).first()
        if not oauth_state:
            return Response(
                {'detail': 'Invalid or expired Splitwise OAuth state.'},
                status=status.HTTP_400_BAD_REQUEST,
            )

        oauth_state.consumed_at = timezone.now()
        oauth_state.save(update_fields=['consumed_at'])

        try:
            conn = _complete_oauth_exchange(
                oauth_state.user, code, redirect_uri=oauth_state.redirect_uri
            )
            sync_splitwise_friends_and_groups(oauth_state.user)
        except SplitwiseApiError as exc:
            return redirect(
                f"{settings.SPLITWISE_FRONTEND_REDIRECT_URI}?{urlencode({'splitwise_error': exc.message})}"
            )

        if request.query_params.get('format') == 'json':
            return Response(SplitwiseConnectionSerializer(conn).data)

        return redirect(
            f"{settings.SPLITWISE_FRONTEND_REDIRECT_URI}?{urlencode({'splitwise_connected': 'true'})}"
        )


class SplitwiseOAuthExchangeView(APIView):
    """Authenticated endpoint for mobile/web clients exchanging a redirect code + state."""

    permission_classes = (permissions.IsAuthenticated,)

    def post(self, request):
        serializer = SplitwiseOAuthExchangeSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        code = serializer.validated_data['code']
        state_param = serializer.validated_data['state']

        oauth_state = SplitwiseOAuthState.objects.filter(
            user=request.user,
            state=state_param,
            consumed_at__isnull=True,
            expires_at__gt=timezone.now(),
        ).first()
        if not oauth_state:
            return Response(
                {'detail': 'Invalid or expired OAuth state.'},
                status=status.HTTP_400_BAD_REQUEST,
            )

        oauth_state.consumed_at = timezone.now()
        oauth_state.save(update_fields=['consumed_at'])

        try:
            conn = _complete_oauth_exchange(
                request.user,
                code,
                redirect_uri=serializer.validated_data.get('redirect_uri') or oauth_state.redirect_uri,
            )
            sync_result = sync_splitwise_friends_and_groups(request.user)
        except SplitwiseApiError as exc:
            return Response({'detail': exc.message}, status=exc.status_code)

        return Response(
            {
                'connection': SplitwiseConnectionSerializer(conn).data,
                'sync': sync_result,
            }
        )


class SplitwisePersonalTokenConnectView(APIView):
    """
    Allows connecting with an official Splitwise Developer API key (verified live against
    Splitwise /get_current_user) when testing locally without a public OAuth callback URL.
    """

    permission_classes = (permissions.IsAuthenticated,)

    def post(self, request):
        serializer = SplitwisePersonalTokenSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        api_key = serializer.validated_data['api_key'].strip()

        client = SplitwiseClient(access_token=api_key)
        try:
            sw_user = client.get_current_user()
            new_sw_uid = str(sw_user['id'])
            conn, _ = SplitwiseConnection.objects.get_or_create(user=request.user)
            if conn.splitwise_user_id and conn.splitwise_user_id != new_sw_uid:
                clear_synced_splitwise_data(request.user)
            conn.set_tokens(api_key)
            conn.status = 'connected'
            conn.splitwise_user_id = new_sw_uid
            conn.splitwise_email = (sw_user.get('email') or '').strip()
            full_name = f"{sw_user.get('first_name', '')} {sw_user.get('last_name', '')}".strip()
            conn.display_label = full_name or conn.splitwise_email or f"Splitwise #{sw_user['id']}"
            conn.token_type = 'Bearer'
            conn.token_expires_at = None
            conn.last_error = ''
            conn.is_simulated = False
            conn.save()
            sync_result = sync_splitwise_friends_and_groups(request.user)
        except SplitwiseApiError as exc:
            return Response({'detail': exc.message}, status=exc.status_code)

        return Response(
            {
                'connection': SplitwiseConnectionSerializer(conn).data,
                'sync': sync_result,
            },
            status=status.HTTP_200_OK,
        )


class SplitwiseDisconnectView(APIView):
    permission_classes = (permissions.IsAuthenticated,)

    def post(self, request):
        clear_synced_splitwise_data(request.user)
        conn, _ = SplitwiseConnection.objects.get_or_create(user=request.user)
        conn.clear_tokens()
        conn.status = 'not_connected'
        conn.splitwise_user_id = ''
        conn.splitwise_email = ''
        conn.display_label = 'Splitwise Account'
        conn.last_error = ''
        conn.is_simulated = False
        conn.save()
        return Response(SplitwiseConnectionSerializer(conn).data, status=status.HTTP_200_OK)


class SplitwiseSyncView(APIView):
    permission_classes = (permissions.IsAuthenticated,)

    def post(self, request):
        try:
            sync_result = sync_splitwise_friends_and_groups(request.user)
        except SplitwiseApiError as exc:
            return Response(
                {
                    'detail': exc.message,
                    'splitwise_auth_expired': exc.is_auth_expired,
                },
                status=exc.status_code,
            )
        conn = SplitwiseConnection.objects.get(user=request.user)
        return Response(
            {
                'connection': SplitwiseConnectionSerializer(conn).data,
                **sync_result,
            }
        )


class FriendListCreateView(generics.ListCreateAPIView):
    serializer_class = FriendSerializer
    permission_classes = (permissions.IsAuthenticated,)
    search_fields = ('name', 'email', 'phone')
    filterset_fields = ('splitwise_status',)

    def get_queryset(self):
        return Friend.objects.filter(user=self.request.user)

    def list(self, request, *args, **kwargs):
        if request.query_params.get('sync') == '1':
            try:
                sync_splitwise_friends_and_groups(request.user)
            except SplitwiseApiError as exc:
                return Response(
                    {
                        'detail': exc.message,
                        'splitwise_auth_expired': exc.is_auth_expired,
                    },
                    status=exc.status_code,
                )
        return super().list(request, *args, **kwargs)

    def perform_create(self, serializer):
        serializer.save(user=self.request.user)


class FriendDetailView(generics.RetrieveUpdateDestroyAPIView):
    serializer_class = FriendSerializer
    permission_classes = (permissions.IsAuthenticated,)

    def get_queryset(self):
        return Friend.objects.filter(user=self.request.user)

    def retrieve(self, request, *args, **kwargs):
        friend = self.get_object()
        data = self.get_serializer(friend).data
        shared_confirmations = (
            ExpenseConfirmation.objects.filter(
                user=request.user,
                participants__friend=friend,
                expense_status__in=[
                    ExpenseStatusChoices.SYNCED,
                    ExpenseStatusChoices.CONFIRMED,
                    ExpenseStatusChoices.SIMULATED_SYNCED,
                ],
            )
            .select_related('transaction', 'group')
            .prefetch_related('participants', 'status_logs')
            .distinct()
        )
        data['shared_expenses'] = ExpenseConfirmationSerializer(
            shared_confirmations, many=True
        ).data
        return Response(data)


class SplitwiseGroupListCreateView(generics.ListCreateAPIView):
    serializer_class = SplitwiseGroupSerializer
    permission_classes = (permissions.IsAuthenticated,)
    search_fields = ('name',)

    def get_queryset(self):
        return (
            SplitwiseGroup.objects.filter(user=self.request.user)
            .prefetch_related('friend_mappings__friend')
        )

    def list(self, request, *args, **kwargs):
        if request.query_params.get('sync') == '1':
            try:
                sync_splitwise_friends_and_groups(request.user)
            except SplitwiseApiError as exc:
                return Response(
                    {
                        'detail': exc.message,
                        'splitwise_auth_expired': exc.is_auth_expired,
                    },
                    status=exc.status_code,
                )
        return super().list(request, *args, **kwargs)


class SplitPreviewView(APIView):
    permission_classes = (permissions.IsAuthenticated,)

    def post(self, request):
        serializer = SplitPreviewSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        payload = serializer.validated_data

        tx = Transaction.objects.filter(
            id=payload['transaction_id'],
            user=request.user,
        ).first()
        if not tx:
            raise NotFound('Transaction not found.')

        participants = []
        if payload['include_self']:
            self_entry = next(
                (p for p in payload['participants'] if p.get('is_self')),
                None,
            )
            profile_name = (
                getattr(getattr(request.user, 'profile', None), 'full_name', '')
                or request.user.email
            )
            participants.append(
                {
                    'participant_id': 'self',
                    'is_self': True,
                    'participant_name': f'{profile_name} (You)',
                    'share_amount': (
                        self_entry.get('share_amount', Decimal('0.00'))
                        if self_entry
                        else Decimal('0.00')
                    ),
                }
            )

        friend_entries = [p for p in payload['participants'] if not p.get('is_self')]
        friend_ids = [p['friend_id'] for p in friend_entries if p.get('friend_id')]
        friends_map = {
            str(f.id): f
            for f in Friend.objects.filter(user=request.user, id__in=friend_ids)
        }
        for entry in friend_entries:
            fid = str(entry.get('friend_id', ''))
            friend = friends_map.get(fid)
            if not friend:
                raise ValidationError(f'Friend "{fid}" not found.')
            participants.append(
                {
                    'participant_id': str(friend.id),
                    'is_self': False,
                    'participant_name': friend.name,
                    'share_amount': entry.get('share_amount', Decimal('0.00')),
                }
            )

        if payload['split_mode'] == SplitModeChoices.EQUAL:
            participants = calculate_equal_shares(tx.amount, participants)

        allocated = validate_split_participants(tx.amount, participants)
        return Response(
            {
                'is_valid': True,
                'transaction_id': str(tx.id),
                'total_amount': str(tx.amount),
                'allocated_total': str(allocated),
                'split_mode': payload['split_mode'],
                'participants': [
                    {
                        'participant_id': p['participant_id'],
                        'is_self': p['is_self'],
                        'participant_name': p['participant_name'],
                        'share_amount': str(p['share_amount']),
                    }
                    for p in participants
                ],
                'is_simulated': False,
            }
        )


class ExpenseConfirmationListCreateView(generics.ListCreateAPIView):
    serializer_class = ExpenseConfirmationSerializer
    permission_classes = (permissions.IsAuthenticated,)
    filterset_fields = ('expense_status', 'split_mode', 'is_simulated')

    def get_queryset(self):
        return (
            ExpenseConfirmation.objects.filter(user=self.request.user)
            .select_related('transaction', 'group')
            .prefetch_related('participants', 'status_logs')
        )

    def create(self, request, *args, **kwargs):
        serializer = SplitConfirmSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        payload = serializer.validated_data

        tx = Transaction.objects.filter(
            id=payload['transaction_id'],
            user=request.user,
        ).first()
        if not tx:
            raise NotFound('Transaction not found.')

        group = None
        if payload.get('group_id'):
            group = SplitwiseGroup.objects.filter(
                id=payload['group_id'],
                user=request.user,
            ).first()
            if not group:
                raise NotFound('Splitwise group not found.')

        idempotency_key = (
            request.headers.get('Idempotency-Key')
            or payload.get('idempotency_key')
        )

        try:
            confirmation = create_and_confirm_split(
                user=request.user,
                tx=tx,
                group=group,
                split_mode=payload['split_mode'],
                include_self=payload['include_self'],
                participants_payload=payload['participants'],
                explicit_confirmation=payload['explicit_confirmation'],
                idempotency_key=idempotency_key,
                note=payload.get('note', ''),
            )
        except SplitwiseApiError as exc:
            return Response(
                {
                    'detail': exc.message,
                    'splitwise_auth_expired': exc.is_auth_expired,
                    'raw_errors': exc.raw_errors,
                },
                status=exc.status_code,
            )

        return Response(
            ExpenseConfirmationSerializer(confirmation).data,
            status=status.HTTP_201_CREATED,
        )
