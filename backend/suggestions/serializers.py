from rest_framework import serializers
from .models import MerchantFriendHistory
from .services import get_ranked_suggestions_for_merchant


class MerchantFriendHistorySerializer(serializers.ModelSerializer):
    merchant_id = serializers.UUIDField(source='merchant.id', read_only=True)
    merchant_name = serializers.CharField(source='merchant.name', read_only=True)
    previously_selected_friend_ids = serializers.SerializerMethodField()
    last_group_id = serializers.UUIDField(source='last_group.id', read_only=True, allow_null=True)
    last_group_name = serializers.CharField(source='last_group.name', read_only=True, allow_null=True)
    ranked_friends = serializers.SerializerMethodField()
    combinations = serializers.SerializerMethodField()

    class Meta:
        model = MerchantFriendHistory
        fields = (
            'id',
            'merchant_id',
            'merchant_name',
            'previously_selected_friend_ids',
            'last_split_mode',
            'last_group_id',
            'last_group_name',
            'split_count',
            'last_split_at',
            'ranked_friends',
            'combinations',
        )

    def _get_ranked(self, obj):
        cache = getattr(obj, '_ranked_cache', None)
        if cache is None:
            cache = get_ranked_suggestions_for_merchant(
                user=obj.user,
                merchant=obj.merchant,
            )
            obj._ranked_cache = cache
        return cache

    def get_previously_selected_friend_ids(self, obj):
        ranked = self._get_ranked(obj)
        if ranked['preselected_friend_ids']:
            return ranked['preselected_friend_ids']
        return [str(f.id) for f in obj.friends.all()]

    def get_ranked_friends(self, obj):
        return self._get_ranked(obj)['suggested_friends']

    def get_combinations(self, obj):
        return self._get_ranked(obj)['suggested_combinations']
