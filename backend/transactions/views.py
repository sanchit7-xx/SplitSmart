from rest_framework import generics, permissions, status
from rest_framework.response import Response
from rest_framework.views import APIView
from .filters import TransactionFilter
from .models import SplitStatusChoices, Transaction, TransactionStatusLog
from .pipeline import (
    IncomingTransactionPayload,
    build_transaction_review_payload,
    process_incoming_transaction,
)
from .serializers import (
    TransactionSerializer,
    TransactionStatusUpdateSerializer,
    UnifiedTransactionIngestSerializer,
)


class TransactionListCreateView(generics.ListCreateAPIView):
    serializer_class = TransactionSerializer
    permission_classes = (permissions.IsAuthenticated,)
    filterset_class = TransactionFilter
    search_fields = ('merchant_name', 'raw_merchant_descriptor', 'category', 'notes')
    ordering_fields = ('occurred_at', 'amount', 'created_at')
    ordering = ('-occurred_at', '-created_at')

    def get_queryset(self):
        return (
            Transaction.objects.filter(user=self.request.user)
            .select_related('merchant')
            .prefetch_related(
                'status_logs',
                'expense_confirmations__group',
                'expense_confirmations__participants',
            )
        )


class TransactionDetailView(generics.RetrieveUpdateDestroyAPIView):
    serializer_class = TransactionSerializer
    permission_classes = (permissions.IsAuthenticated,)

    def get_queryset(self):
        return (
            Transaction.objects.filter(user=self.request.user)
            .select_related('merchant')
            .prefetch_related(
                'status_logs',
                'expense_confirmations__group',
                'expense_confirmations__participants',
            )
        )


class TransactionStatusTransitionView(APIView):
    permission_classes = (permissions.IsAuthenticated,)

    def post(self, request, pk):
        tx = Transaction.objects.filter(id=pk, user=request.user).first()
        if not tx:
            return Response(
                {'detail': 'Transaction not found.'},
                status=status.HTTP_404_NOT_FOUND,
            )

        serializer = TransactionStatusUpdateSerializer(
            data=request.data,
            context={'transaction': tx},
        )
        serializer.is_valid(raise_exception=True)

        old_status = tx.status
        new_status = serializer.validated_data['status']
        reason = serializer.validated_data.get('reason', '')

        tx.status = new_status
        tx.save(update_fields=['status', 'updated_at'])

        TransactionStatusLog.objects.create(
            transaction=tx,
            from_status=old_status,
            to_status=new_status,
            reason=reason,
            changed_by=request.user,
        )
        return Response(TransactionSerializer(tx).data, status=status.HTTP_200_OK)


class TransactionMarkPersonalView(APIView):
    permission_classes = (permissions.IsAuthenticated,)

    def post(self, request, pk):
        tx = Transaction.objects.filter(id=pk, user=request.user).first()
        if not tx:
            return Response(
                {'detail': 'Transaction not found.'},
                status=status.HTTP_404_NOT_FOUND,
            )

        tx.split_status = SplitStatusChoices.PERSONAL
        tx.save(update_fields=['split_status', 'updated_at'])
        return Response(TransactionSerializer(tx).data, status=status.HTTP_200_OK)


class UnifiedTransactionIngestView(APIView):
    """
    Phase 7 unified ingestion endpoint for all transaction sources (Android notification,
    international bank aggregation, manual entry). Always runs dedup + merchant resolution +
    ranked friend suggestions and NEVER auto-creates a Splitwise expense.
    """

    permission_classes = (permissions.IsAuthenticated,)

    def post(self, request):
        serializer = UnifiedTransactionIngestSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        v = serializer.validated_data

        result = process_incoming_transaction(
            IncomingTransactionPayload(
                user=request.user,
                merchant_name=v['merchant_name'],
                amount=v['amount'],
                currency=v['currency'],
                occurred_at=v.get('occurred_at'),
                payment_method=v['payment_method'],
                category=v['category'],
                detection_source=v['detection_source'],
                status=v['status'],
                raw_merchant_descriptor=v.get('raw_merchant_descriptor', ''),
                notes=v.get('notes', ''),
                external_reference=v.get('external_reference'),
                allow_cross_source_dedup=v.get('allow_cross_source_dedup', True),
            )
        )

        http_code = status.HTTP_201_CREATED if result.created else status.HTTP_200_OK
        return Response(
            {
                'created': result.created,
                'duplicate': result.duplicate,
                'duplicate_reason': result.duplicate_reason,
                'status_transitioned': result.status_transitioned,
                'old_status': result.old_status,
                'new_status': result.new_status,
                'requires_explicit_confirmation': True,
                'expense_created': False,
                'transaction': TransactionSerializer(result.transaction).data,
                'review': build_transaction_review_payload(request.user, result.transaction),
            },
            status=http_code,
        )


class TransactionReviewView(APIView):
    """
    Returns the unified mobile review payload for a transaction: details, resolved merchant,
    ranked friend suggestions, group preset, and Splitwise expense status.
    """

    permission_classes = (permissions.IsAuthenticated,)

    def get(self, request, pk):
        tx = (
            Transaction.objects.filter(id=pk, user=request.user)
            .select_related('merchant')
            .prefetch_related('status_logs', 'expense_confirmations__group', 'expense_confirmations__participants')
            .first()
        )
        if not tx:
            return Response(
                {'detail': 'Transaction not found.'},
                status=status.HTTP_404_NOT_FOUND,
            )
        return Response(
            {
                'transaction': TransactionSerializer(tx).data,
                'review': build_transaction_review_payload(request.user, tx),
            },
            status=status.HTTP_200_OK,
        )
