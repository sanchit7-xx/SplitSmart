from datetime import datetime
from decimal import Decimal, InvalidOperation, ROUND_DOWN
from django.db import transaction as db_transaction
from django.utils import timezone
from rest_framework import status as http_status
from rest_framework.exceptions import APIException, ValidationError
from accounts.models import CurrencyChoices, SplitModeChoices
from merchants.models import CategoryChoices
from merchants.services import resolve_or_create_merchant
from suggestions.services import record_merchant_split_selection
from transactions.models import (
    DetectionSourceChoices,
    SplitStatusChoices,
    Transaction,
    TransactionStatusChoices,
    compute_transaction_dedup_hash,
)
from .client import SplitwiseApiError, SplitwiseClient
from .models import (
    ExpenseConfirmation,
    ExpenseConfirmationParticipant,
    ExpenseStatusChoices,
    ExpenseStatusLog,
    Friend,
    FriendGroupMapping,
    GroupTypeChoices,
    SplitwiseConnection,
    SplitwiseFriendStatusChoices,
    SplitwiseGroup,
)

AVATAR_COLORS = ['#0EA5E9', '#8B5CF6', '#F97316', '#EC4899', '#10B981', '#6366F1']


class DuplicateSplitwiseExpenseError(APIException):
    status_code = http_status.HTTP_409_CONFLICT
    default_detail = 'A Splitwise expense has already been created for this transaction.'
    default_code = 'duplicate_splitwise_expense'


def calculate_equal_shares(
    total_amount: Decimal,
    participants: list[dict],
) -> list[dict]:
    """Split total_amount equally to exact 0.01 precision, assigning remainder to first participants."""
    if not participants:
        return []
    total_paise = int((Decimal(total_amount) * 100).quantize(Decimal('1')))
    count = len(participants)
    base_paise = total_paise // count
    remainder = total_paise - (base_paise * count)

    result = []
    for idx, p in enumerate(participants):
        share_paise = base_paise + (1 if idx < remainder else 0)
        share_dec = (Decimal(share_paise) / Decimal(100)).quantize(
            Decimal('0.01'), rounding=ROUND_DOWN
        )
        result.append({**p, 'share_amount': share_dec})
    return result


def validate_split_participants(
    total_amount: Decimal,
    participants: list[dict],
) -> Decimal:
    friend_count = sum(1 for p in participants if not p.get('is_self', False))
    if friend_count == 0:
        raise ValidationError('Select at least one friend to split this expense.')

    allocated_total = Decimal('0.00')
    for p in participants:
        share = Decimal(str(p['share_amount'])).quantize(Decimal('0.01'))
        if share < Decimal('0.00'):
            raise ValidationError('Individual share amounts cannot be negative.')
        allocated_total += share

    diff = abs(Decimal(total_amount).quantize(Decimal('0.01')) - allocated_total)
    if diff > Decimal('0.01'):
        raise ValidationError(
            f'Sum of participant shares ({allocated_total}) must equal transaction total ({total_amount}).'
        )
    return allocated_total


def get_authenticated_splitwise_client(user) -> tuple[SplitwiseConnection, SplitwiseClient]:
    conn, _ = SplitwiseConnection.objects.get_or_create(user=user)
    if not conn.has_valid_token:
        raise SplitwiseApiError(
            'Splitwise account is not connected or authorization expired. Please connect Splitwise first.',
            status_code=401,
            is_auth_expired=True,
        )
    try:
        token = conn.get_access_token()
    except ValueError as exc:
        conn.status = 'expired'
        conn.last_error = str(exc)
        conn.save(update_fields=['status', 'last_error', 'updated_at'])
        raise SplitwiseApiError(
            'Stored Splitwise authorization is invalid. Please reconnect your Splitwise account.',
            status_code=401,
            is_auth_expired=True,
        ) from exc
    return conn, SplitwiseClient(access_token=token)


def _extract_balance_for_currency(balances: list[dict], preferred_currency: str = 'INR') -> Decimal:
    if not isinstance(balances, list) or not balances:
        return Decimal('0.00')
    preferred = next(
        (
            b
            for b in balances
            if str(b.get('currency_code', '')).upper() == preferred_currency.upper()
        ),
        None,
    )
    if not preferred:
        return Decimal('0.00')
    try:
        return Decimal(str(preferred.get('amount', '0.00'))).quantize(Decimal('0.01'))
    except Exception:
        return Decimal('0.00')


def _map_splitwise_group_type(raw_type: str | None) -> str:
    val = (raw_type or '').lower()
    if val in ('home', 'apartment', 'house'):
        return GroupTypeChoices.HOME
    if val == 'trip':
        return GroupTypeChoices.TRIP
    if val == 'office':
        return GroupTypeChoices.OFFICE
    return GroupTypeChoices.FRIENDS


def _map_splitwise_category(raw_cat: dict | None) -> str:
    name = (raw_cat.get('name') if isinstance(raw_cat, dict) else '') or ''
    lower = name.lower()
    if any(k in lower for k in ('grocer', 'supermarket')):
        return CategoryChoices.GROCERY
    if any(k in lower for k in ('food', 'dining', 'restaurant', 'drink', 'coffee', 'liquor')):
        return CategoryChoices.FOOD
    if any(k in lower for k in ('travel', 'transport', 'taxi', 'flight', 'bus', 'train', 'gas', 'fuel', 'hotel', 'car')):
        return CategoryChoices.TRAVEL
    if any(k in lower for k in ('rent', 'mortgage', 'household')):
        return CategoryChoices.RENT
    if any(k in lower for k in ('utilit', 'electric', 'water', 'internet', 'phone', 'heat', 'trash', 'tv')):
        return CategoryChoices.UTILITIES
    if any(k in lower for k in ('movie', 'entertain', 'music', 'game', 'sport')):
        return CategoryChoices.ENTERTAINMENT
    if any(k in lower for k in ('shop', 'cloth', 'gift', 'general', 'electronics')):
        return CategoryChoices.SHOPPING
    return CategoryChoices.OTHERS


def _parse_splitwise_dt(raw_dt: str | None):
    if not raw_dt:
        return timezone.now()
    try:
        parsed = datetime.fromisoformat(raw_dt.replace('Z', '+00:00'))
        if timezone.is_naive(parsed):
            parsed = timezone.make_aware(parsed, timezone.get_current_timezone())
        return parsed
    except ValueError:
        return timezone.now()


@db_transaction.atomic
def clear_synced_splitwise_data(user) -> dict:
    """
    Remove Splitwise-synced friends, groups, and imported expense history for this user
    so disconnecting or switching Splitwise accounts never mixes data between accounts.
    Preserves manual, bank-synced, and notification-detected transactions.
    """
    txs_qs = Transaction.objects.filter(
        user=user,
        external_reference__startswith='splitwise:',
    )
    txs_deleted = txs_qs.count()
    txs_qs.delete()

    groups_qs = SplitwiseGroup.objects.filter(user=user).exclude(splitwise_group_id='')
    groups_deleted = groups_qs.count()
    groups_qs.delete()

    friends_qs = Friend.objects.filter(user=user).exclude(splitwise_friend_id='')
    friends_deleted = friends_qs.count()
    friends_qs.delete()

    return {
        'friends_deleted': friends_deleted,
        'groups_deleted': groups_deleted,
        'expenses_deleted': txs_deleted,
    }


def sync_splitwise_friends_and_groups(user) -> dict:
    conn, client = get_authenticated_splitwise_client(user)
    preferred_currency = getattr(getattr(user, 'profile', None), 'default_currency', 'INR')

    try:
        sw_friends = client.get_friends()
        sw_groups = client.get_groups()
        sw_expenses = client.get_expenses(limit=100)
    except SplitwiseApiError as exc:
        if exc.is_auth_expired:
            conn.status = 'expired'
        conn.last_error = exc.message
        conn.save(update_fields=['status', 'last_error', 'updated_at'])
        raise

    now = timezone.now()
    friends_by_sw_id: dict[str, Friend] = {}
    groups_by_sw_id: dict[str, SplitwiseGroup] = {}
    friends_synced = 0
    groups_synced = 0
    expenses_synced = 0

    with db_transaction.atomic():
        for idx, item in enumerate(sw_friends):
            sw_id = str(item.get('id', '')).strip()
            if not sw_id:
                continue
            first = (item.get('first_name') or '').strip()
            last = (item.get('last_name') or '').strip()
            full_name = f'{first} {last}'.strip() or item.get('email') or f'Splitwise User {sw_id}'
            email = (item.get('email') or '').strip()
            net_bal = _extract_balance_for_currency(item.get('balance', []), preferred_currency)

            friend = Friend.objects.filter(user=user, splitwise_friend_id=sw_id).first()
            if not friend and email:
                friend = Friend.objects.filter(user=user, email__iexact=email).first()

            if friend:
                friend.name = full_name
                if email:
                    friend.email = email
                friend.splitwise_friend_id = sw_id
                friend.splitwise_status = SplitwiseFriendStatusChoices.CONNECTED
                friend.net_balance = net_bal
                friend.save(
                    update_fields=[
                        'name',
                        'email',
                        'splitwise_friend_id',
                        'splitwise_status',
                        'net_balance',
                    ]
                )
            else:
                friend = Friend.objects.create(
                    user=user,
                    name=full_name,
                    email=email,
                    avatar_color=AVATAR_COLORS[idx % len(AVATAR_COLORS)],
                    splitwise_friend_id=sw_id,
                    splitwise_status=SplitwiseFriendStatusChoices.CONNECTED,
                    net_balance=net_bal,
                    last_activity_at=now,
                )
            friends_by_sw_id[sw_id] = friend
            friends_synced += 1

        for g_item in sw_groups:
            sw_gid = str(g_item.get('id', '')).strip()
            if not sw_gid or sw_gid == '0':
                continue
            g_name = (g_item.get('name') or '').strip() or f'Group {sw_gid}'
            g_type = _map_splitwise_group_type(g_item.get('group_type'))

            group = SplitwiseGroup.objects.filter(user=user, splitwise_group_id=sw_gid).first()
            if group:
                group.name = g_name
                group.group_type = g_type
                group.save(update_fields=['name', 'group_type'])
            else:
                group = SplitwiseGroup.objects.create(
                    user=user,
                    name=g_name,
                    group_type=g_type,
                    splitwise_group_id=sw_gid,
                )

            members = g_item.get('members', [])
            if isinstance(members, list):
                active_member_friends = []
                for m_idx, member in enumerate(members):
                    m_sw_id = str(member.get('id', '')).strip()
                    if not m_sw_id or m_sw_id == conn.splitwise_user_id:
                        continue
                    friend = friends_by_sw_id.get(m_sw_id) or Friend.objects.filter(
                        user=user, splitwise_friend_id=m_sw_id
                    ).first()
                    if not friend:
                        m_first = (member.get('first_name') or '').strip()
                        m_last = (member.get('last_name') or '').strip()
                        m_name = f'{m_first} {m_last}'.strip() or f'Splitwise Member {m_sw_id}'
                        friend = Friend.objects.create(
                            user=user,
                            name=m_name,
                            email=(member.get('email') or '').strip(),
                            avatar_color=AVATAR_COLORS[m_idx % len(AVATAR_COLORS)],
                            splitwise_friend_id=m_sw_id,
                            splitwise_status=SplitwiseFriendStatusChoices.CONNECTED,
                            last_activity_at=now,
                        )
                        friends_by_sw_id[m_sw_id] = friend
                    FriendGroupMapping.objects.get_or_create(
                        group=group,
                        friend=friend,
                        defaults={'external_member_id': m_sw_id},
                    )
                    active_member_friends.append(friend.id)
                FriendGroupMapping.objects.filter(group=group).exclude(
                    friend_id__in=active_member_friends
                ).delete()

            groups_by_sw_id[sw_gid] = group
            groups_synced += 1

        # Sync real Splitwise expense history into SplitSmart (skip deleted / already imported)
        valid_currencies = {c[0] for c in CurrencyChoices.choices}
        for exp in sw_expenses:
            if not isinstance(exp, dict):
                continue
            if exp.get('deleted_at'):
                continue
            sw_exp_id = str(exp.get('id', '')).strip()
            if not sw_exp_id:
                continue
            ext_ref = f'splitwise:{sw_exp_id}'
            if (
                ExpenseConfirmation.objects.filter(
                    user=user, external_splitwise_expense_id=sw_exp_id
                ).exists()
                or Transaction.objects.filter(user=user, external_reference=ext_ref).exists()
            ):
                continue

            try:
                cost = Decimal(str(exp.get('cost', '0'))).quantize(Decimal('0.01'))
            except (InvalidOperation, ValueError):
                continue
            if cost <= Decimal('0.00'):
                continue

            description = (exp.get('description') or '').strip() or 'Splitwise Expense'
            is_payment = bool(exp.get('payment'))
            exp_currency = str(exp.get('currency_code') or preferred_currency).upper()
            if exp_currency not in valid_currencies:
                exp_currency = preferred_currency if preferred_currency in valid_currencies else CurrencyChoices.INR
            occurred_at = _parse_splitwise_dt(exp.get('date') or exp.get('created_at'))
            category = _map_splitwise_category(exp.get('category'))
            raw_gid = str(exp.get('group_id') or '').strip()
            group = groups_by_sw_id.get(raw_gid) if raw_gid and raw_gid != '0' else None

            merchant, _ = resolve_or_create_merchant(description, default_category=category)
            dedup_hash = compute_transaction_dedup_hash(
                user_id=user.id,
                merchant_name=merchant.name,
                amount=cost,
                occurred_at=occurred_at,
                payment_method='UPI',
                external_reference=ext_ref,
            )
            if Transaction.objects.filter(user=user, dedup_hash=dedup_hash).exists():
                continue

            tx = Transaction.objects.create(
                user=user,
                merchant=merchant,
                merchant_name=description[:150],
                raw_merchant_descriptor=description[:200],
                amount=cost,
                currency=exp_currency,
                occurred_at=occurred_at,
                payment_method='UPI',
                category=category,
                detection_source=DetectionSourceChoices.IMPORT,
                status=TransactionStatusChoices.POSTED,
                split_status=SplitStatusChoices.PERSONAL if is_payment else SplitStatusChoices.SPLIT,
                notes=(exp.get('details') or ('Splitwise settlement payment' if is_payment else 'Synced from Splitwise history')).strip(),
                external_reference=ext_ref,
                dedup_hash=dedup_hash,
            )

            users_list = exp.get('users') if isinstance(exp.get('users'), list) else []
            if not is_payment and users_list:
                conf = ExpenseConfirmation.objects.create(
                    user=user,
                    transaction=tx,
                    group=group,
                    split_mode=SplitModeChoices.CUSTOM,
                    include_self=any(
                        str(u.get('user_id', '')) == conn.splitwise_user_id for u in users_list
                    ),
                    total_amount=cost,
                    expense_status=ExpenseStatusChoices.SYNCED,
                    explicit_confirmation=True,
                    external_splitwise_expense_id=sw_exp_id,
                    is_simulated=False,
                    note='Imported from Splitwise history',
                    confirmed_at=occurred_at,
                )
                for u in users_list:
                    u_sw_id = str(u.get('user_id', '')).strip()
                    u_obj = u.get('user') if isinstance(u.get('user'), dict) else {}
                    is_self = u_sw_id == conn.splitwise_user_id
                    try:
                        owed = Decimal(str(u.get('owed_share', '0.00'))).quantize(Decimal('0.01'))
                    except (InvalidOperation, ValueError):
                        owed = Decimal('0.00')
                    friend_obj = None if is_self else friends_by_sw_id.get(u_sw_id)
                    if is_self:
                        u_name = f"{getattr(getattr(user, 'profile', None), 'full_name', '') or user.email} (You)"
                    elif friend_obj:
                        u_name = friend_obj.name
                    else:
                        f_n = (u_obj.get('first_name') or '').strip()
                        l_n = (u_obj.get('last_name') or '').strip()
                        u_name = f'{f_n} {l_n}'.strip() or f'Splitwise User {u_sw_id}'
                    ExpenseConfirmationParticipant.objects.create(
                        confirmation=conf,
                        friend=friend_obj,
                        is_self=is_self,
                        participant_name=u_name[:120],
                        share_amount=owed,
                    )

            expenses_synced += 1

        conn.last_synced_at = now
        conn.last_error = ''
        conn.save(update_fields=['last_synced_at', 'last_error', 'updated_at'])

    return {
        'friends_synced': friends_synced,
        'groups_synced': groups_synced,
        'expenses_synced': expenses_synced,
    }


def _resolve_participants(
    *,
    user,
    tx: Transaction,
    split_mode: str,
    include_self: bool,
    participants_payload: list[dict],
) -> tuple[list[dict], list[Friend]]:
    resolved_participants = []
    selected_friends: list[Friend] = []

    if include_self:
        self_entry = next((p for p in participants_payload if p.get('is_self')), None)
        profile_name = getattr(getattr(user, 'profile', None), 'full_name', '') or user.email
        resolved_participants.append(
            {
                'is_self': True,
                'friend': None,
                'participant_name': f'{profile_name} (You)',
                'share_amount': (
                    Decimal(str(self_entry['share_amount'])).quantize(Decimal('0.01'))
                    if self_entry and 'share_amount' in self_entry
                    else Decimal('0.00')
                ),
            }
        )

    friend_entries = [p for p in participants_payload if not p.get('is_self')]
    friend_ids = [p['friend_id'] for p in friend_entries if p.get('friend_id')]
    friends_by_id = {
        str(f.id): f for f in Friend.objects.filter(user=user, id__in=friend_ids)
    }

    for entry in friend_entries:
        fid = str(entry.get('friend_id', ''))
        friend = friends_by_id.get(fid)
        if not friend:
            raise ValidationError(f'Friend "{fid}" not found in your contacts.')
        selected_friends.append(friend)
        resolved_participants.append(
            {
                'is_self': False,
                'friend': friend,
                'participant_name': friend.name,
                'share_amount': (
                    Decimal(str(entry['share_amount'])).quantize(Decimal('0.01'))
                    if 'share_amount' in entry
                    else Decimal('0.00')
                ),
            }
        )

    if split_mode == SplitModeChoices.EQUAL:
        resolved_participants = calculate_equal_shares(tx.amount, resolved_participants)

    validate_split_participants(tx.amount, resolved_participants)
    return resolved_participants, selected_friends


def create_and_confirm_split(
    *,
    user,
    tx: Transaction,
    group: SplitwiseGroup | None,
    split_mode: str,
    include_self: bool,
    participants_payload: list[dict],
    explicit_confirmation: bool,
    idempotency_key: str | None = None,
    note: str = '',
) -> ExpenseConfirmation:
    """
    Create a real expense on the official Splitwise API after explicit user confirmation.
    Enforces idempotency, share validation, Splitwise token security, and failure logging.
    """
    if not explicit_confirmation:
        raise ValidationError(
            'Explicit user confirmation is required before creating a Splitwise expense.'
        )

    if tx.status in (TransactionStatusChoices.FAILED, TransactionStatusChoices.REVERSED):
        raise ValidationError(
            f'Cannot split a transaction with payment status "{tx.status}".'
        )

    cleaned_idem = (idempotency_key or '').strip() or None
    if cleaned_idem:
        existing_idem = (
            ExpenseConfirmation.objects.filter(user=user, idempotency_key=cleaned_idem)
            .select_related('transaction', 'group')
            .prefetch_related('participants', 'status_logs')
            .first()
        )
        if existing_idem and existing_idem.expense_status == ExpenseStatusChoices.SYNCED:
            return existing_idem
        if existing_idem and existing_idem.expense_status == ExpenseStatusChoices.PENDING_CONFIRMATION:
            raise DuplicateSplitwiseExpenseError(
                'This expense creation request is already in progress.'
            )

    already_synced = ExpenseConfirmation.objects.filter(
        user=user,
        transaction=tx,
        expense_status=ExpenseStatusChoices.SYNCED,
    ).first()
    if already_synced:
        raise DuplicateSplitwiseExpenseError(
            f'Expense already synced to Splitwise (Expense #{already_synced.external_splitwise_expense_id}).'
        )

    resolved_participants, selected_friends = _resolve_participants(
        user=user,
        tx=tx,
        split_mode=split_mode,
        include_self=include_self,
        participants_payload=participants_payload,
    )

    conn, client = get_authenticated_splitwise_client(user)
    if not conn.splitwise_user_id:
        raise SplitwiseApiError(
            'Splitwise user ID is missing. Please reconnect Splitwise.',
            status_code=401,
            is_auth_expired=True,
        )

    unlinked = [f.name for f in selected_friends if not f.splitwise_friend_id]
    if unlinked:
        raise ValidationError(
            f'These friends are not linked to Splitwise yet ({", ".join(unlinked)}). '
            'Sync your Splitwise friends first.'
        )

    if group and not group.splitwise_group_id:
        raise ValidationError(
            f'Group "{group.name}" is missing a Splitwise group ID. Sync your Splitwise groups first.'
        )

    # Persist pending confirmation first so failures and status logs survive rollback-free.
    with db_transaction.atomic():
        confirmation = ExpenseConfirmation.objects.create(
            user=user,
            transaction=tx,
            group=group,
            split_mode=split_mode,
            include_self=include_self,
            total_amount=tx.amount,
            expense_status=ExpenseStatusChoices.PENDING_CONFIRMATION,
            explicit_confirmation=True,
            idempotency_key=cleaned_idem,
            is_simulated=False,
            note=note,
        )
        for item in resolved_participants:
            ExpenseConfirmationParticipant.objects.create(
                confirmation=confirmation,
                friend=item['friend'],
                is_self=item['is_self'],
                participant_name=item['participant_name'],
                share_amount=item['share_amount'],
            )
        ExpenseStatusLog.objects.create(
            confirmation=confirmation,
            from_status='',
            to_status=ExpenseStatusChoices.PENDING_CONFIRMATION,
            message='Explicit user confirmation received; calling Splitwise API.',
        )

    # Build Splitwise users__i__* share array
    self_item = next((p for p in resolved_participants if p['is_self']), None)
    self_owed = self_item['share_amount'] if self_item else Decimal('0.00')
    sw_shares = [
        {
            'splitwise_user_id': conn.splitwise_user_id,
            'paid_share': tx.amount,
            'owed_share': self_owed,
        }
    ]
    for item in resolved_participants:
        if not item['is_self'] and item['friend']:
            sw_shares.append(
                {
                    'splitwise_user_id': item['friend'].splitwise_friend_id,
                    'paid_share': Decimal('0.00'),
                    'owed_share': item['share_amount'],
                }
            )

    try:
        created_expense = client.create_expense(
            cost=tx.amount,
            description=tx.merchant_name,
            currency_code=tx.currency,
            date_iso=tx.occurred_at.isoformat(),
            group_id=group.splitwise_group_id if group else None,
            payer_splitwise_user_id=conn.splitwise_user_id,
            shares=sw_shares,
            details=note or tx.notes or '',
        )
    except SplitwiseApiError as exc:
        confirmation.expense_status = ExpenseStatusChoices.FAILED
        confirmation.error_message = exc.message
        confirmation.save(update_fields=['expense_status', 'error_message', 'updated_at'])
        ExpenseStatusLog.objects.create(
            confirmation=confirmation,
            from_status=ExpenseStatusChoices.PENDING_CONFIRMATION,
            to_status=ExpenseStatusChoices.FAILED,
            message=exc.message[:255],
        )
        if exc.is_auth_expired:
            conn.status = 'expired'
            conn.last_error = exc.message
            conn.save(update_fields=['status', 'last_error', 'updated_at'])
        raise

    now = timezone.now()
    sw_expense_id = str(created_expense['id'])

    with db_transaction.atomic():
        confirmation.expense_status = ExpenseStatusChoices.SYNCED
        confirmation.external_splitwise_expense_id = sw_expense_id
        confirmation.confirmed_at = now
        confirmation.error_message = ''
        confirmation.save(
            update_fields=[
                'expense_status',
                'external_splitwise_expense_id',
                'confirmed_at',
                'error_message',
                'updated_at',
            ]
        )

        ExpenseStatusLog.objects.create(
            confirmation=confirmation,
            from_status=ExpenseStatusChoices.PENDING_CONFIRMATION,
            to_status=ExpenseStatusChoices.CONFIRMED,
            message='Splitwise accepted expense payload.',
        )
        ExpenseStatusLog.objects.create(
            confirmation=confirmation,
            from_status=ExpenseStatusChoices.CONFIRMED,
            to_status=ExpenseStatusChoices.SYNCED,
            message=f'Created Splitwise expense #{sw_expense_id}.',
        )

        for item in resolved_participants:
            if not item['is_self'] and item['friend']:
                friend_obj = item['friend']
                friend_obj.net_balance += item['share_amount']
                friend_obj.last_activity_at = now
                friend_obj.save(update_fields=['net_balance', 'last_activity_at'])

        tx.split_status = SplitStatusChoices.SPLIT
        tx.save(update_fields=['split_status', 'updated_at'])

        merchant = tx.merchant
        if not merchant:
            merchant, _ = resolve_or_create_merchant(
                tx.merchant_name, default_category=tx.category
            )
            tx.merchant = merchant
            tx.save(update_fields=['merchant', 'updated_at'])

        record_merchant_split_selection(
            user=user,
            merchant=merchant,
            selected_friends=selected_friends,
            group=group,
            split_mode=split_mode,
            selected_at=now,
        )

    return confirmation


@db_transaction.atomic
def seed_local_demo_split(
    *,
    user,
    tx: Transaction,
    group: SplitwiseGroup | None,
    split_mode: str,
    include_self: bool,
    participants_payload: list[dict],
    note: str = '',
) -> ExpenseConfirmation:
    """Used strictly by the local seed_demo_data command for offline demo fixtures."""
    resolved_participants, selected_friends = _resolve_participants(
        user=user,
        tx=tx,
        split_mode=split_mode,
        include_self=include_self,
        participants_payload=participants_payload,
    )
    now = timezone.now()
    confirmation = ExpenseConfirmation.objects.create(
        user=user,
        transaction=tx,
        group=group,
        split_mode=split_mode,
        include_self=include_self,
        total_amount=tx.amount,
        expense_status=ExpenseStatusChoices.SIMULATED_SYNCED,
        explicit_confirmation=True,
        is_simulated=True,
        external_splitwise_expense_id=f'demo_{tx.id.hex[:8]}',
        note=note,
        confirmed_at=now,
    )
    for item in resolved_participants:
        ExpenseConfirmationParticipant.objects.create(
            confirmation=confirmation,
            friend=item['friend'],
            is_self=item['is_self'],
            participant_name=item['participant_name'],
            share_amount=item['share_amount'],
        )
        if not item['is_self'] and item['friend']:
            friend_obj = item['friend']
            friend_obj.net_balance += item['share_amount']
            friend_obj.last_activity_at = now
            friend_obj.save(update_fields=['net_balance', 'last_activity_at'])

    tx.split_status = SplitStatusChoices.SPLIT
    tx.save(update_fields=['split_status', 'updated_at'])

    merchant = tx.merchant
    if not merchant:
        merchant, _ = resolve_or_create_merchant(tx.merchant_name, default_category=tx.category)
        tx.merchant = merchant
        tx.save(update_fields=['merchant', 'updated_at'])

    record_merchant_split_selection(
        user=user,
        merchant=merchant,
        selected_friends=selected_friends,
        group=group,
        split_mode=split_mode,
        selected_at=now,
    )
    return confirmation
