from django.urls import path
from .views import (
    MerchantAliasListCreateView,
    MerchantListCreateView,
    MerchantResolveView,
)

urlpatterns = [
    path('merchants/', MerchantListCreateView.as_view(), name='merchant-list'),
    path('merchants/aliases/', MerchantAliasListCreateView.as_view(), name='merchant-alias-list'),
    path('merchants/resolve/', MerchantResolveView.as_view(), name='merchant-resolve'),
]
