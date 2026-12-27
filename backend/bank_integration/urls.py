from django.urls import path
from .views import (
    BankConnectionDisconnectView,
    BankConnectionListCreateView,
    BankConnectionSyncView,
    BankMockSyncView,
    BankProviderCoverageCheckView,
    BankProvidersForCountryView,
    BankWebhookView,
    PlaidLinkTokenCreateView,
    PlaidPublicTokenExchangeView,
    TrueLayerAuthorizeView,
    TrueLayerCallbackView,
    TrueLayerExchangeView,
)

urlpatterns = [
    path('bank/providers/', BankProvidersForCountryView.as_view(), name='bank-providers'),
    path('bank/providers/coverage/', BankProviderCoverageCheckView.as_view(), name='bank-provider-coverage'),
    path('bank/plaid/link-token/', PlaidLinkTokenCreateView.as_view(), name='bank-plaid-link-token'),
    path('bank/plaid/exchange/', PlaidPublicTokenExchangeView.as_view(), name='bank-plaid-exchange'),
    path('bank/truelayer/authorize/', TrueLayerAuthorizeView.as_view(), name='bank-truelayer-authorize'),
    path('bank/truelayer/callback/', TrueLayerCallbackView.as_view(), name='bank-truelayer-callback'),
    path('bank/truelayer/exchange/', TrueLayerExchangeView.as_view(), name='bank-truelayer-exchange'),
    path('bank/connections/', BankConnectionListCreateView.as_view(), name='bank-connections'),
    path('bank/connections/<uuid:pk>/sync/', BankConnectionSyncView.as_view(), name='bank-sync'),
    path('bank/connections/<uuid:pk>/disconnect/', BankConnectionDisconnectView.as_view(), name='bank-disconnect'),
    path('bank/connections/<uuid:pk>/mock-sync/', BankMockSyncView.as_view(), name='bank-mock-sync'),
    path('bank/webhooks/<str:provider>/', BankWebhookView.as_view(), name='bank-webhook'),
]
