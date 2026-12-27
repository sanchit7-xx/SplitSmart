from decimal import Decimal
from unittest.mock import patch
from django.urls import reverse
from rest_framework import status
from rest_framework.test import APITestCase
from accounts.models import User
from merchants.models import Merchant, MerchantAlias
from payment_detection.models import DetectedPaymentEvent, DetectionEventStatusChoices
from splitwise.models import ExpenseConfirmation
from transactions.models import Transaction


class DetectionBankAndAnalyticsTests(APITestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            email='detect@splitsmart.in', password='Password@123', username='detect'
        )
        self.client.force_authenticate(user=self.user)
        abc = Merchant.objects.create(name='ABC Grocery', default_category='Grocery')
        MerchantAlias.objects.create(merchant=abc, alias_text='ABC GROCERY BLR')

    def test_sms_detection_dedup_bank_sync_and_analytics(self):
        sms = 'INR 1,200.00 debited via UPI at ABC GROCERY BLR Ref UTR991122'
        first = self.client.post(
            reverse('detection-ingest'),
            {'raw_payload': sms, 'source': 'sms_detection'},
            format='json',
        )
        self.assertEqual(first.status_code, status.HTTP_201_CREATED)
        self.assertTrue(first.data['created'])
        self.assertEqual(first.data['transaction']['merchant_name'], 'ABC Grocery')
        self.assertEqual(first.data['transaction']['category'], 'Grocery')

        # Second identical ingest must deduplicate
        second = self.client.post(
            reverse('detection-ingest'),
            {'raw_payload': sms, 'source': 'sms_detection'},
            format='json',
        )
        self.assertEqual(second.status_code, status.HTTP_200_OK)
        self.assertTrue(second.data['duplicate'])

        # Bank connection + mock sync deduplication
        conn = self.client.post(
            reverse('bank-connections'),
            {'bank_name': 'HDFC Bank', 'account_mask': 'XX4821', 'account_type': 'savings'},
            format='json',
        ).data
        sync1 = self.client.post(reverse('bank-mock-sync', args=[conn['id']])).data
        self.assertEqual(sync1['sync_log']['transactions_imported'], 2)

        sync2 = self.client.post(reverse('bank-mock-sync', args=[conn['id']])).data
        self.assertEqual(sync2['sync_log']['transactions_imported'], 0)
        self.assertEqual(sync2['sync_log']['duplicates_skipped'], 2)

        # Create a failed transaction and verify analytics excludes it from spend total
        self.client.post(
            reverse('transaction-list'),
            {
                'merchant_name': 'Failed Store',
                'amount': '9999.00',
                'category': 'Shopping',
                'status': 'failed',
            },
            format='json',
        )

        dash = self.client.get(reverse('analytics-dashboard'))
        self.assertEqual(dash.status_code, status.HTTP_200_OK)
        self.assertEqual(dash.data['total_paid_by_user_this_month'], 2940.0)
        self.assertEqual(dash.data['status_breakdown']['failed'], 1)

        summary = self.client.get(reverse('analytics-summary'), {'scope': 'month'})
        self.assertEqual(summary.status_code, status.HTTP_200_OK)
        self.assertEqual(len(summary.data['monthly_spending']), 6)
        self.assertEqual(len(summary.data['weekly_trend']), 7)
        self.assertTrue(len(summary.data['category_breakdown']) >= 2)

    def test_android_payment_notifications_supported_apps_and_dedup(self):
        # 1. Google Pay valid payment
        gpay = self.client.post(
            reverse('detection-android-notification'),
            {
                'package_name': 'com.google.android.apps.nbu.paisa.user',
                'title': 'Google Pay',
                'text': 'Paid ₹1,200.00 to ABC Grocery using UPI Ref 432198765432',
            },
            format='json',
        )
        self.assertEqual(gpay.status_code, status.HTTP_201_CREATED)
        self.assertTrue(gpay.data['created'])
        self.assertEqual(gpay.data['event']['source_app'], 'gpay')
        self.assertEqual(gpay.data['event']['confidence'], 'high')
        self.assertEqual(gpay.data['transaction']['merchant_name'], 'ABC Grocery')
        self.assertEqual(Decimal(gpay.data['transaction']['amount']), Decimal('1200.00'))
        self.assertIsNotNone(gpay.data['action_notification'])
        self.assertEqual(gpay.data['action_notification']['action_type'], 'split_review')

        # Duplicate GPay notification is skipped
        gpay_dup = self.client.post(
            reverse('detection-android-notification'),
            {
                'package_name': 'com.google.android.apps.nbu.paisa.user',
                'title': 'Google Pay',
                'text': 'Paid ₹1,200.00 to ABC Grocery using UPI Ref 432198765432',
            },
            format='json',
        )
        self.assertEqual(gpay_dup.status_code, status.HTTP_200_OK)
        self.assertTrue(gpay_dup.data['duplicate'])
        self.assertEqual(Transaction.objects.filter(user=self.user).count(), 1)

        # 2. PhonePe valid payment
        phonepe = self.client.post(
            reverse('detection-android-notification'),
            {
                'package_name': 'com.phonepe.app',
                'title': 'PhonePe',
                'text': 'Paid ₹850 to Swiggy from HDFC Bank. UTR: 998877665544',
            },
            format='json',
        )
        self.assertEqual(phonepe.status_code, status.HTTP_201_CREATED)
        self.assertEqual(phonepe.data['event']['source_app'], 'phonepe')
        self.assertEqual(phonepe.data['transaction']['merchant_name'], 'Swiggy')

        # 3. Paytm valid payment
        paytm = self.client.post(
            reverse('detection-android-notification'),
            {
                'package_name': 'net.one97.paytm',
                'title': 'Payment Successful',
                'text': 'Sent Rs.420.00 at Blue Tokai Coffee via UPI Order ID PTM20261223',
            },
            format='json',
        )
        self.assertEqual(paytm.status_code, status.HTTP_201_CREATED)
        self.assertEqual(paytm.data['event']['source_app'], 'paytm')
        self.assertEqual(paytm.data['transaction']['merchant_name'], 'Blue Tokai Coffee')

        # Never auto-creates Splitwise expenses
        self.assertEqual(ExpenseConfirmation.objects.count(), 0)
        self.assertEqual(Transaction.objects.filter(user=self.user).count(), 3)

    def test_android_notifications_failed_ambiguous_incomplete_promo_and_unsupported(self):
        # Failed payment must NOT create a transaction
        failed_resp = self.client.post(
            reverse('detection-android-notification'),
            {
                'package_name': 'com.google.android.apps.nbu.paisa.user',
                'title': 'Payment Failed',
                'text': 'Payment of ₹1,500 to Zomato failed. Amount will be refunded.',
            },
            format='json',
        )
        self.assertEqual(failed_resp.status_code, status.HTTP_200_OK)
        self.assertFalse(failed_resp.data['created'])
        self.assertEqual(
            failed_resp.data['event']['detection_status'],
            DetectionEventStatusChoices.FAILED_PAYMENT,
        )

        # Ambiguous / pending payment -> needs_attention=True, manual fallback action
        ambig_resp = self.client.post(
            reverse('detection-android-notification'),
            {
                'package_name': 'com.phonepe.app',
                'title': 'PhonePe',
                'text': 'Payment of ₹600 to Uber India is pending confirmation.',
            },
            format='json',
        )
        self.assertEqual(ambig_resp.status_code, status.HTTP_200_OK)
        self.assertFalse(ambig_resp.data['created'])
        self.assertTrue(ambig_resp.data['needs_attention'])
        self.assertEqual(
            ambig_resp.data['event']['detection_status'],
            DetectionEventStatusChoices.AMBIGUOUS,
        )
        self.assertEqual(ambig_resp.data['action_notification']['action_type'], 'manual_fallback')

        # Dismiss event needing attention
        dismiss = self.client.post(
            reverse('detection-event-dismiss', args=[ambig_resp.data['event']['id']])
        )
        self.assertEqual(dismiss.status_code, status.HTTP_200_OK)
        self.assertFalse(dismiss.data['needs_attention'])

        # Incomplete payment (amount without merchant)
        incomp_resp = self.client.post(
            reverse('detection-android-notification'),
            {
                'package_name': 'net.one97.paytm',
                'title': 'Paytm',
                'text': 'Payment successful of ₹350.00',
            },
            format='json',
        )
        self.assertEqual(
            incomp_resp.data['event']['detection_status'],
            DetectionEventStatusChoices.INCOMPLETE,
        )
        self.assertTrue(incomp_resp.data['needs_attention'])

        # Promo notification ignored
        promo_resp = self.client.post(
            reverse('detection-android-notification'),
            {
                'package_name': 'com.google.android.apps.nbu.paisa.user',
                'title': 'Reward Unlocked',
                'text': 'Win up to ₹500 cashback on your next scratch card offer!',
            },
            format='json',
        )
        self.assertEqual(
            promo_resp.data['event']['detection_status'],
            DetectionEventStatusChoices.IGNORED,
        )

        # Unsupported app ignored safely
        unsup_resp = self.client.post(
            reverse('detection-android-notification'),
            {
                'package_name': 'com.whatsapp',
                'title': 'WhatsApp',
                'text': 'Hey send ₹500 for lunch later',
            },
            format='json',
        )
        self.assertEqual(
            unsup_resp.data['event']['detection_status'],
            DetectionEventStatusChoices.UNSUPPORTED,
        )

        # Parser exception resilience (format change)
        with patch.dict(
            'payment_detection.services.APP_PARSERS',
            {'gpay': lambda title, text: (_ for _ in ()).throw(RuntimeError('Unexpected format'))},
        ):
            err_resp = self.client.post(
                reverse('detection-test-parse'),
                {
                    'package_name': 'com.google.android.apps.nbu.paisa.user',
                    'title': 'New GPay layout',
                    'text': 'Changed message payload',
                },
                format='json',
            )
        self.assertEqual(err_resp.status_code, status.HTTP_200_OK)
        self.assertEqual(err_resp.data['outcome'], DetectionEventStatusChoices.FAILED)
        self.assertTrue(err_resp.data['needs_attention'])

        # None of those non-success notifications created a Transaction
        self.assertEqual(Transaction.objects.filter(user=self.user).count(), 0)
        self.assertGreaterEqual(DetectedPaymentEvent.objects.filter(user=self.user).count(), 5)
