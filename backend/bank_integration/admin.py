from django.contrib import admin
from .models import BankConnection, BankSyncLog, BankTransactionLink, BankWebhookEvent


@admin.register(BankConnection)
class BankConnectionAdmin(admin.ModelAdmin):
    list_display = (
        'bank_name',
        'provider',
        'environment',
        'country_code',
        'account_mask',
        'user',
        'status',
        'last_synced_at',
    )
    list_filter = ('provider', 'environment', 'status', 'country_code')
    exclude = ('encrypted_access_token', 'encrypted_refresh_token')


@admin.register(BankSyncLog)
class BankSyncLogAdmin(admin.ModelAdmin):
    list_display = (
        'connection',
        'transactions_imported',
        'transactions_updated',
        'pending_reconciled',
        'refunds_processed',
        'duplicates_skipped',
        'synced_at',
    )


@admin.register(BankTransactionLink)
class BankTransactionLinkAdmin(admin.ModelAdmin):
    list_display = ('provider', 'external_transaction_id', 'pending_external_id', 'last_provider_status')


@admin.register(BankWebhookEvent)
class BankWebhookEventAdmin(admin.ModelAdmin):
    list_display = ('provider', 'webhook_type', 'webhook_code', 'processed', 'received_at')
    list_filter = ('provider', 'processed')
