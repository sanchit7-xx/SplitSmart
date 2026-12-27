from django.contrib import admin
from .models import (
    ExpenseConfirmation,
    ExpenseConfirmationParticipant,
    ExpenseStatusLog,
    Friend,
    FriendGroupMapping,
    SplitwiseConnection,
    SplitwiseGroup,
)


@admin.register(SplitwiseConnection)
class SplitwiseConnectionAdmin(admin.ModelAdmin):
    list_display = ('user', 'status', 'splitwise_user_id', 'last_synced_at', 'updated_at')
    exclude = ('encrypted_access_token', 'encrypted_refresh_token')


@admin.register(Friend)
class FriendAdmin(admin.ModelAdmin):
    list_display = ('name', 'user', 'splitwise_status', 'net_balance', 'last_activity_at')
    search_fields = ('name', 'email', 'phone', 'user__email')


@admin.register(SplitwiseGroup)
class SplitwiseGroupAdmin(admin.ModelAdmin):
    list_display = ('name', 'user', 'group_type', 'created_at')


@admin.register(FriendGroupMapping)
class FriendGroupMappingAdmin(admin.ModelAdmin):
    list_display = ('group', 'friend', 'joined_at')


class ParticipantInline(admin.TabularInline):
    model = ExpenseConfirmationParticipant
    extra = 0


@admin.register(ExpenseConfirmation)
class ExpenseConfirmationAdmin(admin.ModelAdmin):
    list_display = (
        'transaction',
        'user',
        'split_mode',
        'total_amount',
        'expense_status',
        'is_simulated',
        'created_at',
    )
    inlines = [ParticipantInline]


@admin.register(ExpenseStatusLog)
class ExpenseStatusLogAdmin(admin.ModelAdmin):
    list_display = ('confirmation', 'from_status', 'to_status', 'changed_at')
