from django.utils import timezone
from rest_framework import generics, permissions, status
from rest_framework.exceptions import NotFound
from rest_framework.response import Response
from rest_framework.views import APIView
from transactions.models import DetectionSourceChoices, Transaction
from transactions.pipeline import (
    IncomingTransactionPayload,
    build_transaction_review_payload,
    process_incoming_transaction,
)
from transactions.serializers import TransactionSerializer
from .models import DetectedPaymentEvent, DetectionEventStatusChoices
from .serializers import (
    AndroidNotificationIngestSerializer,
    DetectedPaymentEventSerializer,
    PaymentDetectionIngestSerializer,
)
from .services import (
    compute_notification_fingerprint,
    parse_android_payment_notification,
    parse_payment_message,
)


def _build_action_notification(event: DetectedPaymentEvent, tx: Transaction | None) -> dict | None:
    if tx and event.detection_status == DetectionEventStatusChoices.PARSED:
        return {
            'title': f'Split {tx.currency} {tx.amount} at {tx.merchant_name}?',
            'body': 'Tap to review and choose friends. No Splitwise expense is created automatically.',
            'deep_link': f'splitsmart://transactions/{tx.id}',
            'action_type': 'split_review',
        }
    if event.needs_attention:
        return {
            'title': 'Review detected payment notification',
            'body': event.error_message or 'Some details were missing. Tap to enter manually.',
            'deep_link': 'splitsmart://manual-transaction',
            'action_type': 'manual_fallback',
        }
    return None


class DetectedPaymentEventListView(generics.ListAPIView):
    serializer_class = DetectedPaymentEventSerializer
    permission_classes = (permissions.IsAuthenticated,)
    filterset_fields = ('source', 'source_app', 'detection_status', 'needs_attention')

    def get_queryset(self):
        return DetectedPaymentEvent.objects.filter(user=self.request.user)


class DetectedPaymentEventDismissView(APIView):
    permission_classes = (permissions.IsAuthenticated,)

    def post(self, request, pk):
        event = DetectedPaymentEvent.objects.filter(id=pk, user=request.user).first()
        if not event:
            raise NotFound('Detection event not found.')
        event.needs_attention = False
        event.save(update_fields=['needs_attention'])
        return Response(DetectedPaymentEventSerializer(event).data)


class AndroidNotificationTestParseView(APIView):
    """Dry-run parser endpoint to validate sample notifications without writing to DB."""

    permission_classes = (permissions.IsAuthenticated,)

    def post(self, request):
        serializer = AndroidNotificationIngestSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        parsed = parse_android_payment_notification(
            package_name=serializer.validated_data['package_name'],
            title=serializer.validated_data.get('title', ''),
            text=serializer.validated_data.get('text', ''),
        )
        return Response(
            {
                **parsed,
                'amount': str(parsed['amount']) if parsed['amount'] is not None else None,
            }
        )


class AndroidNotificationIngestView(APIView):
    """
    Ingests notifications from the Kotlin NotificationListenerService for supported
    Indian payment apps (Google Pay, PhonePe, Paytm). Never auto-creates Splitwise expenses.
    """

    permission_classes = (permissions.IsAuthenticated,)

    def post(self, request):
        serializer = AndroidNotificationIngestSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        pkg = serializer.validated_data['package_name']
        title = serializer.validated_data.get('title', '')
        text = serializer.validated_data.get('text', '')
        posted_at = serializer.validated_data.get('posted_at') or timezone.now()
        raw_payload = f'{title}\n{text}'.strip()

        parsed = parse_android_payment_notification(
            package_name=pkg,
            title=title,
            text=text,
        )
        ext_ref = parsed['external_reference'] or serializer.validated_data.get(
            'external_reference', ''
        )
        fingerprint = serializer.validated_data.get('fingerprint') or compute_notification_fingerprint(
            user_id=request.user.id,
            package_name=pkg,
            title=title,
            text=text,
            external_reference=ext_ref,
            posted_at=posted_at,
        )

        # Fingerprint deduplication (prevents duplicate listener callbacks)
        existing_event = DetectedPaymentEvent.objects.filter(
            user=request.user,
            notification_fingerprint=fingerprint,
        ).first()
        if existing_event:
            dup_event = DetectedPaymentEvent.objects.create(
                user=request.user,
                source=DetectionSourceChoices.UPI_NOTIFICATION,
                source_app=parsed['source_app'],
                source_package=pkg,
                parser_version=parsed['parser_version'],
                notification_title=title[:255],
                raw_payload=raw_payload,
                notification_posted_at=posted_at,
                notification_fingerprint=fingerprint,
                parsed_merchant_text=parsed['merchant_text'],
                parsed_amount=parsed['amount'],
                currency=parsed['currency'],
                parsed_payment_method=parsed['payment_method'],
                external_reference=ext_ref,
                confidence=parsed['confidence'],
                needs_attention=False,
                linked_transaction=existing_event.linked_transaction,
                detection_status=DetectionEventStatusChoices.DUPLICATE_SKIPPED,
                error_message='Duplicate notification fingerprint skipped.',
            )
            return Response(
                {
                    'created': False,
                    'duplicate': True,
                    'needs_attention': False,
                    'action_notification': None,
                    'event': DetectedPaymentEventSerializer(dup_event).data,
                    'transaction': (
                        TransactionSerializer(existing_event.linked_transaction).data
                        if existing_event.linked_transaction
                        else None
                    ),
                },
                status=status.HTTP_200_OK,
            )

        # Non-successful outcomes (failed payment, ambiguous, incomplete, unsupported, ignored, parse error)
        if parsed['outcome'] != 'parsed':
            event = DetectedPaymentEvent.objects.create(
                user=request.user,
                source=DetectionSourceChoices.UPI_NOTIFICATION,
                source_app=parsed['source_app'],
                source_package=pkg,
                parser_version=parsed['parser_version'],
                notification_title=title[:255],
                raw_payload=raw_payload,
                notification_posted_at=posted_at,
                notification_fingerprint=fingerprint,
                parsed_merchant_text=parsed['merchant_text'],
                parsed_amount=parsed['amount'],
                currency=parsed['currency'],
                parsed_payment_method=parsed['payment_method'],
                external_reference=ext_ref,
                confidence=parsed['confidence'],
                needs_attention=parsed['needs_attention'],
                detection_status=parsed['outcome'],
                error_message=parsed['error'][:255],
            )
            return Response(
                {
                    'created': False,
                    'duplicate': False,
                    'needs_attention': event.needs_attention,
                    'action_notification': _build_action_notification(event, None),
                    'event': DetectedPaymentEventSerializer(event).data,
                    'transaction': None,
                },
                status=status.HTTP_200_OK,
            )

        result = process_incoming_transaction(
            IncomingTransactionPayload(
                user=request.user,
                merchant_name=parsed['merchant_text'],
                amount=parsed['amount'],
                currency=parsed['currency'],
                occurred_at=posted_at,
                payment_method=parsed['payment_method'],
                detection_source=DetectionSourceChoices.UPI_NOTIFICATION,
                status='posted',
                raw_merchant_descriptor=parsed['merchant_text'],
                notes=f'Detected from {parsed["source_app"].upper()} notification (v{parsed["parser_version"]})',
                external_reference=ext_ref or None,
                allow_cross_source_dedup=True,
            )
        )
        tx = result.transaction
        merchant = result.merchant

        if result.duplicate:
            event = DetectedPaymentEvent.objects.create(
                user=request.user,
                source=DetectionSourceChoices.UPI_NOTIFICATION,
                source_app=parsed['source_app'],
                source_package=pkg,
                parser_version=parsed['parser_version'],
                notification_title=title[:255],
                raw_payload=raw_payload,
                notification_posted_at=posted_at,
                notification_fingerprint=fingerprint,
                parsed_merchant_text=parsed['merchant_text'],
                parsed_amount=parsed['amount'],
                currency=parsed['currency'],
                parsed_payment_method=parsed['payment_method'],
                external_reference=ext_ref,
                confidence=parsed['confidence'],
                needs_attention=False,
                resolved_merchant=merchant,
                linked_transaction=tx,
                detection_status=DetectionEventStatusChoices.DUPLICATE_SKIPPED,
                error_message=f'Matching transaction already exists ({result.duplicate_reason}).',
            )
            return Response(
                {
                    'created': False,
                    'duplicate': True,
                    'duplicate_reason': result.duplicate_reason,
                    'needs_attention': False,
                    'action_notification': None,
                    'event': DetectedPaymentEventSerializer(event).data,
                    'transaction': TransactionSerializer(tx).data,
                    'review': build_transaction_review_payload(request.user, tx),
                },
                status=status.HTTP_200_OK,
            )

        event = DetectedPaymentEvent.objects.create(
            user=request.user,
            source=DetectionSourceChoices.UPI_NOTIFICATION,
            source_app=parsed['source_app'],
            source_package=pkg,
            parser_version=parsed['parser_version'],
            notification_title=title[:255],
            raw_payload=raw_payload,
            notification_posted_at=posted_at,
            notification_fingerprint=fingerprint,
            parsed_merchant_text=parsed['merchant_text'],
            parsed_amount=parsed['amount'],
            currency=parsed['currency'],
            parsed_payment_method=parsed['payment_method'],
            external_reference=ext_ref,
            confidence=parsed['confidence'],
            needs_attention=False,
            resolved_merchant=merchant,
            linked_transaction=tx,
            detection_status=DetectionEventStatusChoices.PARSED,
        )
        return Response(
            {
                'created': result.created,
                'duplicate': False,
                'status_transitioned': result.status_transitioned,
                'needs_attention': False,
                'requires_explicit_confirmation': True,
                'action_notification': _build_action_notification(event, tx),
                'event': DetectedPaymentEventSerializer(event).data,
                'transaction': TransactionSerializer(tx).data,
                'review': build_transaction_review_payload(request.user, tx),
            },
            status=status.HTTP_201_CREATED if result.created else status.HTTP_200_OK,
        )


class PaymentDetectionIngestView(APIView):
    """Legacy generic SMS/UPI text ingestion endpoint."""

    permission_classes = (permissions.IsAuthenticated,)

    def post(self, request):
        serializer = PaymentDetectionIngestSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        raw_payload = serializer.validated_data['raw_payload']
        source = serializer.validated_data['source']
        occurred_at = serializer.validated_data.get('occurred_at') or timezone.now()

        parsed = parse_payment_message(raw_payload)
        if not parsed['ok']:
            event = DetectedPaymentEvent.objects.create(
                user=request.user,
                source=source,
                raw_payload=raw_payload,
                needs_attention=True,
                detection_status=DetectionEventStatusChoices.FAILED,
                error_message=parsed['error'],
            )
            return Response(
                {
                    'detail': parsed['error'],
                    'event': DetectedPaymentEventSerializer(event).data,
                },
                status=status.HTTP_400_BAD_REQUEST,
            )

        ext_ref = parsed['external_reference'] or None
        result = process_incoming_transaction(
            IncomingTransactionPayload(
                user=request.user,
                merchant_name=parsed['merchant_text'],
                amount=parsed['amount'],
                currency='INR',
                occurred_at=occurred_at,
                payment_method=parsed['payment_method'],
                detection_source=source,
                status=parsed['tx_status'],
                raw_merchant_descriptor=parsed['merchant_text'],
                external_reference=ext_ref,
                allow_cross_source_dedup=True,
            )
        )
        tx = result.transaction
        merchant = result.merchant

        if result.duplicate:
            event = DetectedPaymentEvent.objects.create(
                user=request.user,
                source=source,
                raw_payload=raw_payload,
                parsed_merchant_text=parsed['merchant_text'],
                parsed_amount=parsed['amount'],
                parsed_payment_method=parsed['payment_method'],
                external_reference=parsed['external_reference'],
                resolved_merchant=merchant,
                linked_transaction=tx,
                detection_status=DetectionEventStatusChoices.DUPLICATE_SKIPPED,
                error_message=f'Duplicate skipped ({result.duplicate_reason}).',
            )
            return Response(
                {
                    'created': False,
                    'duplicate': True,
                    'duplicate_reason': result.duplicate_reason,
                    'event': DetectedPaymentEventSerializer(event).data,
                    'transaction': TransactionSerializer(tx).data,
                    'review': build_transaction_review_payload(request.user, tx),
                },
                status=status.HTTP_200_OK,
            )

        event = DetectedPaymentEvent.objects.create(
            user=request.user,
            source=source,
            raw_payload=raw_payload,
            parsed_merchant_text=parsed['merchant_text'],
            parsed_amount=parsed['amount'],
            parsed_payment_method=parsed['payment_method'],
            external_reference=parsed['external_reference'],
            resolved_merchant=merchant,
            linked_transaction=tx,
            detection_status=DetectionEventStatusChoices.PARSED,
        )
        return Response(
            {
                'created': result.created,
                'duplicate': False,
                'requires_explicit_confirmation': True,
                'event': DetectedPaymentEventSerializer(event).data,
                'transaction': TransactionSerializer(tx).data,
                'review': build_transaction_review_payload(request.user, tx),
            },
            status=status.HTTP_201_CREATED if result.created else status.HTTP_200_OK,
        )
