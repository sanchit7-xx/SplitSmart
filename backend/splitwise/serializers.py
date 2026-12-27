from decimal import Decimal
from rest_framework import serializers
from accounts.models import SplitModeChoices
from .models import (
    ExpenseConfirmation,
    ExpenseConfirmationParticipant,
    ExpenseStatusLog,
    Friend,
    FriendGroupMapping,
    SplitwiseConnection,
    SplitwiseGroup,
)


class SplitwiseConnectionSerializer(serializers.ModelSerializer):
    """Never exposes encrypted or decrypted OAuth tokens to the frontend."""

    class Meta:
        model = SplitwiseConnection
        fields = (
            'id',
            'status',
            'splitwise_user_id',
            'splitwise_email',
            'display_label',
            'token_expires_at',
            'last_synced_at',
            'last_error',
            'is_simulated',
            'updated_at',
        )
        read_only_fields = fields


class SplitwiseOAuthExchangeSerializer(serializers.Serializer):
    code = serializers.CharField(max_length=512)
    state = serializers.CharField(max_length=128)
    redirect_uri = serializers.CharField(max_length=500, required=False, allow_blank=True)


class SplitwisePersonalTokenSerializer(serializers.Serializer):
    api_key = serializers.CharField(write_only=True, min_length=10)


class FriendSerializer(serializers.ModelSerializer):
    net_balance = serializers.DecimalField(max_digits=12, decimal_places=2, read_only=True)

    class Meta:
        model = Friend
        fields = (
            'id',
            'name',
            'email',
            'phone',
            'avatar_color',
            'splitwise_friend_id',
            'splitwise_status',
            'net_balance',
            'last_activity_at',
            'created_at',
        )
        read_only_fields = ('id', 'net_balance', 'last_activity_at', 'created_at')


class FriendGroupMappingSerializer(serializers.ModelSerializer):
    friend_id = serializers.UUIDField(source='friend.id', read_only=True)
    friend_name = serializers.CharField(source='friend.name', read_only=True)
    splitwise_friend_id = serializers.CharField(
        source='friend.splitwise_friend_id', read_only=True
    )

    class Meta:
        model = FriendGroupMapping
        fields = (
            'id',
            'friend_id',
            'friend_name',
            'splitwise_friend_id',
            'external_member_id',
            'joined_at',
        )


class SplitwiseGroupSerializer(serializers.ModelSerializer):
    member_ids = serializers.ListField(
        child=serializers.UUIDField(),
        write_only=True,
        required=False,
        default=list,
    )
    members_detail = FriendGroupMappingSerializer(
        source='friend_mappings',
        many=True,
        read_only=True,
    )

    class Meta:
        model = SplitwiseGroup
        fields = (
            'id',
            'name',
            'group_type',
            'splitwise_group_id',
            'member_ids',
            'members_detail',
            'created_at',
        )
        read_only_fields = ('id', 'created_at')

    def create(self, validated_data):
        member_ids = validated_data.pop('member_ids', [])
        user = self.context['request'].user
        group = SplitwiseGroup.objects.create(user=user, **validated_data)
        if member_ids:
            friends = Friend.objects.filter(user=user, id__in=member_ids)
            for friend in friends:
                FriendGroupMapping.objects.get_or_create(group=group, friend=friend)
        return group


class SplitParticipantInputSerializer(serializers.Serializer):
    is_self = serializers.BooleanField(default=False)
    friend_id = serializers.UUIDField(required=False, allow_null=True)
    share_amount = serializers.DecimalField(
        max_digits=12,
        decimal_places=2,
        required=False,
        min_value=Decimal('0.00'),
    )


class SplitPreviewSerializer(serializers.Serializer):
    transaction_id = serializers.UUIDField()
    group_id = serializers.UUIDField(required=False, allow_null=True)
    split_mode = serializers.ChoiceField(
        choices=SplitModeChoices.choices,
        default=SplitModeChoices.EQUAL,
    )
    include_self = serializers.BooleanField(default=True)
    participants = SplitParticipantInputSerializer(many=True)
    note = serializers.CharField(required=False, allow_blank=True, default='')


class SplitConfirmSerializer(SplitPreviewSerializer):
    explicit_confirmation = serializers.BooleanField()
    idempotency_key = serializers.CharField(
        max_length=128, required=False, allow_blank=True, allow_null=True
    )


class ExpenseConfirmationParticipantSerializer(serializers.ModelSerializer):
    participant_id = serializers.SerializerMethodField()

    class Meta:
        model = ExpenseConfirmationParticipant
        fields = ('id', 'participant_id', 'is_self', 'participant_name', 'share_amount')

    def get_participant_id(self, obj):
        return 'self' if obj.is_self else (str(obj.friend_id) if obj.friend_id else '')


class ExpenseStatusLogSerializer(serializers.ModelSerializer):
    class Meta:
        model = ExpenseStatusLog
        fields = ('id', 'from_status', 'to_status', 'message', 'changed_at')


class ExpenseConfirmationSerializer(serializers.ModelSerializer):
    group_name = serializers.CharField(source='group.name', read_only=True, allow_null=True)
    merchant_name = serializers.CharField(source='transaction.merchant_name', read_only=True)
    participants = ExpenseConfirmationParticipantSerializer(many=True, read_only=True)
    status_logs = ExpenseStatusLogSerializer(many=True, read_only=True)

    class Meta:
        model = ExpenseConfirmation
        fields = (
            'id',
            'transaction',
            'merchant_name',
            'group',
            'group_name',
            'split_mode',
            'include_self',
            'total_amount',
            'expense_status',
            'explicit_confirmation',
            'idempotency_key',
            'is_simulated',
            'external_splitwise_expense_id',
            'error_message',
            'note',
            'participants',
            'status_logs',
            'confirmed_at',
            'created_at',
        )
