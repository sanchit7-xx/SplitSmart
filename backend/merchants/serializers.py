from rest_framework import serializers
from .models import Merchant, MerchantAlias


class MerchantAliasSerializer(serializers.ModelSerializer):
    merchant_name = serializers.CharField(source='merchant.name', read_only=True)

    class Meta:
        model = MerchantAlias
        fields = ('id', 'merchant', 'merchant_name', 'alias_text', 'normalized_alias')
        read_only_fields = ('id', 'merchant_name', 'normalized_alias')


class MerchantSerializer(serializers.ModelSerializer):
    aliases = MerchantAliasSerializer(many=True, read_only=True)

    class Meta:
        model = Merchant
        fields = (
            'id',
            'name',
            'default_category',
            'location',
            'is_verified',
            'aliases',
        )


class MerchantResolveSerializer(serializers.Serializer):
    raw_name = serializers.CharField(max_length=200)
    default_category = serializers.CharField(max_length=32, required=False, default='Others')
