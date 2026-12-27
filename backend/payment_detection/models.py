import uuid
from django.conf import settings
from django.db import models
from merchants.models import Merchant
from transactions.models import DetectionSourceChoices, Transaction


class DetectionEventStatusChoices(models.TextChoices):
    PARSED = 'parsed', 'Parsed & Created'
    DUPLICATE_SKIPPED = 'duplicate_skipped', 'Duplicate Skipped'
    FAILED_PAYMENT = 'failed_payment', 'Failed / Declined Payment'
    AMBIGUOUS = 'ambiguous', 'Ambiguous (Needs Review)'
    INCOMPLETE = 'incomplete', 'Incomplete (Needs Review)'
    UNSUPPORTED = 'unsupported', 'Unsupported App'
    IGNORED = 'ignored', 'Ignored (Non-Payment)'
    FAILED = 'failed', 'Parse Failed'


class SourceAppChoices(models.TextChoices):
    GOOGLE_PAY = 'gpay', 'Google Pay'
    PHONEPE = 'phonepe', 'PhonePe'
    PAYTM = 'paytm', 'Paytm'
    UNKNOWN = 'unknown', 'Unknown'


class ConfidenceChoices(models.TextChoices):
    HIGH = 'high', 'High'
    MEDIUM = 'medium', 'Medium'
    LOW = 'low', 'Low'
    NONE = 'none', 'None'


class DetectedPaymentEvent(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name='detected_payment_events',
    )
    source = models.CharField(
        max_length=24,
        choices=DetectionSourceChoices.choices,
        default=DetectionSourceChoices.UPI_NOTIFICATION,
    )
    source_app = models.CharField(
        max_length=20,
        choices=SourceAppChoices.choices,
        default=SourceAppChoices.UNKNOWN,
        db_index=True,
    )
    source_package = models.CharField(max_length=120, blank=True, default='')
    parser_version = models.CharField(max_length=20, blank=True, default='1.0.0')
    notification_title = models.CharField(max_length=255, blank=True, default='')
    raw_payload = models.TextField()
    notification_posted_at = models.DateTimeField(null=True, blank=True)
    notification_fingerprint = models.CharField(max_length=64, blank=True, default='', db_index=True)
    parsed_merchant_text = models.CharField(max_length=200, blank=True, default='')
    parsed_amount = models.DecimalField(max_digits=12, decimal_places=2, null=True, blank=True)
    currency = models.CharField(max_length=3, blank=True, default='INR')
    parsed_payment_method = models.CharField(max_length=20, blank=True, default='UPI')
    external_reference = models.CharField(max_length=120, blank=True, default='')
    confidence = models.CharField(
        max_length=16,
        choices=ConfidenceChoices.choices,
        default=ConfidenceChoices.NONE,
    )
    needs_attention = models.BooleanField(default=False, db_index=True)
    resolved_merchant = models.ForeignKey(
        Merchant,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
    )
    linked_transaction = models.ForeignKey(
        Transaction,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='detection_events',
    )
    detection_status = models.CharField(
        max_length=24,
        choices=DetectionEventStatusChoices.choices,
        default=DetectionEventStatusChoices.PARSED,
        db_index=True,
    )
    error_message = models.CharField(max_length=255, blank=True, default='')
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['-created_at']

    def __str__(self):
        return f'{self.source_app} ({self.detection_status}) - {self.parsed_merchant_text or "N/A"}'
