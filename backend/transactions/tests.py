from django.urls import reverse
from django.utils import timezone
from rest_framework import status
from rest_framework.test import APITestCase
from accounts.models import User
from merchants.models import Merchant, MerchantAlias


class TransactionApiTests(APITestCase):
    def setUp(self):
        self.user_a = User.objects.create_user(
            email='usera@splitsmart.in', password='Password@123', username='usera'
        )
        self.user_b = User.objects.create_user(
            email='userb@splitsmart.in', password='Password@123', username='userb'
        )
        self.merchant = Merchant.objects.create(name='ABC Grocery', default_category='Grocery')
        MerchantAlias.objects.create(merchant=self.merchant, alias_text='ABC GROCERY BLR')

    def test_create_deduplication_filtering_and_authorization_isolation(self):
        self.client.force_authenticate(user=self.user_a)

        occurred = timezone.now().isoformat()
        payload = {
            'merchant_name': 'ABC GROCERY BLR',
            'amount': '1200.00',
            'currency': 'INR',
            'occurred_at': occurred,
            'payment_method': 'UPI',
            'category': 'Grocery',
            'notes': 'Weekly staples',
            'external_reference': 'UPI-REF-001',
        }
        create_resp = self.client.post(reverse('transaction-list'), payload, format='json')
        self.assertEqual(create_resp.status_code, status.HTTP_201_CREATED)
        self.assertEqual(create_resp.data['merchant_name'], 'ABC Grocery')
        tx_id = create_resp.data['id']

        # Duplicate external_reference returns 409 Conflict
        dup_resp = self.client.post(reverse('transaction-list'), payload, format='json')
        self.assertEqual(dup_resp.status_code, status.HTTP_409_CONFLICT)

        # Invalid negative amount returns 400
        bad_resp = self.client.post(
            reverse('transaction-list'),
            {**payload, 'amount': '-50.00', 'external_reference': 'UPI-REF-BAD'},
            format='json',
        )
        self.assertEqual(bad_resp.status_code, status.HTTP_400_BAD_REQUEST)

        # Search & filter pagination
        list_resp = self.client.get(
            reverse('transaction-list'),
            {'search': 'ABC', 'category': 'Grocery', 'split_status': 'waiting'},
        )
        self.assertEqual(list_resp.status_code, status.HTTP_200_OK)
        self.assertEqual(list_resp.data['count'], 1)

        # User B cannot access User A's transaction
        self.client.force_authenticate(user=self.user_b)
        b_list = self.client.get(reverse('transaction-list'))
        self.assertEqual(b_list.data['count'], 0)

        b_detail = self.client.get(reverse('transaction-detail', args=[tx_id]))
        self.assertEqual(b_detail.status_code, status.HTTP_404_NOT_FOUND)

        b_status = self.client.post(
            reverse('transaction-status', args=[tx_id]),
            {'status': 'refunded'},
            format='json',
        )
        self.assertEqual(b_status.status_code, status.HTTP_404_NOT_FOUND)

    def test_payment_status_transitions(self):
        self.client.force_authenticate(user=self.user_a)
        create_resp = self.client.post(
            reverse('transaction-list'),
            {
                'merchant_name': 'Uber India',
                'amount': '460.00',
                'category': 'Travel',
                'payment_method': 'UPI',
                'status': 'pending',
            },
            format='json',
        )
        self.assertEqual(create_resp.status_code, status.HTTP_201_CREATED)
        tx_id = create_resp.data['id']

        # pending -> posted
        posted_resp = self.client.post(
            reverse('transaction-status', args=[tx_id]),
            {'status': 'posted', 'reason': 'Settlement confirmed'},
            format='json',
        )
        self.assertEqual(posted_resp.status_code, status.HTTP_200_OK)
        self.assertEqual(posted_resp.data['status'], 'posted')

        # posted -> refunded
        refunded_resp = self.client.post(
            reverse('transaction-status', args=[tx_id]),
            {'status': 'refunded', 'reason': 'Ride cancelled by driver'},
            format='json',
        )
        self.assertEqual(refunded_resp.status_code, status.HTTP_200_OK)
        self.assertEqual(refunded_resp.data['status'], 'refunded')
        self.assertEqual(len(refunded_resp.data['status_logs']), 2)

        # Terminal refunded -> posted must fail
        invalid_resp = self.client.post(
            reverse('transaction-status', args=[tx_id]),
            {'status': 'posted'},
            format='json',
        )
        self.assertEqual(invalid_resp.status_code, status.HTTP_400_BAD_REQUEST)
