from rest_framework import serializers
from transactions.models import DetectionSourceChoices
from .models import DetectedPaymentEvent


class DetectedPaymentEventSerializer(serializers.ModelSerializer):
    class Meta:
        model = DetectedPaymentEvent
        fields = (
            'id',
            'source',
            'source_app',
            'source_package',
            'parser_version',
            'notification_title',
            'raw_payload',
            'notification_posted_at',
            'parsed_merchant_text',
            'parsed_amount',
            'currency',
            'parsed_payment_method',
            'external_reference',
            'confidence',
            'needs_attention',
            'resolved_merchant',
            'linked_transaction',
            'detection_status',
            'error_message',
            'created_at',
        )


class PaymentDetectionIngestSerializer(serializers.Serializer):
    raw_payload = serializers.CharField()
    source = serializers.ChoiceField(
        choices=DetectionSourceChoices.choices,
        default=DetectionSourceChoices.SMS_DETECTION,
    )
    occurred_at = serializers.DateTimeField(required=False)


class AndroidNotificationIngestSerializer(serializers.Serializer):
    package_name = serializers.CharField(max_length=120)
    title = serializers.CharField(max_length=255, required=False, allow_blank=True, default='')
    text = serializers.CharField(required=False, allow_blank=True, default='')
    posted_at = serializers.DateTimeField(required=False)
    # Optional client-extracted reference/fingerprint from Kotlin parser
    external_reference = serializers.CharField(
        max_length=120, required=False, allow_blank=True, default=''
    )
    fingerprint = serializers.CharField(
        max_length=64, required=False, allow_blank=True, default=''
    )
