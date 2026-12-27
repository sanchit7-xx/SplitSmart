from django.contrib import admin
from django.db import connection
from django.urls import include, path
from drf_spectacular.views import SpectacularAPIView, SpectacularSwaggerView
from rest_framework import permissions, status
from rest_framework.response import Response
from rest_framework.views import APIView


class HealthCheckView(APIView):
    permission_classes = (permissions.AllowAny,)

    def get(self, request):
        with connection.cursor() as cursor:
            cursor.execute('SELECT 1')
        return Response({'status': 'ok', 'database': 'postgresql'}, status=status.HTTP_200_OK)


urlpatterns = [
    path('admin/', admin.site.urls),
    path('api/health/', HealthCheckView.as_view(), name='health-check'),
    path('api/schema/', SpectacularAPIView.as_view(), name='api-schema'),
    path('api/docs/', SpectacularSwaggerView.as_view(url_name='api-schema'), name='api-docs'),
    path('api/', include('accounts.urls')),
    path('api/', include('merchants.urls')),
    path('api/', include('transactions.urls')),
    path('api/', include('splitwise.urls')),
    path('api/', include('suggestions.urls')),
    path('api/', include('bank_integration.urls')),
    path('api/', include('payment_detection.urls')),
    path('api/', include('analytics.urls')),
]
