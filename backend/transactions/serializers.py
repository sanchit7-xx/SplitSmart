from decimal import Decimal
from django.utils import timezone
from rest_framework import serializers, status
from rest_framework.exceptions import APIException
from accounts.models import CurrencyChoices, PaymentMethodChoices
from merchants.models import CategoryChoices
from splitwise.models import ExpenseStatusChoices
from splitwise.serializers import ExpenseConfirmationSerializer
from .models import (
    ALLOWED_STATUS_TRANSITIONS,
    DetectionSourceChoices,
    SplitStatusChoices,
    Transaction,
    TransactionStatusChoices,
    TransactionStatusLog,
)
from .pipeline import IncomingTransactionPayload, process_incoming_transaction


class DuplicateTransactionError(APIException):
    status_code = status.HTTP_409_CONFLICT
    default_detail = 'Duplicate transaction detected.'
    default_code = 'duplicate_transaction'


class TransactionStatusLogSerializer(serializers.ModelSerializer):
    class Meta:
        model = TransactionStatusLog
        fields = ('id', 'from_status', 'to_status', 'reason', 'changed_at')


class TransactionSerializer(serializers.ModelSerializer):
    split_details = serializers.SerializerMethodField()
    status_logs = TransactionStatusLogSerializer(many=True, read_only=True)
    amount = serializers.DecimalField(
        max_digits=12,
        decimal_places=2,
        min_value=Decimal('0.01'),
    )
    occurred_at = serializers.DateTimeField(required=False)

    class Meta:
        model = Transaction
        fields = (
            'id',
            'merchant',
            'merchant_name',
            'raw_merchant_descriptor',
            'amount',
            'currency',
            'occurred_at',
            'payment_method',
            'category',
            'detection_source',
            'status',
            'split_status',
            'notes',
            'external_reference',
            'dedup_hash',
            'split_details',
            'status_logs',
            'created_at',
            'updated_at',
        )
        read_only_fields = (
            'id',
            'merchant',
            'dedup_hash',
            'split_details',
            'status_logs',
            'created_at',
            'updated_at',
        )

    def get_split_details(self, obj):
        conf = (
            obj.expense_confirmations.filter(
                expense_status__in=[
                    ExpenseStatusChoices.SYNCED,
                    ExpenseStatusChoices.CONFIRMED,
                    ExpenseStatusChoices.SIMULATED_SYNCED,
                ]
            )
            .select_related('group')
            .prefetch_related('participants', 'status_logs')
            .first()
        )
        if not conf:
            return None
        return ExpenseConfirmationSerializer(conf).data

    def validate_merchant_name(self, value):
        cleaned = value.strip()
        if not cleaned:
            raise serializers.ValidationError('Merchant name is required.')
        return cleaned

    def create(self, validated_data):
        user = self.context['request'].user
        result = process_incoming_transaction(
            IncomingTransactionPayload(
                user=user,
                merchant_name=validated_data['merchant_name'],
                amount=validated_data['amount'],
                currency=validated_data.get('currency', CurrencyChoices.INR),
                occurred_at=validated_data.get('occurred_at') or timezone.now(),
                payment_method=validated_data.get('payment_method', PaymentMethodChoices.UPI),
                category=validated_data.get('category', CategoryChoices.OTHERS),
                detection_source=validated_data.get(
                    'detection_source', DetectionSourceChoices.MANUAL
                ),
                status=validated_data.get('status', TransactionStatusChoices.POSTED),
                split_status=validated_data.get('split_status', SplitStatusChoices.WAITING),
                raw_merchant_descriptor=validated_data.get('raw_merchant_descriptor') or validated_data['merchant_name'],
                notes=validated_data.get('notes', ''),
                external_reference=validated_data.get('external_reference'),
            )
        )
        if result.duplicate:
            raise DuplicateTransactionError(
                'A matching transaction already exists (unified deduplication check).'
            )
        return result.transaction


class UnifiedTransactionIngestSerializer(serializers.Serializer):
    merchant_name = serializers.CharField(max_length=150)
    amount = serializers.DecimalField(max_digits=12, decimal_places=2, min_value=Decimal('0.01'))
    currency = serializers.ChoiceField(
        choices=CurrencyChoices.choices, default=CurrencyChoices.INR
    )
    occurred_at = serializers.DateTimeField(required=False)
    payment_method = serializers.ChoiceField(
        choices=PaymentMethodChoices.choices, default=PaymentMethodChoices.UPI
    )
    category = serializers.ChoiceField(
        choices=CategoryChoices.choices, default=CategoryChoices.OTHERS
    )
    detection_source = serializers.ChoiceField(
        choices=DetectionSourceChoices.choices, default=DetectionSourceChoices.MANUAL
    )
    status = serializers.ChoiceField(
        choices=TransactionStatusChoices.choices, default=TransactionStatusChoices.POSTED
    )
    raw_merchant_descriptor = serializers.CharField(
        max_length=200, required=False, allow_blank=True, default=''
    )
    notes = serializers.CharField(required=False, allow_blank=True, default='')
    external_reference = serializers.CharField(
        max_length=120, required=False, allow_blank=True, allow_null=True, default=None
    )
    allow_cross_source_dedup = serializers.BooleanField(default=True)


class TransactionStatusUpdateSerializer(serializers.Serializer):
    status = serializers.ChoiceField(choices=TransactionStatusChoices.choices)
    reason = serializers.CharField(max_length=255, required=False, allow_blank=True, default='')

    def validate_status(self, new_status):
        tx: Transaction = self.context['transaction']
        if new_status == tx.status:
            raise serializers.ValidationError(f'Transaction is already in "{new_status}" status.')
        allowed = ALLOWED_STATUS_TRANSITIONS.get(tx.status, set())
        if new_status not in allowed:
            raise serializers.ValidationError(
                f'Invalid status transition from "{tx.status}" to "{new_status}".'
            )
        return new_status
