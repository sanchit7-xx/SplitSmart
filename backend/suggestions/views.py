from rest_framework import generics, permissions
from rest_framework.exceptions import NotFound
from rest_framework.response import Response
from rest_framework.views import APIView
from transactions.models import Transaction
from .models import MerchantFriendHistory
from .serializers import MerchantFriendHistorySerializer
from .services import get_ranked_suggestions_for_merchant


class MerchantHistoryListView(generics.ListAPIView):
    serializer_class = MerchantFriendHistorySerializer
    permission_classes = (permissions.IsAuthenticated,)

    def get_queryset(self):
        return (
            MerchantFriendHistory.objects.filter(user=self.request.user)
            .select_related('merchant', 'last_group')
            .prefetch_related('friends')
        )


class TransactionSuggestionView(APIView):
    permission_classes = (permissions.IsAuthenticated,)

    def get(self, request, transaction_id):
        tx = Transaction.objects.select_related('merchant').filter(
            id=transaction_id,
            user=request.user,
        ).first()
        if not tx:
            raise NotFound('Transaction not found.')

        ranked = get_ranked_suggestions_for_merchant(
            user=request.user,
            merchant=tx.merchant,
            merchant_name=tx.merchant_name,
        )
        history = None
        if ranked['merchant_id']:
            history = (
                MerchantFriendHistory.objects.filter(
                    user=request.user,
                    merchant_id=ranked['merchant_id'],
                )
                .select_related('merchant', 'last_group')
                .prefetch_related('friends')
                .first()
            )

        return Response(
            {
                'transaction_id': str(tx.id),
                'merchant_id': ranked['merchant_id'],
                'merchant_name': ranked['merchant_name'] or tx.merchant_name,
                'has_history': ranked['has_history'],
                'preselected_friend_ids': ranked['preselected_friend_ids'],
                'suggested_group_id': ranked['suggested_group_id'],
                'suggested_group_name': ranked['suggested_group_name'],
                'suggested_split_mode': ranked['suggested_split_mode'],
                'history': MerchantFriendHistorySerializer(history).data if history else None,
                'suggested_friends': ranked['suggested_friends'],
                'suggested_combinations': ranked['suggested_combinations'],
            }
        )


class MerchantNameSuggestionView(APIView):
    permission_classes = (permissions.IsAuthenticated,)

    def get(self, request):
        merchant_name = (request.query_params.get('name') or '').strip()
        ranked = get_ranked_suggestions_for_merchant(
            user=request.user,
            merchant_name=merchant_name,
        )
        return Response(ranked)
