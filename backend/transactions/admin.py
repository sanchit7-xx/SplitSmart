from django.contrib import admin
from .models import Transaction, TransactionStatusLog


@admin.register(Transaction)
class TransactionAdmin(admin.ModelAdmin):
    list_display = (
        'merchant_name',
        'user',
        'amount',
        'currency',
        'category',
        'status',
        'split_status',
        'detection_source',
        'occurred_at',
    )
    list_filter = ('status', 'split_status', 'category', 'payment_method', 'detection_source')
    search_fields = ('merchant_name', 'user__email', 'notes', 'external_reference')


@admin.register(TransactionStatusLog)
class TransactionStatusLogAdmin(admin.ModelAdmin):
    list_display = ('transaction', 'from_status', 'to_status', 'reason', 'changed_at')
