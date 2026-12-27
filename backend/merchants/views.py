from rest_framework import generics, permissions, status
from rest_framework.response import Response
from rest_framework.views import APIView
from .models import Merchant, MerchantAlias
from .serializers import (
    MerchantAliasSerializer,
    MerchantResolveSerializer,
    MerchantSerializer,
)
from .services import resolve_or_create_merchant


class MerchantListCreateView(generics.ListCreateAPIView):
    queryset = Merchant.objects.prefetch_related('aliases').all()
    serializer_class = MerchantSerializer
    permission_classes = (permissions.IsAuthenticated,)
    search_fields = ('name', 'normalized_name', 'aliases__alias_text')
    filterset_fields = ('default_category', 'is_verified')


class MerchantAliasListCreateView(generics.ListCreateAPIView):
    queryset = MerchantAlias.objects.select_related('merchant').all()
    serializer_class = MerchantAliasSerializer
    permission_classes = (permissions.IsAuthenticated,)
    search_fields = ('alias_text', 'normalized_alias', 'merchant__name')
    filterset_fields = ('merchant',)


class MerchantResolveView(APIView):
    permission_classes = (permissions.IsAuthenticated,)

    def post(self, request):
        serializer = MerchantResolveSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        merchant, created = resolve_or_create_merchant(
            raw_name=serializer.validated_data['raw_name'],
            default_category=serializer.validated_data.get('default_category', 'Others'),
        )
        return Response(
            {
                'created': created,
                'merchant': MerchantSerializer(merchant).data,
            },
            status=status.HTTP_201_CREATED if created else status.HTTP_200_OK,
        )
