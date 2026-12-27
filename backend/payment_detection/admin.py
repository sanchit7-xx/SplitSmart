from django.contrib import admin
from .models import DetectedPaymentEvent


@admin.register(DetectedPaymentEvent)
class DetectedPaymentEventAdmin(admin.ModelAdmin):
    list_display = (
        'user',
        'source_app',
        'parsed_merchant_text',
        'parsed_amount',
        'confidence',
        'needs_attention',
        'detection_status',
        'created_at',
    )
    list_filter = ('source_app', 'detection_status', 'needs_attention', 'confidence')
    search_fields = ('parsed_merchant_text', 'external_reference', 'raw_payload', 'user__email')
