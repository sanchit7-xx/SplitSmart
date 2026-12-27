from django.urls import path
from .views import (
    MerchantHistoryListView,
    MerchantNameSuggestionView,
    TransactionSuggestionView,
)

urlpatterns = [
    path('suggestions/merchants/', MerchantHistoryListView.as_view(), name='suggestion-merchants'),
    path('suggestions/merchant/', MerchantNameSuggestionView.as_view(), name='suggestion-by-name'),
    path(
        'suggestions/transaction/<uuid:transaction_id>/',
        TransactionSuggestionView.as_view(),
        name='suggestion-transaction',
    ),
]
