from django.urls import path
from rest_framework_simplejwt.views import TokenRefreshView
from .views import LoginView, LogoutView, ProfileView, RegisterView, SeedDemoDataView

urlpatterns = [
    path('auth/register/', RegisterView.as_view(), name='auth-register'),
    path('auth/login/', LoginView.as_view(), name='auth-login'),
    path('auth/refresh/', TokenRefreshView.as_view(), name='auth-refresh'),
    path('auth/logout/', LogoutView.as_view(), name='auth-logout'),
    path('auth/me/', ProfileView.as_view(), name='auth-me'),
    path('accounts/profile/', ProfileView.as_view(), name='accounts-profile'),
    path('accounts/seed-demo/', SeedDemoDataView.as_view(), name='accounts-seed-demo'),
]
