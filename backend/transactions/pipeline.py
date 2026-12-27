from dataclasses import dataclass, field
from datetime import datetime, timedelta
from decimal import Decimal, InvalidOperation
from django.db import IntegrityError, transaction as db_transaction
from django.utils import timezone
from rest_framework.exceptions import ValidationError
from accounts.models import CurrencyChoices, PaymentMethodChoices
from merchants.models import CategoryChoices, Merchant, normalize_merchant_text
from merchants.services import resolve_or_create_merchant
from splitwise.models import ExpenseConfirmation, ExpenseStatusChoices
from suggestions.services import get_ranked_suggestions_for_merchant
from .models import (
    ALLOWED_STATUS_TRANSITIONS,
    DetectionSourceChoices,
    SplitStatusChoices,
    Transaction,
    TransactionStatusChoices,
    TransactionStatusLog,
    compute_transaction_dedup_hash,
)

VALID_CURRENCIES = {choice[0] for choice in CurrencyChoices.choices}
VALID_PAYMENT_METHODS = {choice[0] for choice in PaymentMethodChoices.choices}
VALID_SOURCES = {choice[0] for choice in DetectionSourceChoices.choices}
VALID_STATUSES = {choice[0] for choice in TransactionStatusChoices.choices}
VALID_CATEGORIES = {choice[0] for choice in CategoryChoices.choices}


@dataclass
class IncomingTransactionPayload:
    user: object
    merchant_name: str
    amount: Decimal
    currency: str = CurrencyChoices.INR
    occurred_at: datetime | None = None
    payment_method: str = PaymentMethodChoices.UPI
    category: str = CategoryChoices.OTHERS
    detection_source: str = DetectionSourceChoices.MANUAL
    status: str = TransactionStatusChoices.POSTED
    split_status: str = SplitStatusChoices.WAITING
    raw_merchant_descriptor: str = ''
    notes: str = ''
    external_reference: str | None = None
    allow_cross_source_dedup: bool = True
    cross_source_window_minutes: int = 120
    match_refund_to_posted: bool = True


@dataclass
class PipelineResult:
    transaction: Transaction
    merchant: Merchant
    created: bool
    duplicate: bool
    duplicate_reason: str = ''
    status_transitioned: bool = False
    old_status: str = ''
    new_status: str = ''
    suggestions: dict = field(default_factory=dict)
    requires_explicit_confirmation: bool = True


def transition_transaction_status(
    tx: Transaction,
    new_status: str,
    reason: str,
    changed_by=None,
) -> bool:
    """Safely transition a transaction status and record an audit log entry."""
    if tx.status == new_status:
        return False
    allowed = ALLOWED_STATUS_TRANSITIONS.get(tx.status, set())
    if new_status not in allowed:
        return False
    old_status = tx.status
    tx.status = new_status
    tx.save(update_fields=['status', 'updated_at'])
    TransactionStatusLog.objects.create(
        transaction=tx,
        from_status=old_status,
        to_status=new_status,
        reason=reason[:255],
        changed_by=changed_by,
    )
    return True


def _normalize_and_validate(payload: IncomingTransactionPayload) -> dict:
    raw_name = (payload.merchant_name or '').strip()
    if not raw_name:
        raise ValidationError({'merchant_name': 'Merchant name is required.'})

    try:
        amount = Decimal(str(payload.amount)).quantize(Decimal('0.01'))
    except (InvalidOperation, TypeError, ValueError) as exc:
        raise ValidationError({'amount': 'Amount must be a valid decimal number.'}) from exc

    if amount <= Decimal('0.00'):
        raise ValidationError({'amount': 'Amount must be greater than zero.'})

    currency = (payload.currency or CurrencyChoices.INR).strip().upper()
    if currency not in VALID_CURRENCIES:
        raise ValidationError({'currency': f'Unsupported currency "{currency}".'})

    payment_method = (payload.payment_method or PaymentMethodChoices.UPI).strip()
    if payment_method not in VALID_PAYMENT_METHODS:
        payment_method = PaymentMethodChoices.UPI

    detection_source = (payload.detection_source or DetectionSourceChoices.MANUAL).strip()
    if detection_source not in VALID_SOURCES:
        raise ValidationError({'detection_source': f'Unsupported source "{detection_source}".'})

    tx_status = (payload.status or TransactionStatusChoices.POSTED).strip().lower()
    if tx_status not in VALID_STATUSES:
        raise ValidationError({'status': f'Unsupported transaction status "{tx_status}".'})

    category = (payload.category or CategoryChoices.OTHERS).strip()
    if category not in VALID_CATEGORIES:
        category = CategoryChoices.OTHERS

    occurred_at = payload.occurred_at or timezone.now()
    if timezone.is_naive(occurred_at):
        occurred_at = timezone.make_aware(occurred_at, timezone.get_current_timezone())

    ext_ref = (payload.external_reference or '').strip()[:120] or None

    return {
        'raw_name': raw_name[:150],
        'raw_descriptor': (payload.raw_merchant_descriptor or raw_name).strip()[:200],
        'amount': amount,
        'currency': currency,
        'occurred_at': occurred_at,
        'payment_method': payment_method,
        'category': category,
        'detection_source': detection_source,
        'status': tx_status,
        'split_status': payload.split_status or SplitStatusChoices.WAITING,
        'notes': (payload.notes or '').strip(),
        'external_reference': ext_ref,
    }


def _find_existing_duplicate(
    *,
    user,
    merchant: Merchant,
    amount: Decimal,
    currency: str,
    occurred_at: datetime,
    payment_method: str,
    external_reference: str | None,
    dedup_hash: str,
    incoming_status: str,
    allow_cross_source_dedup: bool,
    cross_source_window_minutes: int,
    match_refund_to_posted: bool,
) -> tuple[Transaction | None, str]:
    # 1. Exact dedup_hash match
    by_hash = Transaction.objects.filter(user=user, dedup_hash=dedup_hash).first()
    if by_hash:
        return by_hash, 'dedup_hash'

    # 2. Exact external reference match
    if external_reference:
        by_ext = Transaction.objects.filter(
            user=user,
            external_reference=external_reference,
        ).first()
        if by_ext:
            return by_ext, 'external_reference'

    # 3. Refund matching an earlier posted charge for the same user + merchant + amount + currency
    if match_refund_to_posted and incoming_status == TransactionStatusChoices.REFUNDED:
        refund_target = (
            Transaction.objects.filter(
                user=user,
                merchant=merchant,
                amount=amount,
                currency=currency,
                status=TransactionStatusChoices.POSTED,
            )
            .order_by('-occurred_at')
            .first()
        )
        if refund_target:
            return refund_target, 'refund_match'

    # 4. Cross-source duplicate check (e.g. Android notification vs Bank sync vs Manual entry)
    if allow_cross_source_dedup:
        window = timedelta(minutes=max(1, cross_source_window_minutes))
        candidates = (
            Transaction.objects.filter(
                user=user,
                amount=amount,
                currency=currency,
                occurred_at__gte=occurred_at - window,
                occurred_at__lte=occurred_at + window,
            )
            .exclude(
                status__in=[
                    TransactionStatusChoices.FAILED,
                    TransactionStatusChoices.REVERSED,
                ]
            )
            .order_by('-occurred_at')
        )
        norm_target = normalize_merchant_text(merchant.name)
        for cand in candidates:
            if cand.merchant_id == merchant.id or normalize_merchant_text(cand.merchant_name) == norm_target:
                return cand, 'cross_source_match'

    return None, ''


def process_incoming_transaction(payload: IncomingTransactionPayload) -> PipelineResult:
    """
    Unified SplitSmart transaction processing pipeline (Phase 7):
      1. Validate & normalize incoming transaction
      2. Identify / resolve merchant (with alias matching)
      3. Check duplicates across all sources (hash, external_ref, cross-source window)
      4. Reconcile pending->posted or posted->refunded status transitions
      5. Retrieve merchant-specific friend history & generate ranked suggestions
      6. Return review payload — NEVER auto-create a Splitwise expense.
    """
    data = _normalize_and_validate(payload)
    user = payload.user

    # Step 4: Identify / resolve merchant
    merchant, _ = resolve_or_create_merchant(
        data['raw_name'],
        default_category=data['category'],
    )
    resolved_category = (
        data['category']
        if data['category'] != CategoryChoices.OTHERS
        else merchant.default_category
    )

    dedup_hash = compute_transaction_dedup_hash(
        user_id=user.id,
        merchant_name=merchant.name,
        amount=data['amount'],
        occurred_at=data['occurred_at'],
        payment_method=data['payment_method'],
        external_reference=data['external_reference'],
    )

    with db_transaction.atomic():
        # Step 3: Cross-source deduplication & reconciliation
        existing_tx, dup_reason = _find_existing_duplicate(
            user=user,
            merchant=merchant,
            amount=data['amount'],
            currency=data['currency'],
            occurred_at=data['occurred_at'],
            payment_method=data['payment_method'],
            external_reference=data['external_reference'],
            dedup_hash=dedup_hash,
            incoming_status=data['status'],
            allow_cross_source_dedup=payload.allow_cross_source_dedup,
            cross_source_window_minutes=payload.cross_source_window_minutes,
            match_refund_to_posted=payload.match_refund_to_posted,
        )

        if existing_tx:
            old_status = existing_tx.status
            transitioned = False

            # Pending -> Posted / Failed / Reversed or Posted -> Refunded / Reversed
            if existing_tx.status != data['status']:
                transitioned = transition_transaction_status(
                    existing_tx,
                    data['status'],
                    reason=f'Unified pipeline ({data["detection_source"]}): {dup_reason}',
                    changed_by=user,
                )

            suggestions = _safe_suggestions(user, merchant, existing_tx)
            return PipelineResult(
                transaction=existing_tx,
                merchant=merchant,
                created=False,
                duplicate=not transitioned,
                duplicate_reason='pending_reconciled' if (old_status == TransactionStatusChoices.PENDING and transitioned) else dup_reason,
                status_transitioned=transitioned,
                old_status=old_status,
                new_status=existing_tx.status,
                suggestions=suggestions,
                requires_explicit_confirmation=True,
            )

        # Create normalized transaction (always WAITING unless explicitly personal; never auto-split)
        try:
            tx = Transaction.objects.create(
                user=user,
                merchant=merchant,
                merchant_name=merchant.name,
                raw_merchant_descriptor=data['raw_descriptor'],
                amount=data['amount'],
                currency=data['currency'],
                occurred_at=data['occurred_at'],
                payment_method=data['payment_method'],
                category=resolved_category,
                detection_source=data['detection_source'],
                status=data['status'],
                split_status=data['split_status'],
                notes=data['notes'],
                external_reference=data['external_reference'],
                dedup_hash=dedup_hash,
            )
        except IntegrityError:
            fallback = Transaction.objects.filter(user=user, dedup_hash=dedup_hash).first()
            if fallback is None:
                raise
            return PipelineResult(
                transaction=fallback,
                merchant=merchant,
                created=False,
                duplicate=True,
                duplicate_reason='integrity_error',
                old_status=fallback.status,
                new_status=fallback.status,
                suggestions=_safe_suggestions(user, merchant, fallback),
                requires_explicit_confirmation=True,
            )

    suggestions = _safe_suggestions(user, merchant, tx)
    return PipelineResult(
        transaction=tx,
        merchant=merchant,
        created=True,
        duplicate=False,
        old_status='',
        new_status=tx.status,
        suggestions=suggestions,
        requires_explicit_confirmation=True,
    )


def _safe_suggestions(user, merchant: Merchant, tx: Transaction) -> dict:
    """Only generate split friend suggestions for actionable (posted/pending) transactions."""
    if tx.status in (
        TransactionStatusChoices.FAILED,
        TransactionStatusChoices.REVERSED,
        TransactionStatusChoices.REFUNDED,
    ):
        return {
            'merchant_id': str(merchant.id),
            'merchant_name': merchant.name,
            'has_history': False,
            'preselected_friend_ids': [],
            'suggested_group_id': None,
            'suggested_group_name': None,
            'suggested_split_mode': None,
            'suggested_friends': [],
            'suggested_combinations': [],
        }
    return get_ranked_suggestions_for_merchant(user=user, merchant=merchant)


def build_transaction_review_payload(user, tx: Transaction) -> dict:
    """
    Build the mobile-ready review payload combining transaction details, resolved merchant,
    ranked friend suggestions, and current Splitwise expense status.
    """
    merchant = tx.merchant
    if merchant is None:
        merchant, _ = resolve_or_create_merchant(tx.merchant_name, default_category=tx.category)

    suggestions = _safe_suggestions(user, merchant, tx)
    synced_conf = (
        ExpenseConfirmation.objects.filter(
            user=user,
            transaction=tx,
            expense_status__in=[
                ExpenseStatusChoices.SYNCED,
                ExpenseStatusChoices.CONFIRMED,
                ExpenseStatusChoices.SIMULATED_SYNCED,
            ],
        )
        .select_related('group')
        .first()
    )

    is_splittable = (
        tx.status in (TransactionStatusChoices.POSTED, TransactionStatusChoices.PENDING)
        and tx.split_status != SplitStatusChoices.PERSONAL
        and synced_conf is None
    )

    return {
        'transaction_id': str(tx.id),
        'merchant': {
            'id': str(merchant.id),
            'name': merchant.name,
            'normalized_name': merchant.normalized_name,
            'default_category': merchant.default_category,
        },
        'status': tx.status,
        'split_status': tx.split_status,
        'currency': tx.currency,
        'amount': str(tx.amount),
        'is_splittable': is_splittable,
        'requires_explicit_confirmation': True,
        'expense_created': synced_conf is not None,
        'expense_status': synced_conf.expense_status if synced_conf else 'not_created',
        'splitwise_expense_id': (
            synced_conf.external_splitwise_expense_id if synced_conf else None
        ),
        'suggestions': suggestions,
    }
