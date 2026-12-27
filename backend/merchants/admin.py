from django.contrib import admin
from .models import Merchant, MerchantAlias


class MerchantAliasInline(admin.TabularInline):
    model = MerchantAlias
    extra = 1


@admin.register(Merchant)
class MerchantAdmin(admin.ModelAdmin):
    list_display = ('name', 'default_category', 'location', 'is_verified')
    list_filter = ('default_category', 'is_verified')
    search_fields = ('name', 'normalized_name')
    inlines = [MerchantAliasInline]


@admin.register(MerchantAlias)
class MerchantAliasAdmin(admin.ModelAdmin):
    list_display = ('alias_text', 'merchant', 'normalized_alias')
    search_fields = ('alias_text', 'merchant__name')
