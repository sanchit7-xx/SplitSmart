from datetime import timedelta
from unittest.mock import MagicMock, patch
from cryptography.fernet import Fernet
from django.test import override_settings
from django.urls import reverse
from django.utils import timezone
from rest_framework import status
from rest_framework.test import APITestCase
from accounts.models import User, UserProfile
from merchants.models import Merchant, MerchantAlias, normalize_merchant_text
from splitwise.models import ExpenseConfirmation, Friend, SplitwiseConnection, SplitwiseGroup
from suggestions.models import MerchantFriendCombination, MerchantFriendStat
from suggestions.services import get_ranked_suggestions_for_merchant, record_merchant_split_selection

TEST_FERNET_KEY = Fernet.generate_key().decode('utf-8')


def _mock_sw_response(status_code=200, json_data=None):
    resp = MagicMock()
    resp.status_code = status_code
    resp.json.return_value = json_data or {}
    return resp


@override_settings(SPLITWISE_TOKEN_ENCRYPTION_KEY=TEST_FERNET_KEY)
class MerchantMemoryAndSuggestionsTests(APITestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            email='memory@splitsmart.in', password='Password@123', username='memory'
        )
        UserProfile.objects.create(user=self.user, full_name='Rohan Mehta')
        self.client.force_authenticate(user=self.user)

        conn = SplitwiseConnection.objects.create(
            user=self.user,
            status='connected',
            splitwise_user_id='1001',
            display_label='Rohan Splitwise',
        )
        conn.set_tokens('sw_test_token_abc')
        conn.save()

        self.rahul = Friend.objects.create(
            user=self.user,
            name='Rahul',
            splitwise_friend_id='2001',
            splitwise_status='connected',
        )
        self.aman = Friend.objects.create(
            user=self.user,
            name='Aman',
            splitwise_friend_id='2002',
            splitwise_status='connected',
        )
        self.priya = Friend.objects.create(
            user=self.user,
            name='Priya',
            splitwise_friend_id='2003',
            splitwise_status='connected',
        )
        self.kabir = Friend.objects.create(
            user=self.user,
            name='Kabir',
            splitwise_friend_id='2004',
            splitwise_status='connected',
        )

        self.flat_group = SplitwiseGroup.objects.create(
            user=self.user,
            name='Flat 402',
            group_type='home',
            splitwise_group_id='3001',
        )
        self.weekend_group = SplitwiseGroup.objects.create(
            user=self.user,
            name='Weekend Crew',
            group_type='friends',
            splitwise_group_id='3002',
        )

    def test_merchant_normalization_and_alias_resolution(self):
        self.assertEqual(normalize_merchant_text('UPI-ABC GROCERY*123'), 'abc grocery 123')
        self.assertEqual(normalize_merchant_text('POS   ABC   Grocery'), 'abc grocery')

        merchant = Merchant.objects.create(name='ABC Grocery', default_category='Grocery')
        alias_resp = self.client.post(
            reverse('merchant-alias-list'),
            {'merchant': str(merchant.id), 'alias_text': 'UPI/ABC SUPERMART BLR'},
            format='json',
        )
        self.assertEqual(alias_resp.status_code, status.HTTP_201_CREATED)
        self.assertEqual(MerchantAlias.objects.filter(merchant=merchant).count(), 1)

        resolve_resp = self.client.post(
            reverse('merchant-resolve'),
            {'raw_name': 'UPI/ABC SUPERMART BLR'},
            format='json',
        )
        self.assertEqual(resolve_resp.status_code, status.HTTP_200_OK)
        self.assertFalse(resolve_resp.data['created'])
        self.assertEqual(resolve_resp.data['merchant']['id'], str(merchant.id))

    def test_repeated_merchant_abc_grocery_suggests_rahul_and_aman_without_auto_creating(self):
        # 1. First transaction: ABC Grocery - ₹1,200
        tx1 = self.client.post(
            reverse('transaction-list'),
            {
                'merchant_name': 'ABC Grocery',
                'amount': '1200.00',
                'category': 'Grocery',
                'payment_method': 'UPI',
                'external_reference': 'ABC-1200',
            },
            format='json',
        ).data

        # Confirm split with Rahul & Aman
        with patch(
            'requests.Session.request',
            return_value=_mock_sw_response(200, {'expenses': [{'id': 77001}], 'errors': {}}),
        ):
            confirm_resp = self.client.post(
                reverse('splitwise-confirmations'),
                {
                    'transaction_id': tx1['id'],
                    'group_id': str(self.flat_group.id),
                    'split_mode': 'equal',
                    'include_self': True,
                    'explicit_confirmation': True,
                    'participants': [
                        {'is_self': True},
                        {'is_self': False, 'friend_id': str(self.rahul.id)},
                        {'is_self': False, 'friend_id': str(self.aman.id)},
                    ],
                },
                format='json',
            )
        self.assertEqual(confirm_resp.status_code, status.HTTP_201_CREATED)

        # 2. Second transaction via alias: UPI-ABC GROCERY - ₹850
        tx2 = self.client.post(
            reverse('transaction-list'),
            {
                'merchant_name': 'POS ABC Grocery',
                'amount': '850.00',
                'category': 'Grocery',
                'payment_method': 'UPI',
                'external_reference': 'ABC-850',
            },
            format='json',
        ).data

        count_before = ExpenseConfirmation.objects.count()

        # Fetch suggestions for second transaction
        sug_resp = self.client.get(reverse('suggestion-transaction', args=[tx2['id']]))
        self.assertEqual(sug_resp.status_code, status.HTTP_200_OK)
        self.assertTrue(sug_resp.data['has_history'])
        self.assertEqual(
            set(sug_resp.data['preselected_friend_ids']),
            {str(self.rahul.id), str(self.aman.id)},
        )
        self.assertEqual(sug_resp.data['suggested_group_id'], str(self.flat_group.id))
        self.assertEqual(len(sug_resp.data['suggested_friends']), 2)
        self.assertEqual(len(sug_resp.data['suggested_combinations']), 1)

        # IMPORTANT: Suggesting must NEVER auto-create a Splitwise expense
        self.assertEqual(ExpenseConfirmation.objects.count(), count_before)

        # User edits suggestions: removes Aman, adds Priya, confirms ₹850
        with patch(
            'requests.Session.request',
            return_value=_mock_sw_response(200, {'expenses': [{'id': 77002}], 'errors': {}}),
        ):
            edited_confirm = self.client.post(
                reverse('splitwise-confirmations'),
                {
                    'transaction_id': tx2['id'],
                    'group_id': str(self.flat_group.id),
                    'split_mode': 'equal',
                    'include_self': True,
                    'explicit_confirmation': True,
                    'participants': [
                        {'is_self': True},
                        {'is_self': False, 'friend_id': str(self.rahul.id)},
                        {'is_self': False, 'friend_id': str(self.priya.id)},
                    ],
                },
                format='json',
            )
        self.assertEqual(edited_confirm.status_code, status.HTTP_201_CREATED)

        # History now records both combinations and ranks Rahul (2x) above Aman/Priya (1x)
        sug_after = self.client.get(reverse('suggestion-transaction', args=[tx2['id']])).data
        self.assertEqual(len(sug_after['suggested_combinations']), 2)
        self.assertEqual(sug_after['suggested_friends'][0]['name'], 'Rahul')
        self.assertEqual(sug_after['suggested_friends'][0]['selection_count'], 2)

    def test_multiple_groups_and_frequency_recency_ranking(self):
        merchant = Merchant.objects.create(name='Blue Tokai Coffee', default_category='Food')
        now = timezone.now()

        # Combination A: Flat 402 (Rahul + Aman) selected 3 times, older (10 days ago)
        for day_offset in (14, 12, 10):
            record_merchant_split_selection(
                user=self.user,
                merchant=merchant,
                selected_friends=[self.rahul, self.aman],
                group=self.flat_group,
                split_mode='equal',
                selected_at=now - timedelta(days=day_offset),
            )

        # Combination B: Weekend Crew (Priya + Kabir) selected 1 time, yesterday
        record_merchant_split_selection(
            user=self.user,
            merchant=merchant,
            selected_friends=[self.priya, self.kabir],
            group=self.weekend_group,
            split_mode='custom',
            selected_at=now - timedelta(days=1),
        )

        # Combination C: No Group (Kabir) selected 1 time, 20 days ago
        record_merchant_split_selection(
            user=self.user,
            merchant=merchant,
            selected_friends=[self.kabir],
            group=None,
            split_mode='equal',
            selected_at=now - timedelta(days=20),
        )

        ranked = get_ranked_suggestions_for_merchant(
            user=self.user,
            merchant=merchant,
            reference_dt=now,
        )
        self.assertEqual(len(ranked['suggested_combinations']), 3)
        # Highest frequency combination (3x) wins overall
        self.assertEqual(ranked['suggested_combinations'][0]['group_id'], str(self.flat_group.id))
        self.assertEqual(ranked['suggested_combinations'][0]['selection_count'], 3)
        self.assertEqual(
            set(ranked['preselected_friend_ids']),
            {str(self.rahul.id), str(self.aman.id)},
        )

        # Tie-breaker on frequency: Combo B (1x, 1 day ago) ranks above Combo C (1x, 20 days ago)
        self.assertEqual(ranked['suggested_combinations'][1]['group_id'], str(self.weekend_group.id))
        self.assertIsNone(ranked['suggested_combinations'][2]['group_id'])

        # Check individual stats counts
        self.assertEqual(
            MerchantFriendStat.objects.get(
                user=self.user, merchant=merchant, friend=self.kabir
            ).selection_count,
            2,
        )
        self.assertEqual(
            MerchantFriendCombination.objects.filter(
                user=self.user, merchant=merchant
            ).count(),
            3,
        )
