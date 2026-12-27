from rest_framework import serializers
from .models import BankConnection, BankProviderChoices, BankSyncLog


class BankSyncLogSerializer(serializers.ModelSerializer):
    class Meta:
        model = BankSyncLog
        fields = (
            'id',
            'transactions_imported',
            'transactions_updated',
            'pending_reconciled',
            'refunds_processed',
            'duplicates_skipped',
            'synced_at',
            'note',
        )


class BankConnectionSerializer(serializers.ModelSerializer):
    """Never exposes encrypted_access_token or encrypted_refresh_token to clients."""

    sync_logs = BankSyncLogSerializer(many=True, read_only=True)

    class Meta:
        model = BankConnection
        fields = (
            'id',
            'provider',
            'environment',
            'country_code',
            'institution_id',
            'bank_name',
            'account_mask',
            'account_type',
            'external_item_id',
            'external_account_id',
            'status',
            'last_error',
            'is_simulated',
            'last_synced_at',
            'sync_logs',
            'created_at',
            'updated_at',
        )
        read_only_fields = (
            'id',
            'external_item_id',
            'external_account_id',
            'last_error',
            'is_simulated',
            'last_synced_at',
            'created_at',
            'updated_at',
        )


class ProviderCoverageCheckSerializer(serializers.Serializer):
    provider = serializers.ChoiceField(choices=BankProviderChoices.choices)
    country_code = serializers.CharField(max_length=80)
    institution_id = serializers.CharField(max_length=120, required=False, allow_blank=True)


class PlaidLinkTokenCreateSerializer(serializers.Serializer):
    country_code = serializers.CharField(max_length=80, required=False, default='US')
    redirect_uri = serializers.CharField(max_length=500, required=False, allow_blank=True)


class PlaidPublicTokenExchangeSerializer(serializers.Serializer):
    public_token = serializers.CharField(max_length=500)
    country_code = serializers.CharField(max_length=80, required=False, default='US')
    institution_id = serializers.CharField(max_length=120, required=False, allow_blank=True, default='')
    institution_name = serializers.CharField(max_length=120, required=False, allow_blank=True, default='')
    account_mask = serializers.CharField(max_length=20, required=False, allow_blank=True, default='0000')
    account_type = serializers.ChoiceField(
        choices=('savings', 'credit_card', 'upi'),
        required=False,
        default='savings',
    )
    external_account_id = serializers.CharField(max_length=150, required=False, allow_blank=True, default='')
    run_initial_sync = serializers.BooleanField(required=False, default=True)


class TrueLayerExchangeSerializer(serializers.Serializer):
    code = serializers.CharField(max_length=1000)
    state = serializers.CharField(max_length=128)
    redirect_uri = serializers.CharField(max_length=500, required=False, allow_blank=True)
    run_initial_sync = serializers.BooleanField(required=False, default=True)
