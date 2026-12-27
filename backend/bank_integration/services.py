from datetime import timedelta
from django.db import IntegrityError, transaction as db_transaction
from django.utils import timezone
from merchants.models import normalize_merchant_text
from merchants.services import resolve_or_create_merchant
from transactions.models import (
    DetectionSourceChoices,
    Transaction,
    TransactionStatusChoices,
)
from transactions.pipeline import (
    IncomingTransactionPayload,
    process_incoming_transaction,
    transition_transaction_status as _transition_transaction_status,
)
from .models import (
    BankConnection,
    BankSyncLog,
    BankTransactionLink,
    BankWebhookEvent,
)
from .providers import (
    BankProviderError,
    NormalizedBankTransaction,
    TrueLayerProvider,
    get_provider_instance,
)


def _find_pending_match(
    connection: BankConnection,
    item: NormalizedBankTransaction,
) -> BankTransactionLink | None:
    # 1. Exact pending_external_id match (Plaid pending_transaction_id / TrueLayer normalized id)
    if item.pending_external_id:
        link = (
            BankTransactionLink.objects.select_related('transaction')
            .filter(
                connection=connection,
                external_transaction_id=item.pending_external_id,
            )
            .first()
        )
        if link:
            return link

    # 2. Fallback heuristic for providers that issue a brand-new ID upon posting:
    # same connection, currently pending, same amount & currency, same normalized merchant within +/- 7 days
    if item.status == TransactionStatusChoices.POSTED:
        norm_target = normalize_merchant_text(item.merchant_name)
        window_start = item.occurred_at - timedelta(days=7)
        window_end = item.occurred_at + timedelta(days=2)
        pending_links = BankTransactionLink.objects.select_related('transaction').filter(
            connection=connection,
            transaction__status=TransactionStatusChoices.PENDING,
            transaction__amount=item.amount,
            transaction__currency=item.currency,
            transaction__occurred_at__gte=window_start,
            transaction__occurred_at__lte=window_end,
        )
        for cand in pending_links:
            if normalize_merchant_text(cand.transaction.merchant_name) == norm_target:
                return cand

    return None


def _ensure_valid_access_token(connection: BankConnection, provider) -> str:
    try:
        access_token = connection.get_access_token()
    except ValueError as exc:
        connection.status = 'pending_reauth'
        connection.last_error = str(exc)
        connection.save(update_fields=['status', 'last_error', 'updated_at'])
        raise BankProviderError(
            'Stored bank authorization could not be decrypted. Please reconnect your bank.',
            status_code=401,
            is_reauth_required=True,
        ) from exc

    if not access_token:
        raise BankProviderError(
            'Bank account is not connected or access token is missing.',
            status_code=401,
            is_reauth_required=True,
        )

    if (
        isinstance(provider, TrueLayerProvider)
        and connection.token_expires_at
        and timezone.now() >= connection.token_expires_at
    ):
        refresh_token = connection.get_refresh_token()
        token_data = provider.refresh_access_token(refresh_token)
        access_token = token_data['access_token']
        new_refresh = token_data.get('refresh_token') or refresh_token
        expires_in = token_data.get('expires_in')
        connection.set_tokens(access_token, new_refresh)
        connection.token_expires_at = (
            timezone.now() + timedelta(seconds=int(expires_in)) if expires_in else None
        )
        connection.save(
            update_fields=[
                'encrypted_access_token',
                'encrypted_refresh_token',
                'token_expires_at',
                'updated_at',
            ]
        )

    return access_token


def sync_bank_connection(connection: BankConnection) -> BankSyncLog:
    """
    Synchronize transactions for a connected bank account via its provider,
    handling pending->posted reconciliation, refunds/reversals, and deduplication.
    """
    if connection.status == 'disconnected':
        raise BankProviderError('Cannot sync a disconnected bank account.', status_code=400)

    provider = get_provider_instance(connection.provider)
    access_token = _ensure_valid_access_token(connection, provider)

    connection.status = 'syncing'
    connection.save(update_fields=['status', 'updated_at'])

    since_iso = (
        connection.last_synced_at.date().isoformat() if connection.last_synced_at else None
    )

    try:
        sync_result = provider.sync_transactions(
            access_token=access_token,
            cursor=connection.sync_cursor,
            external_account_id=connection.external_account_id,
            since_iso=since_iso,
        )
    except BankProviderError as exc:
        connection.status = 'pending_reauth' if exc.is_reauth_required else 'error'
        connection.last_error = exc.message
        connection.save(update_fields=['status', 'last_error', 'updated_at'])
        raise

    imported = 0
    updated = 0
    pending_reconciled = 0
    refunds_processed = 0
    duplicates_skipped = 0
    now = timezone.now()

    with db_transaction.atomic():
        # 1. Handle removed / reversed pending transactions
        for rem_ext_id in sync_result.removed_external_ids:
            link = (
                BankTransactionLink.objects.select_related('transaction')
                .filter(connection=connection, external_transaction_id=rem_ext_id)
                .first()
            )
            if link:
                changed = _transition_transaction_status(
                    link.transaction,
                    TransactionStatusChoices.REVERSED,
                    reason=f'Removed/reversed by {connection.provider}',
                    changed_by=connection.user,
                )
                if changed:
                    link.last_provider_status = TransactionStatusChoices.REVERSED
                    link.save(update_fields=['last_provider_status', 'updated_at'])
                    updated += 1

        # 2. Process added & modified transactions
        for item in sync_result.transactions:
            merchant, _ = resolve_or_create_merchant(
                item.merchant_name,
                default_category=item.category,
            )

            # A. Existing link by external_transaction_id (modified transaction or status update)
            existing_link = (
                BankTransactionLink.objects.select_related('transaction')
                .filter(
                    connection=connection,
                    external_transaction_id=item.external_id,
                )
                .first()
            )
            if existing_link:
                tx = existing_link.transaction
                status_changed = _transition_transaction_status(
                    tx,
                    item.status,
                    reason=f'Updated via {connection.provider} sync',
                    changed_by=connection.user,
                )
                fields_to_update = []
                if tx.amount != item.amount:
                    tx.amount = item.amount
                    fields_to_update.append('amount')
                if tx.merchant_id != merchant.id:
                    tx.merchant = merchant
                    tx.merchant_name = merchant.name
                    fields_to_update.extend(['merchant', 'merchant_name'])
                if fields_to_update:
                    fields_to_update.append('updated_at')
                    tx.save(update_fields=fields_to_update)

                if status_changed or fields_to_update:
                    existing_link.last_provider_status = item.status
                    existing_link.save(update_fields=['last_provider_status', 'updated_at'])
                    updated += 1
                    if item.status == TransactionStatusChoices.REFUNDED:
                        refunds_processed += 1
                else:
                    duplicates_skipped += 1
                continue

            # B. Pending-to-posted reconciliation
            pending_link = _find_pending_match(connection, item)
            if pending_link:
                tx = pending_link.transaction
                reconciled = _transition_transaction_status(
                    tx,
                    item.status,
                    reason=f'Reconciled pending transaction via {connection.provider}',
                    changed_by=connection.user,
                )
                tx.merchant = merchant
                tx.merchant_name = merchant.name
                tx.raw_merchant_descriptor = item.raw_descriptor[:200]
                tx.amount = item.amount
                tx.occurred_at = item.occurred_at
                tx.external_reference = f'{connection.provider}:{item.external_id}'[:120]
                tx.save(
                    update_fields=[
                        'merchant',
                        'merchant_name',
                        'raw_merchant_descriptor',
                        'amount',
                        'occurred_at',
                        'external_reference',
                        'updated_at',
                    ]
                )
                pending_link.pending_external_id = pending_link.external_transaction_id
                pending_link.external_transaction_id = item.external_id
                pending_link.last_provider_status = item.status
                pending_link.save(
                    update_fields=[
                        'pending_external_id',
                        'external_transaction_id',
                        'last_provider_status',
                        'updated_at',
                    ]
                )
                if reconciled:
                    pending_reconciled += 1
                updated += 1
                continue

            # C. Route through unified Phase 7 transaction pipeline (dedup + refund matching + creation)
            ext_ref = f'{connection.provider}:{item.external_id}'[:120]
            try:
                result = process_incoming_transaction(
                    IncomingTransactionPayload(
                        user=connection.user,
                        merchant_name=item.merchant_name,
                        amount=item.amount,
                        currency=item.currency,
                        occurred_at=item.occurred_at,
                        payment_method=item.payment_method,
                        category=item.category,
                        detection_source=DetectionSourceChoices.BANK_SYNC,
                        status=item.status,
                        raw_merchant_descriptor=item.raw_descriptor[:200],
                        notes=item.notes,
                        external_reference=ext_ref,
                        allow_cross_source_dedup=True,
                        match_refund_to_posted=True,
                    )
                )
            except IntegrityError:
                duplicates_skipped += 1
                continue

            if result.created:
                BankTransactionLink.objects.create(
                    connection=connection,
                    transaction=result.transaction,
                    provider=connection.provider,
                    external_transaction_id=item.external_id,
                    pending_external_id=item.pending_external_id or '',
                    last_provider_status=item.status,
                )
                imported += 1
                if item.status == TransactionStatusChoices.REFUNDED:
                    refunds_processed += 1
            elif result.status_transitioned:
                matching_link = getattr(result.transaction, 'bank_link', None)
                if matching_link:
                    matching_link.last_provider_status = result.new_status
                    matching_link.save(update_fields=['last_provider_status', 'updated_at'])
                if result.duplicate_reason == 'pending_reconciled':
                    pending_reconciled += 1
                if result.new_status == TransactionStatusChoices.REFUNDED:
                    refunds_processed += 1
                updated += 1
            else:
                duplicates_skipped += 1

        connection.status = 'active'
        connection.last_error = ''
        connection.last_synced_at = now
        if sync_result.next_cursor:
            connection.sync_cursor = sync_result.next_cursor
        connection.save(
            update_fields=[
                'status',
                'last_error',
                'last_synced_at',
                'sync_cursor',
                'updated_at',
            ]
        )

        log = BankSyncLog.objects.create(
            connection=connection,
            transactions_imported=imported,
            transactions_updated=updated,
            pending_reconciled=pending_reconciled,
            refunds_processed=refunds_processed,
            duplicates_skipped=duplicates_skipped,
            note=sync_result.note or f'{connection.provider} sync complete',
        )

    return log


def disconnect_bank_connection(connection: BankConnection) -> dict:
    """Disconnect a bank connection and revoke provider access token where supported."""
    revoked = False
    revoke_error = ''

    if connection.provider in ('plaid', 'truelayer') and connection.encrypted_access_token:
        provider = get_provider_instance(connection.provider)
        try:
            token = connection.get_access_token()
            if token:
                revoked = provider.revoke_access(token)
        except Exception as exc:
            revoke_error = str(exc)

    connection.clear_tokens()
    connection.status = 'disconnected'
    connection.sync_cursor = ''
    connection.last_error = revoke_error
    connection.save(
        update_fields=[
            'encrypted_access_token',
            'encrypted_refresh_token',
            'token_expires_at',
            'status',
            'sync_cursor',
            'last_error',
            'updated_at',
        ]
    )
    return {
        'disconnected': True,
        'provider_revoked': revoked,
        'warning': revoke_error or None,
    }


def process_bank_webhook(
    *,
    provider_code: str,
    headers: dict,
    raw_body: bytes,
    payload: dict,
) -> dict:
    provider = get_provider_instance(provider_code)
    parsed = provider.parse_webhook(headers, raw_body, payload)

    ext_item_id = parsed.get('external_item_id') or ''
    connection = None
    if ext_item_id:
        connection = (
            BankConnection.objects.filter(
                provider=provider_code,
                external_item_id=ext_item_id,
            )
            .exclude(status='disconnected')
            .first()
        )
        if not connection and provider_code == 'truelayer':
            connection = (
                BankConnection.objects.filter(
                    provider=provider_code,
                    external_account_id=ext_item_id,
                )
                .exclude(status='disconnected')
                .first()
            )

    event = BankWebhookEvent.objects.create(
        provider=provider_code,
        connection=connection,
        external_item_id=ext_item_id,
        webhook_type=parsed.get('webhook_type', ''),
        webhook_code=parsed.get('webhook_code', ''),
        payload=payload,
        processed=False,
    )

    if not connection:
        event.error_message = 'No matching active bank connection found.'
        event.save(update_fields=['error_message'])
        return {
            'event_id': str(event.id),
            'action': parsed.get('action'),
            'connection_matched': False,
        }

    action = parsed.get('action')
    sync_summary = None
    if action == 'sync':
        try:
            log = sync_bank_connection(connection)
            sync_summary = {
                'transactions_imported': log.transactions_imported,
                'transactions_updated': log.transactions_updated,
                'pending_reconciled': log.pending_reconciled,
                'refunds_processed': log.refunds_processed,
                'duplicates_skipped': log.duplicates_skipped,
            }
            event.processed = True
        except BankProviderError as exc:
            event.error_message = exc.message
    elif action == 'mark_reauth':
        connection.status = 'pending_reauth'
        connection.last_error = parsed.get('error_message') or 'Bank authorization requires attention.'
        connection.save(update_fields=['status', 'last_error', 'updated_at'])
        event.processed = True
    else:
        event.processed = True

    event.save(update_fields=['processed', 'error_message'])
    return {
        'event_id': str(event.id),
        'action': action,
        'connection_matched': True,
        'connection_id': str(connection.id),
        'sync': sync_summary,
    }
