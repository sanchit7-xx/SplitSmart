from django.urls import path
from .views import (
    AndroidNotificationIngestView,
    AndroidNotificationTestParseView,
    DetectedPaymentEventDismissView,
    DetectedPaymentEventListView,
    PaymentDetectionIngestView,
)

urlpatterns = [
    path('detection/events/', DetectedPaymentEventListView.as_view(), name='detection-events'),
    path(
        'detection/events/<uuid:pk>/dismiss/',
        DetectedPaymentEventDismissView.as_view(),
        name='detection-event-dismiss',
    ),
    path(
        'detection/android-notification/',
        AndroidNotificationIngestView.as_view(),
        name='detection-android-notification',
    ),
    path(
        'detection/test-parse/',
        AndroidNotificationTestParseView.as_view(),
        name='detection-test-parse',
    ),
    path('detection/ingest/', PaymentDetectionIngestView.as_view(), name='detection-ingest'),
]
