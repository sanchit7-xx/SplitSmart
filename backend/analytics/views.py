from datetime import date, datetime
from django.utils import timezone
from rest_framework import permissions
from rest_framework.response import Response
from rest_framework.views import APIView
from .services import compute_analytics_summary, compute_dashboard_summary


def _parse_reference_dt(request):
    ref_str = request.query_params.get('reference_date')
    if not ref_str:
        return None
    try:
        parsed = datetime.fromisoformat(ref_str)
        if timezone.is_naive(parsed):
            parsed = timezone.make_aware(parsed, timezone.get_current_timezone())
        return parsed
    except ValueError:
        return None


def _parse_date_param(request, key: str) -> date | None:
    raw = request.query_params.get(key)
    if not raw:
        return None
    try:
        return date.fromisoformat(raw.strip())
    except ValueError:
        return None


class DashboardSummaryView(APIView):
    permission_classes = (permissions.IsAuthenticated,)

    def get(self, request):
        data = compute_dashboard_summary(
            request.user,
            reference_dt=_parse_reference_dt(request),
        )
        return Response(data)


class AnalyticsSummaryView(APIView):
    permission_classes = (permissions.IsAuthenticated,)

    def get(self, request):
        scope = request.query_params.get('scope', 'month')
        if scope not in ('today', 'week', 'month', '3months', 'year', 'all'):
            scope = 'month'
        currency = request.query_params.get('currency') or None
        data = compute_analytics_summary(
            request.user,
            scope=scope,
            reference_dt=_parse_reference_dt(request),
            date_from=_parse_date_param(request, 'date_from'),
            date_to=_parse_date_param(request, 'date_to'),
            currency=currency,
        )
        return Response(data)
