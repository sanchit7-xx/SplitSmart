from datetime import timedelta
from decimal import Decimal
from unittest.mock import patch
from cryptography.fernet import Fernet
from django.contrib.auth import get_user_model
from django.test import override_settings
from django.utils import timezone
from rest_framework import status
from rest_framework.test import APITestCase
from accounts.models import UserProfile
from splitwise.models import (
    ExpenseConfirmation,
    ExpenseStatusChoices,
    Friend,
    SplitwiseConnection,
    SplitwiseFriendStatusChoices,
)
from transactions.models import (
    DetectionSourceChoices,
    SplitStatusChoices,
    Transaction,
    TransactionStatusChoices,
)

User = get_user_model()


TEST_FERNET_KEY = Fernet.generate_key().decode('utf-8')


@override_settings(SPLITWISE_TOKEN_ENCRYPTION_KEY=TEST_FERNET_KEY)
class UnifiedTransactionAutomationTests(APITestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            username='phase7_user',
            email='phase7@splitsmart.in',
            password='Password@123',
        )
        UserProfile.objects.update_or_create(
            user=self.user,
            defaults={'full_name': 'Sanchit', 'country': 'India', 'default_currency': 'INR'},
        )
        self.client.force_authenticate(user=self.user)

        conn, _ = SplitwiseConnection.objects.get_or_create(user=self.user)
        conn.set_tokens('test-oauth-token')
        conn.status = 'connected'
        conn.splitwise_user_id = '10001'
        conn.display_label = 'Sanchit'
        conn.is_simulated = False
        conn.save()

        self.rahul = Friend.objects.create(
            user=self.user,
            name='Rahul Sharma',
            email='rahul@splitsmart.in',
            splitwise_friend_id='20001',
            splitwise_status=SplitwiseFriendStatusChoices.CONNECTED,
        )
        self.aman = Friend.objects.create(
            user=self.user,
            name='Aman Verma',
            email='aman@splitsmart.in',
            splitwise_friend_id='20002',
            splitwise_status=SplitwiseFriendStatusChoices.CONNECTED,
        )
        self.priya = Friend.objects.create(
            user=self.user,
            name='Priya Nair',
            email='priya@splitsmart.in',
            splitwise_friend_id='20003',
            splitwise_status=SplitwiseFriendStatusChoices.CONNECTED,
        )

    @patch('splitwise.services.SplitwiseClient.create_expense')
    def test_abc_grocery_end_to_end_detection_suggestion_and_explicit_confirm(self, mock_create):
        mock_create.side_effect = [{'id': 77001}, {'id': 77002}]
        now = timezone.now()

        # 1. First payment: ABC Grocery - ₹1,200 via GPay Android notification
        notif1 = self.client.post(
            '/api/detection/android-notification/',
            {
                'package_name': 'com.google.android.apps.nbu.paisa.user',
                'title': 'Google Pay',
                'text': 'Paid ₹1,200 to ABC Grocery via UPI. Ref 700011223344',
                'posted_at': now.isoformat(),
            },
            format='json',
        )
        self.assertEqual(notif1.status_code, status.HTTP_201_CREATED)
        self.assertTrue(notif1.data['created'])
        self.assertTrue(notif1.data['requires_explicit_confirmation'])
        tx1_id = notif1.data['transaction']['id']
        self.assertEqual(ExpenseConfirmation.objects.count(), 0)
        mock_create.assert_not_called()

        # 2. Attempting confirm without explicit_confirmation MUST fail
        bad_confirm = self.client.post(
            '/api/splitwise/confirmations/',
            {
                'transaction_id': tx1_id,
                'split_mode': 'equal',
                'include_self': True,
                'explicit_confirmation': False,
                'participants': [
                    {'is_self': True},
                    {'is_self': False, 'friend_id': str(self.rahul.id)},
                    {'is_self': False, 'friend_id': str(self.aman.id)},
                ],
            },
            format='json',
        )
        self.assertEqual(bad_confirm.status_code, status.HTTP_400_BAD_REQUEST)
        mock_create.assert_not_called()

        # 3. Preview split (₹400 each)
        preview = self.client.post(
            '/api/splitwise/confirmations/preview/',
            {
                'transaction_id': tx1_id,
                'split_mode': 'equal',
                'include_self': True,
                'participants': [
                    {'is_self': True},
                    {'is_self': False, 'friend_id': str(self.rahul.id)},
                    {'is_self': False, 'friend_id': str(self.aman.id)},
                ],
            },
            format='json',
        )
        self.assertEqual(preview.status_code, status.HTTP_200_OK)
        self.assertEqual(preview.data['allocated_total'], '1200.00')
        self.assertEqual(len(preview.data['participants']), 3)
        self.assertEqual(preview.data['participants'][0]['share_amount'], '400.00')

        # 4. Explicit confirmation creates Splitwise expense #77001
        confirm1 = self.client.post(
            '/api/splitwise/confirmations/',
            {
                'transaction_id': tx1_id,
                'split_mode': 'equal',
                'include_self': True,
                'explicit_confirmation': True,
                'idempotency_key': 'phase7-abc-1',
                'participants': [
                    {'is_self': True},
                    {'is_self': False, 'friend_id': str(self.rahul.id)},
                    {'is_self': False, 'friend_id': str(self.aman.id)},
                ],
            },
            format='json',
        )
        self.assertEqual(confirm1.status_code, status.HTTP_201_CREATED)
        self.assertEqual(confirm1.data['external_splitwise_expense_id'], '77001')
        self.assertEqual(confirm1.data['expense_status'], ExpenseStatusChoices.SYNCED)
        tx1 = Transaction.objects.get(id=tx1_id)
        self.assertEqual(tx1.split_status, SplitStatusChoices.SPLIT)

        # 5. Second payment: ABC Grocery - ₹850 via PhonePe notification
        notif2 = self.client.post(
            '/api/detection/android-notification/',
            {
                'package_name': 'com.phonepe.app',
                'title': 'PhonePe',
                'text': 'Paid ₹850 to ABC Grocery. UTR 800055667788',
                'posted_at': (now + timedelta(days=1)).isoformat(),
            },
            format='json',
        )
        self.assertEqual(notif2.status_code, status.HTTP_201_CREATED)
        self.assertEqual(mock_create.call_count, 1)  # Still NO auto-creation!
        review2 = notif2.data['review']
        self.assertEqual(review2['merchant']['name'].lower(), 'abc grocery')
        self.assertTrue(review2['requires_explicit_confirmation'])
        self.assertFalse(review2['expense_created'])
        self.assertEqual(
            set(review2['suggestions']['preselected_friend_ids']),
            {str(self.rahul.id), str(self.aman.id)},
        )

        # 6. User edits selection (swaps Aman for Priya) and confirms custom split
        tx2_id = notif2.data['transaction']['id']
        confirm2 = self.client.post(
            '/api/splitwise/confirmations/',
            {
                'transaction_id': tx2_id,
                'split_mode': 'custom',
                'include_self': True,
                'explicit_confirmation': True,
                'idempotency_key': 'phase7-abc-2',
                'participants': [
                    {'is_self': True, 'share_amount': '350.00'},
                    {'is_self': False, 'friend_id': str(self.rahul.id), 'share_amount': '300.00'},
                    {'is_self': False, 'friend_id': str(self.priya.id), 'share_amount': '200.00'},
                ],
            },
            format='json',
        )
        self.assertEqual(confirm2.status_code, status.HTTP_201_CREATED)
        self.assertEqual(confirm2.data['external_splitwise_expense_id'], '77002')
        self.assertEqual(mock_create.call_count, 2)

    def test_cross_source_duplicate_detection_notification_and_bank_and_manual(self):
        t0 = timezone.now()
        # Android notification
        r1 = self.client.post(
            '/api/detection/android-notification/',
            {
                'package_name': 'com.google.android.apps.nbu.paisa.user',
                'title': 'Google Pay',
                'text': 'Paid ₹420 to Zomato via UPI. Ref 991122334455',
                'posted_at': t0.isoformat(),
            },
            format='json',
        )
        self.assertEqual(r1.status_code, status.HTTP_201_CREATED)
        tx_id = r1.data['transaction']['id']

        # Unified bank sync ingest for same merchant + amount within 2 hours
        r2 = self.client.post(
            '/api/transactions/ingest/',
            {
                'merchant_name': 'Zomato',
                'amount': '420.00',
                'currency': 'INR',
                'occurred_at': (t0 + timedelta(minutes=15)).isoformat(),
                'payment_method': 'UPI',
                'detection_source': DetectionSourceChoices.BANK_SYNC,
                'external_reference': 'plaid:zomato-dup-1',
            },
            format='json',
        )
        self.assertEqual(r2.status_code, status.HTTP_200_OK)
        self.assertFalse(r2.data['created'])
        self.assertTrue(r2.data['duplicate'])
        self.assertEqual(r2.data['duplicate_reason'], 'cross_source_match')
        self.assertEqual(r2.data['transaction']['id'], tx_id)

        # Manual entry duplicate returns 409 Conflict via unified pipeline
        r3 = self.client.post(
            '/api/transactions/',
            {
                'merchant_name': 'Zomato',
                'amount': '420.00',
                'currency': 'INR',
                'occurred_at': (t0 + timedelta(minutes=20)).isoformat(),
                'payment_method': 'UPI',
            },
            format='json',
        )
        self.assertEqual(r3.status_code, status.HTTP_409_CONFLICT)
        self.assertEqual(Transaction.objects.filter(user=self.user).count(), 1)

    def test_pending_to_posted_and_refund_and_failed_transactions(self):
        t0 = timezone.now()

        # Pending -> Posted reconciliation
        p1 = self.client.post(
            '/api/transactions/ingest/',
            {
                'merchant_name': 'Uber',
                'amount': '25.00',
                'currency': 'USD',
                'occurred_at': t0.isoformat(),
                'payment_method': 'Credit Card',
                'detection_source': DetectionSourceChoices.BANK_SYNC,
                'status': TransactionStatusChoices.PENDING,
                'external_reference': 'plaid:uber-pending-1',
            },
            format='json',
        )
        self.assertEqual(p1.status_code, status.HTTP_201_CREATED)
        uber_id = p1.data['transaction']['id']

        p2 = self.client.post(
            '/api/transactions/ingest/',
            {
                'merchant_name': 'Uber',
                'amount': '25.00',
                'currency': 'USD',
                'occurred_at': (t0 + timedelta(minutes=30)).isoformat(),
                'payment_method': 'Credit Card',
                'detection_source': DetectionSourceChoices.BANK_SYNC,
                'status': TransactionStatusChoices.POSTED,
                'external_reference': 'plaid:uber-posted-1',
            },
            format='json',
        )
        self.assertEqual(p2.status_code, status.HTTP_200_OK)
        self.assertTrue(p2.data['status_transitioned'])
        self.assertEqual(p2.data['old_status'], TransactionStatusChoices.PENDING)
        self.assertEqual(p2.data['new_status'], TransactionStatusChoices.POSTED)
        self.assertEqual(p2.data['duplicate_reason'], 'pending_reconciled')
        self.assertEqual(p2.data['transaction']['id'], uber_id)

        # Posted -> Refunded
        a1 = self.client.post(
            '/api/transactions/ingest/',
            {
                'merchant_name': 'Amazon',
                'amount': '2499.00',
                'currency': 'INR',
                'occurred_at': t0.isoformat(),
                'payment_method': 'Credit Card',
                'detection_source': DetectionSourceChoices.BANK_SYNC,
            },
            format='json',
        )
        self.assertEqual(a1.status_code, status.HTTP_201_CREATED)
        a2 = self.client.post(
            '/api/transactions/ingest/',
            {
                'merchant_name': 'Amazon',
                'amount': '2499.00',
                'currency': 'INR',
                'occurred_at': (t0 + timedelta(days=2)).isoformat(),
                'payment_method': 'Credit Card',
                'detection_source': DetectionSourceChoices.BANK_SYNC,
                'status': TransactionStatusChoices.REFUNDED,
            },
            format='json',
        )
        self.assertEqual(a2.status_code, status.HTTP_200_OK)
        self.assertTrue(a2.data['status_transitioned'])
        self.assertEqual(a2.data['new_status'], TransactionStatusChoices.REFUNDED)
        self.assertFalse(a2.data['review']['is_splittable'])

        # Failed transaction cannot be split and returns no suggestions
        f1 = self.client.post(
            '/api/transactions/ingest/',
            {
                'merchant_name': 'Swiggy',
                'amount': '650.00',
                'currency': 'INR',
                'occurred_at': t0.isoformat(),
                'payment_method': 'UPI',
                'detection_source': DetectionSourceChoices.UPI_NOTIFICATION,
                'status': TransactionStatusChoices.FAILED,
            },
            format='json',
        )
        self.assertEqual(f1.status_code, status.HTTP_201_CREATED)
        self.assertFalse(f1.data['review']['is_splittable'])
        self.assertEqual(f1.data['review']['suggestions']['suggested_friends'], [])

    def test_different_merchants_different_friend_combos_and_multi_currency(self):
        t0 = timezone.now()
        # Multiple currencies supported
        for cur, amt, merchant in [
            ('INR', '500.00', 'Starbucks India'),
            ('GBP', '18.50', 'Pret London'),
            ('EUR', '42.00', 'Carrefour Paris'),
            ('USD', '30.00', 'Whole Foods NYC'),
        ]:
            resp = self.client.post(
                '/api/transactions/ingest/',
                {
                    'merchant_name': merchant,
                    'amount': amt,
                    'currency': cur,
                    'occurred_at': t0.isoformat(),
                    'detection_source': DetectionSourceChoices.BANK_SYNC,
                },
                format='json',
            )
            self.assertEqual(resp.status_code, status.HTTP_201_CREATED)
            self.assertEqual(resp.data['review']['currency'], cur)
            self.assertEqual(resp.data['review']['amount'], amt)
            self.assertTrue(resp.data['requires_explicit_confirmation'])

        # Verify review endpoint works for isolated merchant lookup
        starbucks = Transaction.objects.get(user=self.user, merchant_name='Starbucks India')
        review_resp = self.client.get(f'/api/transactions/{starbucks.id}/review/')
        self.assertEqual(review_resp.status_code, status.HTTP_200_OK)
        self.assertEqual(review_resp.data['review']['merchant']['name'], 'Starbucks India')
        self.assertTrue(review_resp.data['review']['is_splittable'])
