from decimal import Decimal
from unittest.mock import MagicMock, patch
from cryptography.fernet import Fernet
from django.test import override_settings
from django.urls import reverse
from rest_framework import status
from rest_framework.test import APITestCase
from accounts.models import User, UserProfile
from splitwise.models import (
    ExpenseConfirmation,
    ExpenseStatusChoices,
    SplitwiseConnection,
)


def _mock_http_response(status_code=200, json_data=None):
    resp = MagicMock()
    resp.status_code = status_code
    resp.json.return_value = json_data or {}
    return resp


TEST_FERNET_KEY = Fernet.generate_key().decode('utf-8')


@override_settings(SPLITWISE_TOKEN_ENCRYPTION_KEY=TEST_FERNET_KEY)
class SplitwiseOfficialIntegrationTests(APITestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            email='splitter@splitsmart.in', password='Password@123', username='splitter'
        )
        UserProfile.objects.create(user=self.user, full_name='Rohan Mehta')
        self.other_user = User.objects.create_user(
            email='other@splitsmart.in', password='Password@123', username='other'
        )
        self.client.force_authenticate(user=self.user)

    @override_settings(
        SPLITWISE_CLIENT_ID='sw_client_id_test',
        SPLITWISE_CLIENT_SECRET='sw_client_secret_test',
        SPLITWISE_REDIRECT_URI='http://localhost:8000/api/splitwise/oauth/callback/',
    )
    def test_oauth_flow_encrypted_token_storage_and_sync(self):
        # 1. Request OAuth authorize URL
        auth_resp = self.client.get(reverse('splitwise-oauth-authorize'))
        self.assertEqual(auth_resp.status_code, status.HTTP_200_OK)
        self.assertIn('https://secure.splitwise.com/oauth/authorize', auth_resp.data['authorize_url'])
        state_val = auth_resp.data['state']

        # 2. Exchange authorization code for bearer token and sync friends & groups
        def fake_request(method, url, **kwargs):
            if 'oauth/token' in url:
                return _mock_http_response(
                    200, {'access_token': 'secret_sw_bearer_token_999', 'token_type': 'bearer'}
                )
            if url.endswith('/get_current_user'):
                return _mock_http_response(
                    200,
                    {
                        'user': {
                            'id': 1001,
                            'first_name': 'Rohan',
                            'last_name': 'Mehta',
                            'email': 'rohan@splitwise.test',
                        }
                    },
                )
            if url.endswith('/get_friends'):
                return _mock_http_response(
                    200,
                    {
                        'friends': [
                            {
                                'id': 2001,
                                'first_name': 'Aarav',
                                'last_name': 'Sharma',
                                'email': 'aarav@example.com',
                                'balance': [{'currency_code': 'INR', 'amount': '150.00'}],
                            },
                            {
                                'id': 2002,
                                'first_name': 'Priya',
                                'last_name': 'Nair',
                                'email': 'priya@example.com',
                                'balance': [{'currency_code': 'INR', 'amount': '0.00'}],
                            },
                        ]
                    },
                )
            if url.endswith('/get_groups'):
                return _mock_http_response(
                    200,
                    {
                        'groups': [
                            {'id': 0, 'name': 'Non-group expenses', 'members': []},
                            {
                                'id': 3001,
                                'name': 'Flat 402 Crew',
                                'group_type': 'home',
                                'members': [
                                    {'id': 1001, 'first_name': 'Rohan', 'last_name': 'Mehta'},
                                    {'id': 2001, 'first_name': 'Aarav', 'last_name': 'Sharma'},
                                    {'id': 2002, 'first_name': 'Priya', 'last_name': 'Nair'},
                                ],
                            },
                        ]
                    },
                )
            raise AssertionError(f'Unexpected Splitwise URL: {url}')

        with patch('requests.Session.request', side_effect=fake_request):
            ex_resp = self.client.post(
                reverse('splitwise-oauth-exchange'),
                {'code': 'auth_code_123', 'state': state_val},
                format='json',
            )

        self.assertEqual(ex_resp.status_code, status.HTTP_200_OK)
        self.assertEqual(ex_resp.data['connection']['status'], 'connected')
        self.assertEqual(ex_resp.data['connection']['splitwise_user_id'], '1001')
        self.assertEqual(ex_resp.data['sync']['friends_synced'], 2)
        self.assertEqual(ex_resp.data['sync']['groups_synced'], 1)

        # Ensure access token is encrypted at rest and NEVER returned to frontend
        conn = SplitwiseConnection.objects.get(user=self.user)
        self.assertNotIn('secret_sw_bearer_token_999', conn.encrypted_access_token)
        self.assertEqual(conn.get_access_token(), 'secret_sw_bearer_token_999')
        conn_resp = self.client.get(reverse('splitwise-connection'))
        self.assertNotIn('encrypted_access_token', conn_resp.data)
        self.assertNotIn('access_token', conn_resp.data)

    def test_real_expense_creation_validation_idempotency_and_failures(self):
        # Connect with verified developer token
        def connect_mock(method, url, **kwargs):
            if url.endswith('/get_current_user'):
                return _mock_http_response(
                    200,
                    {'user': {'id': 1001, 'first_name': 'Rohan', 'last_name': 'Mehta'}},
                )
            if url.endswith('/get_friends'):
                return _mock_http_response(
                    200,
                    {
                        'friends': [
                            {'id': 2001, 'first_name': 'Aarav', 'last_name': 'Sharma', 'balance': []},
                            {'id': 2002, 'first_name': 'Priya', 'last_name': 'Nair', 'balance': []},
                        ]
                    },
                )
            if url.endswith('/get_groups'):
                return _mock_http_response(
                    200,
                    {
                        'groups': [
                            {
                                'id': 3001,
                                'name': 'Flat 402 Crew',
                                'group_type': 'home',
                                'members': [
                                    {'id': 2001, 'first_name': 'Aarav', 'last_name': 'Sharma'},
                                    {'id': 2002, 'first_name': 'Priya', 'last_name': 'Nair'},
                                ],
                            }
                        ]
                    },
                )
            raise AssertionError(f'Unexpected URL: {url}')

        with patch('requests.Session.request', side_effect=connect_mock):
            conn_resp = self.client.post(
                reverse('splitwise-personal-token'),
                {'api_key': 'dev_splitwise_token_123456'},
                format='json',
            )
        self.assertEqual(conn_resp.status_code, status.HTTP_200_OK)

        friends = self.client.get(reverse('splitwise-friend-list')).data['results']
        groups = self.client.get(reverse('splitwise-group-list')).data['results']
        f1 = next(f for f in friends if f['splitwise_friend_id'] == '2001')
        f2 = next(f for f in friends if f['splitwise_friend_id'] == '2002')
        grp = groups[0]

        tx = self.client.post(
            reverse('transaction-list'),
            {
                'merchant_name': 'ABC Grocery',
                'amount': '1200.00',
                'category': 'Grocery',
                'payment_method': 'UPI',
            },
            format='json',
        ).data

        # Missing explicit_confirmation must fail
        no_confirm = self.client.post(
            reverse('splitwise-confirmations'),
            {
                'transaction_id': tx['id'],
                'group_id': grp['id'],
                'split_mode': 'equal',
                'include_self': True,
                'explicit_confirmation': False,
                'participants': [
                    {'is_self': True},
                    {'is_self': False, 'friend_id': f1['id']},
                    {'is_self': False, 'friend_id': f2['id']},
                ],
            },
            format='json',
        )
        self.assertEqual(no_confirm.status_code, status.HTTP_400_BAD_REQUEST)

        # Custom split mismatch must fail
        bad_custom = self.client.post(
            reverse('splitwise-confirmations'),
            {
                'transaction_id': tx['id'],
                'split_mode': 'custom',
                'include_self': True,
                'explicit_confirmation': True,
                'participants': [
                    {'is_self': True, 'share_amount': '500.00'},
                    {'is_self': False, 'friend_id': f1['id'], 'share_amount': '300.00'},
                ],
            },
            format='json',
        )
        self.assertEqual(bad_custom.status_code, status.HTTP_400_BAD_REQUEST)

        # Splitwise HTTP 200 with "errors" body must fail and record failed status
        with patch(
            'requests.Session.request',
            return_value=_mock_http_response(
                200, {'expenses': [], 'errors': {'base': ['Invalid split shares']}}
            ),
        ):
            sw_err = self.client.post(
                reverse('splitwise-confirmations'),
                {
                    'transaction_id': tx['id'],
                    'group_id': grp['id'],
                    'split_mode': 'equal',
                    'include_self': True,
                    'explicit_confirmation': True,
                    'participants': [
                        {'is_self': True},
                        {'is_self': False, 'friend_id': f1['id']},
                        {'is_self': False, 'friend_id': f2['id']},
                    ],
                },
                format='json',
            )
        self.assertEqual(sw_err.status_code, status.HTTP_400_BAD_REQUEST)
        failed_conf = ExpenseConfirmation.objects.filter(
            transaction_id=tx['id'], expense_status=ExpenseStatusChoices.FAILED
        ).first()
        self.assertIsNotNone(failed_conf)

        # Real Splitwise expense creation succeeds and saves external_splitwise_expense_id
        captured_payload = {}

        def create_ok(method, url, **kwargs):
            captured_payload.update(kwargs.get('data', {}))
            return _mock_http_response(200, {'expenses': [{'id': 987654321}], 'errors': {}})

        with patch('requests.Session.request', side_effect=create_ok) as mock_req:
            ok_resp = self.client.post(
                reverse('splitwise-confirmations'),
                {
                    'transaction_id': tx['id'],
                    'group_id': grp['id'],
                    'split_mode': 'equal',
                    'include_self': True,
                    'explicit_confirmation': True,
                    'participants': [
                        {'is_self': True},
                        {'is_self': False, 'friend_id': f1['id']},
                        {'is_self': False, 'friend_id': f2['id']},
                    ],
                    'note': 'Weekly groceries',
                },
                HTTP_IDEMPOTENCY_KEY='idem-abc-1200',
                format='json',
            )
            self.assertEqual(ok_resp.status_code, status.HTTP_201_CREATED)
            self.assertEqual(ok_resp.data['expense_status'], 'synced')
            self.assertFalse(ok_resp.data['is_simulated'])
            self.assertEqual(ok_resp.data['external_splitwise_expense_id'], '987654321')
            self.assertEqual(captured_payload['cost'], '1200.00')
            self.assertEqual(captured_payload['users__0__paid_share'], '1200.00')
            self.assertEqual(captured_payload['users__0__owed_share'], '400.00')
            self.assertEqual(captured_payload['users__1__owed_share'], '400.00')
            self.assertEqual(captured_payload['users__2__owed_share'], '400.00')

            # Idempotency replay returns same confirmation without calling Splitwise again
            replay = self.client.post(
                reverse('splitwise-confirmations'),
                {
                    'transaction_id': tx['id'],
                    'group_id': grp['id'],
                    'split_mode': 'equal',
                    'include_self': True,
                    'explicit_confirmation': True,
                    'participants': [
                        {'is_self': True},
                        {'is_self': False, 'friend_id': f1['id']},
                        {'is_self': False, 'friend_id': f2['id']},
                    ],
                },
                HTTP_IDEMPOTENCY_KEY='idem-abc-1200',
                format='json',
            )
            self.assertEqual(replay.status_code, status.HTTP_201_CREATED)
            self.assertEqual(replay.data['id'], ok_resp.data['id'])
            self.assertEqual(mock_req.call_count, 1)

        # New idempotency key on same already-synced transaction is rejected (409 Conflict)
        dup_tx = self.client.post(
            reverse('splitwise-confirmations'),
            {
                'transaction_id': tx['id'],
                'group_id': grp['id'],
                'split_mode': 'equal',
                'include_self': True,
                'explicit_confirmation': True,
                'participants': [
                    {'is_self': True},
                    {'is_self': False, 'friend_id': f1['id']},
                ],
            },
            HTTP_IDEMPOTENCY_KEY='idem-abc-different',
            format='json',
        )
        self.assertEqual(dup_tx.status_code, status.HTTP_409_CONFLICT)

        # Check friend balance updated & suggestion history populated
        f1_updated = self.client.get(reverse('splitwise-friend-detail', args=[f1['id']])).data
        self.assertEqual(Decimal(f1_updated['net_balance']), Decimal('400.00'))

        tx2 = self.client.post(
            reverse('transaction-list'),
            {
                'merchant_name': 'ABC Grocery',
                'amount': '900.00',
                'category': 'Grocery',
                'payment_method': 'UPI',
                'external_reference': 'ABC-2',
            },
            format='json',
        ).data
        sug = self.client.get(reverse('suggestion-transaction', args=[tx2['id']]))
        self.assertTrue(sug.data['has_history'])
        self.assertEqual(len(sug.data['suggested_friends']), 2)

        # 401 from Splitwise marks connection as expired
        tx3 = self.client.post(
            reverse('transaction-list'),
            {
                'merchant_name': 'Swiggy',
                'amount': '500.00',
                'category': 'Food',
                'payment_method': 'UPI',
            },
            format='json',
        ).data
        with patch('requests.Session.request', return_value=_mock_http_response(401, {})):
            exp_resp = self.client.post(
                reverse('splitwise-confirmations'),
                {
                    'transaction_id': tx3['id'],
                    'split_mode': 'equal',
                    'include_self': True,
                    'explicit_confirmation': True,
                    'participants': [
                        {'is_self': True},
                        {'is_self': False, 'friend_id': f1['id']},
                    ],
                },
                format='json',
            )
        self.assertEqual(exp_resp.status_code, status.HTTP_401_UNAUTHORIZED)
        self.assertTrue(exp_resp.data['splitwise_auth_expired'])
        conn_after = SplitwiseConnection.objects.get(user=self.user)
        self.assertEqual(conn_after.status, 'expired')

        # Authorization check: other user cannot access this friend
        self.client.force_authenticate(user=self.other_user)
        forbidden = self.client.get(reverse('splitwise-friend-detail', args=[f1['id']]))
        self.assertEqual(forbidden.status_code, status.HTTP_404_NOT_FOUND)
