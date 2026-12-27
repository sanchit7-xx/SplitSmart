from django.contrib import admin
from .models import (
    MerchantFriendCombination,
    MerchantFriendHistory,
    MerchantFriendStat,
)


@admin.register(MerchantFriendHistory)
class MerchantFriendHistoryAdmin(admin.ModelAdmin):
    list_display = (
        'user',
        'merchant',
        'last_split_mode',
        'last_group',
        'split_count',
        'last_split_at',
    )
    search_fields = ('user__email', 'merchant__name')


@admin.register(MerchantFriendStat)
class MerchantFriendStatAdmin(admin.ModelAdmin):
    list_display = ('user', 'merchant', 'friend', 'selection_count', 'last_selected_at')
    search_fields = ('user__email', 'merchant__name', 'friend__name')


@admin.register(MerchantFriendCombination)
class MerchantFriendCombinationAdmin(admin.ModelAdmin):
    list_display = (
        'user',
        'merchant',
        'group',
        'split_mode',
        'selection_count',
        'last_selected_at',
    )
    search_fields = ('user__email', 'merchant__name', 'group__name')
