import hashlib
import uuid
from decimal import Decimal
from django.conf import settings
from django.core.validators import MinValueValidator
from django.db import models
from accounts.models import CurrencyChoices, PaymentMethodChoices
from merchants.models import CategoryChoices, Merchant, normalize_merchant_text


class DetectionSourceChoices(models.TextChoices):
    MANUAL = 'manual', 'Manual Entry'
    SMS_DETECTION = 'sms_detection', 'SMS Detection'
    UPI_NOTIFICATION = 'upi_notification', 'UPI Notification'
    BANK_SYNC = 'bank_sync', 'Bank Sync'
    IMPORT = 'import', 'Import'


class TransactionStatusChoices(models.TextChoices):
    PENDING = 'pending', 'Pending'
    POSTED = 'posted', 'Posted'
    FAILED = 'failed', 'Failed'
    REFUNDED = 'refunded', 'Refunded'
    REVERSED = 'reversed', 'Reversed'


class SplitStatusChoices(models.TextChoices):
    WAITING = 'waiting', 'Waiting to Split'
    SPLIT = 'split', 'Split'
    PERSONAL = 'personal', 'Personal'


ALLOWED_STATUS_TRANSITIONS = {
    TransactionStatusChoices.PENDING: {
        TransactionStatusChoices.POSTED,
        TransactionStatusChoices.FAILED,
        TransactionStatusChoices.REVERSED,
    },
    TransactionStatusChoices.POSTED: {
        TransactionStatusChoices.REFUNDED,
        TransactionStatusChoices.REVERSED,
    },
    TransactionStatusChoices.FAILED: {
        TransactionStatusChoices.PENDING,
        TransactionStatusChoices.POSTED,
    },
    TransactionStatusChoices.REFUNDED: set(),
    TransactionStatusChoices.REVERSED: set(),
}


def compute_transaction_dedup_hash(
    user_id,
    merchant_name: str,
    amount: Decimal,
    occurred_at,
    payment_method: str,
    external_reference: str | None = None,
) -> str:
    if external_reference and external_reference.strip():
        raw = f'{user_id}|ext|{external_reference.strip()}'
    else:
        norm_merchant = normalize_merchant_text(merchant_name)
        dt_bucket = occurred_at.strftime('%Y-%m-%dT%H:%M')
        raw = f'{user_id}|{norm_merchant}|{Decimal(amount):.2f}|{dt_bucket}|{payment_method}'
    return hashlib.sha256(raw.encode('utf-8')).hexdigest()


class Transaction(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name='transactions',
    )
    merchant = models.ForeignKey(
        Merchant,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='transactions',
    )
    merchant_name = models.CharField(max_length=150)
    raw_merchant_descriptor = models.CharField(max_length=200, blank=True, default='')
    amount = models.DecimalField(
        max_digits=12,
        decimal_places=2,
        validators=[MinValueValidator(Decimal('0.01'))],
    )
    currency = models.CharField(
        max_length=3,
        choices=CurrencyChoices.choices,
        default=CurrencyChoices.INR,
    )
    occurred_at = models.DateTimeField(db_index=True)
    payment_method = models.CharField(
        max_length=20,
        choices=PaymentMethodChoices.choices,
        default=PaymentMethodChoices.UPI,
    )
    category = models.CharField(
        max_length=32,
        choices=CategoryChoices.choices,
        default=CategoryChoices.OTHERS,
    )
    detection_source = models.CharField(
        max_length=24,
        choices=DetectionSourceChoices.choices,
        default=DetectionSourceChoices.MANUAL,
    )
    status = models.CharField(
        max_length=16,
        choices=TransactionStatusChoices.choices,
        default=TransactionStatusChoices.POSTED,
        db_index=True,
    )
    split_status = models.CharField(
        max_length=16,
        choices=SplitStatusChoices.choices,
        default=SplitStatusChoices.WAITING,
        db_index=True,
    )
    notes = models.TextField(blank=True, default='')
    external_reference = models.CharField(max_length=120, null=True, blank=True)
    dedup_hash = models.CharField(max_length=64, db_index=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['-occurred_at', '-created_at']
        constraints = [
            models.UniqueConstraint(
                fields=['user', 'dedup_hash'],
                name='unique_user_transaction_dedup',
            ),
        ]

    def save(self, *args, **kwargs):
        if not self.dedup_hash:
            self.dedup_hash = compute_transaction_dedup_hash(
                user_id=self.user_id,
                merchant_name=self.merchant_name,
                amount=self.amount,
                occurred_at=self.occurred_at,
                payment_method=self.payment_method,
                external_reference=self.external_reference,
            )
        super().save(*args, **kwargs)

    def __str__(self):
        return f'{self.merchant_name} ({self.currency} {self.amount}) - {self.status}'


class TransactionStatusLog(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    transaction = models.ForeignKey(
        Transaction,
        on_delete=models.CASCADE,
        related_name='status_logs',
    )
    from_status = models.CharField(max_length=16, choices=TransactionStatusChoices.choices)
    to_status = models.CharField(max_length=16, choices=TransactionStatusChoices.choices)
    reason = models.CharField(max_length=255, blank=True, default='')
    changed_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
    )
    changed_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['-changed_at']
