from datetime import timedelta
from django.utils import timezone
import django_filters
from .models import Transaction


class TransactionFilter(django_filters.FilterSet):
    date_from = django_filters.IsoDateTimeFilter(field_name='occurred_at', lookup_expr='gte')
    date_to = django_filters.IsoDateTimeFilter(field_name='occurred_at', lookup_expr='lte')
    date_range = django_filters.CharFilter(method='filter_date_range')

    class Meta:
        model = Transaction
        fields = (
            'category',
            'split_status',
            'status',
            'payment_method',
            'detection_source',
        )

    def filter_date_range(self, queryset, name, value):
        now = timezone.localtime(timezone.now())
        if value == 'today':
            start = now.replace(hour=0, minute=0, second=0, microsecond=0)
            return queryset.filter(occurred_at__gte=start)
        if value == 'week':
            start = (now - timedelta(days=6)).replace(hour=0, minute=0, second=0, microsecond=0)
            return queryset.filter(occurred_at__gte=start)
        if value == 'month':
            start = now.replace(day=1, hour=0, minute=0, second=0, microsecond=0)
            return queryset.filter(occurred_at__gte=start)
        return queryset
