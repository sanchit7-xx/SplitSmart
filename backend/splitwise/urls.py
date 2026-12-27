from django.urls import path
from .views import (
    ExpenseConfirmationListCreateView,
    FriendDetailView,
    FriendListCreateView,
    SplitPreviewView,
    SplitwiseConnectionView,
    SplitwiseDisconnectView,
    SplitwiseGroupListCreateView,
    SplitwiseOAuthAuthorizeView,
    SplitwiseOAuthCallbackView,
    SplitwiseOAuthExchangeView,
    SplitwisePersonalTokenConnectView,
    SplitwiseSyncView,
)

urlpatterns = [
    path('splitwise/connection/', SplitwiseConnectionView.as_view(), name='splitwise-connection'),
    path(
        'splitwise/connection/personal-token/',
        SplitwisePersonalTokenConnectView.as_view(),
        name='splitwise-personal-token',
    ),
    path(
        'splitwise/oauth/authorize/',
        SplitwiseOAuthAuthorizeView.as_view(),
        name='splitwise-oauth-authorize',
    ),
    path(
        'splitwise/oauth/callback/',
        SplitwiseOAuthCallbackView.as_view(),
        name='splitwise-oauth-callback',
    ),
    path(
        'splitwise/oauth/exchange/',
        SplitwiseOAuthExchangeView.as_view(),
        name='splitwise-oauth-exchange',
    ),
    path(
        'splitwise/oauth/disconnect/',
        SplitwiseDisconnectView.as_view(),
        name='splitwise-disconnect',
    ),
    path('splitwise/sync/', SplitwiseSyncView.as_view(), name='splitwise-sync'),
    path('splitwise/friends/', FriendListCreateView.as_view(), name='splitwise-friend-list'),
    path('splitwise/friends/<uuid:pk>/', FriendDetailView.as_view(), name='splitwise-friend-detail'),
    path('splitwise/groups/', SplitwiseGroupListCreateView.as_view(), name='splitwise-group-list'),
    path('splitwise/confirmations/preview/', SplitPreviewView.as_view(), name='splitwise-preview'),
    path(
        'splitwise/confirmations/',
        ExpenseConfirmationListCreateView.as_view(),
        name='splitwise-confirmations',
    ),
]
