from django.urls import path
from .views import AnalyticsSummaryView, DashboardSummaryView

urlpatterns = [
    path('analytics/dashboard/', DashboardSummaryView.as_view(), name='analytics-dashboard'),
    path('analytics/summary/', AnalyticsSummaryView.as_view(), name='analytics-summary'),
]
