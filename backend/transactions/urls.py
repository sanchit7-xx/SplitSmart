from django.urls import path
from .views import (
    TransactionDetailView,
    TransactionListCreateView,
    TransactionMarkPersonalView,
    TransactionReviewView,
    TransactionStatusTransitionView,
    UnifiedTransactionIngestView,
)

urlpatterns = [
    path('transactions/', TransactionListCreateView.as_view(), name='transaction-list'),
    path(
        'transactions/ingest/',
        UnifiedTransactionIngestView.as_view(),
        name='transaction-ingest',
    ),
    path('transactions/<uuid:pk>/', TransactionDetailView.as_view(), name='transaction-detail'),
    path(
        'transactions/<uuid:pk>/review/',
        TransactionReviewView.as_view(),
        name='transaction-review',
    ),
    path(
        'transactions/<uuid:pk>/status/',
        TransactionStatusTransitionView.as_view(),
        name='transaction-status',
    ),
    path(
        'transactions/<uuid:pk>/mark-personal/',
        TransactionMarkPersonalView.as_view(),
        name='transaction-mark-personal',
    ),
]
