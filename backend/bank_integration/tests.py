import hashlib
import hmac
import json
from datetime import timedelta
from decimal import Decimal
from unittest.mock import MagicMock, patch
from cryptography.fernet import Fernet
from django.test import override_settings
from django.urls import reverse
from django.utils import timezone
from rest_framework import status
from rest_framework.test import APITestCase
from accounts.models import User, UserProfile
from bank_integration.models import BankConnection, BankTransactionLink, BankWebhookEvent
from transactions.models import Transaction, TransactionStatusChoices

TEST_FERNET_KEY = Fernet.generate_key().decode('utf-8')


def _mock_http_response(status_code=200, json_data=None):
    resp = MagicMock()
    resp.status_code = status_code
    resp.json.return_value = json_data or {}
    return resp


@override_settings(
    SPLITWISE_TOKEN_ENCRYPTION_KEY=TEST_FERNET_KEY,
    PLAID_CLIENT_ID='plaid_test_client',
    PLAID_SECRET='plaid_test_secret',
    PLAID_ENV='sandbox',
    PLAID_WEBHOOK_SECRET='plaid_wh_secret_123',
    TRUELAYER_CLIENT_ID='tl_test_client',
    TRUELAYER_CLIENT_SECRET='tl_test_secret',
    TRUELAYER_ENV='sandbox',
)
class InternationalBankProvidersTests(APITestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            email='intl@splitsmart.in', password='Password@123', username='intl'
        )
        UserProfile.objects.create(
            user=self.user, full_name='Rohan Mehta', country='United States'
        )
        self.other_user = User.objects.create_user(
            email='otherbank@splitsmart.in', password='Password@123', username='otherbank'
        )
        self.client.force_authenticate(user=self.user)

    def test_country_aware_provider_availability_and_institution_coverage(self):
        # US -> Plaid + Manual (no TrueLayer)
        us_resp = self.client.get(reverse('bank-providers'), {'country': 'United States'})
        self.assertEqual(us_resp.status_code, status.HTTP_200_OK)
        self.assertEqual(us_resp.data['country_code'], 'US')
        us_codes = [p['provider_code'] for p in us_resp.data['providers']]
        self.assertEqual(us_codes, ['plaid', 'manual'])

        # UK -> TrueLayer + Plaid + Manual
        uk_resp = self.client.get(reverse('bank-providers'), {'country': 'United Kingdom'})
        self.assertEqual(uk_resp.data['country_code'], 'GB')
        uk_codes = [p['provider_code'] for p in uk_resp.data['providers']]
        self.assertEqual(uk_codes, ['truelayer', 'plaid', 'manual'])

        # Germany (EU) -> TrueLayer + Plaid + Manual
        de_resp = self.client.get(reverse('bank-providers'), {'country': 'Germany'})
        self.assertEqual(de_resp.data['country_code'], 'DE')
        self.assertIn('truelayer', [p['provider_code'] for p in de_resp.data['providers']])

        # India -> Regional placeholder (unsupported yet) + Manual (always supported)
        in_resp = self.client.get(reverse('bank-providers'), {'country': 'India'})
        self.assertEqual(in_resp.data['country_code'], 'IN')
        in_map = {p['provider_code']: p for p in in_resp.data['providers']}
        self.assertFalse(in_map['regional_future']['supported_for_country'])
        self.assertTrue(in_map['manual']['supported_for_country'])
        self.assertNotIn('plaid', in_map)

        # Institution product coverage check on Plaid
        with patch(
            'requests.Session.request',
            return_value=_mock_http_response(
                200,
                {
                    'institution': {
                        'institution_id': 'ins_109508',
                        'name': 'First Platypus Bank',
                        'products': ['auth', 'transactions'],
                        'country_codes': ['US'],
                    }
                },
            ),
        ):
            cov = self.client.post(
                reverse('bank-provider-coverage'),
                {
                    'provider': 'plaid',
                    'country_code': 'US',
                    'institution_id': 'ins_109508',
                },
                format='json',
            )
        self.assertEqual(cov.status_code, status.HTTP_200_OK)
        self.assertTrue(cov.data['supported'])
        self.assertTrue(cov.data['transactions_supported'])

    def test_plaid_link_sync_pending_reconciliation_refund_webhook_and_revoke(self):
        # 1. Create Link Token
        with patch(
            'requests.Session.request',
            return_value=_mock_http_response(
                200, {'link_token': 'link-sandbox-xyz', 'expiration': '2026-12-20T18:00:00Z'}
            ),
        ):
            lt_resp = self.client.post(
                reverse('bank-plaid-link-token'),
                {'country_code': 'US'},
                format='json',
            )
        self.assertEqual(lt_resp.status_code, status.HTTP_201_CREATED)
        self.assertEqual(lt_resp.data['link_token'], 'link-sandbox-xyz')
        self.assertEqual(lt_resp.data['environment'], 'sandbox')

        # 2. Exchange public_token & run initial sync (1 pending + 1 posted charge)
        def exchange_and_initial_sync(method, url, **kwargs):
            if url.endswith('/item/public_token/exchange'):
                return _mock_http_response(
                    200, {'access_token': 'access-sandbox-secret-1', 'item_id': 'item_us_001'}
                )
            if url.endswith('/accounts/get'):
                return _mock_http_response(
                    200,
                    {
                        'accounts': [
                            {
                                'account_id': 'acc_us_1',
                                'name': 'Plaid Checking',
                                'mask': '4321',
                                'type': 'depository',
                            }
                        ]
                    },
                )
            if url.endswith('/transactions/sync'):
                return _mock_http_response(
                    200,
                    {
                        'added': [
                            {
                                'transaction_id': 'plaid_tx_pending_1',
                                'merchant_name': 'Whole Foods Market',
                                'name': 'WHOLE FOODS',
                                'amount': 84.50,
                                'iso_currency_code': 'USD',
                                'date': '2026-12-20',
                                'pending': True,
                                'payment_channel': 'in store',
                                'personal_finance_category': {
                                    'primary': 'GENERAL_MERCHANDISE',
                                    'detailed': 'GENERAL_MERCHANDISE_SUPERSTORES',
                                },
                            },
                            {
                                'transaction_id': 'plaid_tx_posted_2',
                                'merchant_name': 'Blue Bottle Coffee',
                                'name': 'BLUE BOTTLE',
                                'amount': 12.00,
                                'iso_currency_code': 'USD',
                                'date': '2026-12-19',
                                'pending': False,
                                'payment_channel': 'in store',
                                'personal_finance_category': {'primary': 'FOOD_AND_DRINK'},
                            },
                        ],
                        'modified': [],
                        'removed': [],
                        'next_cursor': 'cursor_v1',
                        'has_more': False,
                    },
                )
            raise AssertionError(f'Unexpected Plaid URL: {url}')

        with patch('requests.Session.request', side_effect=exchange_and_initial_sync):
            ex_resp = self.client.post(
                reverse('bank-plaid-exchange'),
                {
                    'public_token': 'public-sandbox-abc',
                    'country_code': 'US',
                    'institution_id': 'ins_109508',
                    'institution_name': 'First Platypus Bank',
                },
                format='json',
            )
        self.assertEqual(ex_resp.status_code, status.HTTP_201_CREATED)
        conn_id = ex_resp.data['connection']['id']
        self.assertEqual(ex_resp.data['connection']['account_mask'], '4321')
        self.assertEqual(ex_resp.data['initial_sync']['transactions_imported'], 2)

        # Ensure encrypted access_token is stored securely and never returned to client
        conn_obj = BankConnection.objects.get(id=conn_id)
        self.assertNotIn('access-sandbox-secret-1', conn_obj.encrypted_access_token)
        self.assertEqual(conn_obj.get_access_token(), 'access-sandbox-secret-1')
        self.assertNotIn('encrypted_access_token', ex_resp.data['connection'])

        pending_tx = Transaction.objects.get(
            user=self.user, bank_link__external_transaction_id='plaid_tx_pending_1'
        )
        self.assertEqual(pending_tx.status, TransactionStatusChoices.PENDING)

        # 3. Webhook SYNC_UPDATES_AVAILABLE:
        #    - reconciles plaid_tx_pending_1 -> posted plaid_tx_posted_1
        #    - refunds plaid_tx_posted_2 (-12.00)
        #    - skips duplicate plaid_tx_posted_2 if re-sent
        webhook_body = json.dumps(
            {
                'webhook_type': 'TRANSACTIONS',
                'webhook_code': 'SYNC_UPDATES_AVAILABLE',
                'item_id': 'item_us_001',
            }
        ).encode('utf-8')
        sig = hmac.new(b'plaid_wh_secret_123', webhook_body, hashlib.sha256).hexdigest()

        def webhook_sync_mock(method, url, **kwargs):
            if url.endswith('/transactions/sync'):
                return _mock_http_response(
                    200,
                    {
                        'added': [
                            {
                                'transaction_id': 'plaid_tx_posted_1',
                                'pending_transaction_id': 'plaid_tx_pending_1',
                                'merchant_name': 'Whole Foods Market',
                                'name': 'WHOLE FOODS #102',
                                'amount': 84.50,
                                'iso_currency_code': 'USD',
                                'date': '2026-12-20',
                                'pending': False,
                                'payment_channel': 'in store',
                                'personal_finance_category': {
                                    'primary': 'GENERAL_MERCHANDISE',
                                    'detailed': 'GENERAL_MERCHANDISE_GROCERIES',
                                },
                            },
                            {
                                'transaction_id': 'plaid_tx_refund_2',
                                'merchant_name': 'Blue Bottle Coffee',
                                'name': 'BLUE BOTTLE REFUND',
                                'amount': -12.00,
                                'iso_currency_code': 'USD',
                                'date': '2026-12-20',
                                'pending': False,
                                'payment_channel': 'in store',
                                'personal_finance_category': {'primary': 'FOOD_AND_DRINK'},
                            },
                        ],
                        'modified': [],
                        'removed': [],
                        'next_cursor': 'cursor_v2',
                        'has_more': False,
                    },
                )
            raise AssertionError(f'Unexpected URL: {url}')

        with patch('requests.Session.request', side_effect=webhook_sync_mock):
            wh_resp = self.client.post(
                reverse('bank-webhook', args=['plaid']),
                data=webhook_body,
                content_type='application/json',
                HTTP_X_PLAID_WEBHOOK_SIGNATURE=sig,
            )
        self.assertEqual(wh_resp.status_code, status.HTTP_200_OK)
        self.assertTrue(wh_resp.data['connection_matched'])
        self.assertEqual(wh_resp.data['sync']['pending_reconciled'], 1)
        self.assertEqual(wh_resp.data['sync']['refunds_processed'], 1)

        # Verify reconciled transaction updated in place (no duplicate created!)
        self.assertEqual(Transaction.objects.filter(user=self.user).count(), 2)
        pending_tx.refresh_from_db()
        self.assertEqual(pending_tx.status, TransactionStatusChoices.POSTED)
        self.assertEqual(
            pending_tx.status_logs.filter(to_status=TransactionStatusChoices.POSTED).count(), 1
        )
        link_after = BankTransactionLink.objects.get(transaction=pending_tx)
        self.assertEqual(link_after.external_transaction_id, 'plaid_tx_posted_1')
        self.assertEqual(link_after.pending_external_id, 'plaid_tx_pending_1')

        coffee_tx = Transaction.objects.get(user=self.user, merchant_name='Blue Bottle Coffee')
        self.assertEqual(coffee_tx.status, TransactionStatusChoices.REFUNDED)
        self.assertEqual(BankWebhookEvent.objects.filter(connection=conn_obj, processed=True).count(), 1)

        # 4. User isolation: other_user cannot sync or disconnect
        self.client.force_authenticate(user=self.other_user)
        other_sync = self.client.post(reverse('bank-sync', args=[conn_id]))
        self.assertEqual(other_sync.status_code, status.HTTP_404_NOT_FOUND)
        other_disc = self.client.post(reverse('bank-disconnect', args=[conn_id]))
        self.assertEqual(other_disc.status_code, status.HTTP_404_NOT_FOUND)

        # 5. Disconnect & revoke calls /item/remove and clears tokens
        self.client.force_authenticate(user=self.user)
        with patch(
            'requests.Session.request',
            return_value=_mock_http_response(200, {'request_id': 'req_123'}),
        ) as mock_remove:
            disc_resp = self.client.post(reverse('bank-disconnect', args=[conn_id]))
        self.assertEqual(disc_resp.status_code, status.HTTP_200_OK)
        self.assertTrue(disc_resp.data['disconnected'])
        self.assertTrue(disc_resp.data['provider_revoked'])
        self.assertEqual(mock_remove.call_count, 1)

        conn_obj.refresh_from_db()
        self.assertEqual(conn_obj.status, 'disconnected')
        self.assertEqual(conn_obj.encrypted_access_token, '')

    def test_truelayer_oauth_pending_and_posted_reconciliation_and_token_refresh(self):
        # 1. Start TrueLayer OAuth for UK
        auth_resp = self.client.get(
            reverse('bank-truelayer-authorize'),
            {'country': 'United Kingdom'},
        )
        self.assertEqual(auth_resp.status_code, status.HTTP_200_OK)
        self.assertIn('auth.truelayer-sandbox.com', auth_resp.data['authorize_url'])
        state_val = auth_resp.data['state']

        def tl_exchange_and_sync(method, url, **kwargs):
            if url.endswith('/connect/token'):
                return _mock_http_response(
                    200,
                    {
                        'access_token': 'tl_access_1',
                        'refresh_token': 'tl_refresh_1',
                        'expires_in': 3600,
                    },
                )
            if url.endswith('/data/v1/accounts'):
                return _mock_http_response(
                    200,
                    {
                        'results': [
                            {
                                'account_id': 'tl_acc_uk_1',
                                'account_type': 'TRANSACTION',
                                'display_name': 'Monzo Current',
                                'account_number': {'number': '12345678'},
                                'provider': {'provider_id': 'uk-ob-monzo', 'display_name': 'Monzo'},
                            }
                        ]
                    },
                )
            if url.endswith('/transactions/pending'):
                return _mock_http_response(
                    200,
                    {
                        'results': [
                            {
                                'transaction_id': 'tl_pend_1',
                                'timestamp': '2026-12-20T10:00:00Z',
                                'description': 'TESCO STORES 2104',
                                'merchant_name': 'Tesco',
                                'amount': -45.20,
                                'currency': 'GBP',
                                'transaction_type': 'DEBIT',
                                'transaction_category': 'PURCHASE',
                            }
                        ]
                    },
                )
            if url.endswith('/transactions'):
                return _mock_http_response(200, {'results': []})
            raise AssertionError(f'Unexpected TrueLayer URL: {url}')

        with patch('requests.Session.request', side_effect=tl_exchange_and_sync):
            ex_resp = self.client.post(
                reverse('bank-truelayer-exchange'),
                {'code': 'tl_code_99', 'state': state_val},
                format='json',
            )
        self.assertEqual(ex_resp.status_code, status.HTTP_201_CREATED)
        conn_id = ex_resp.data['connection']['id']
        self.assertEqual(ex_resp.data['connection']['provider'], 'truelayer')
        self.assertEqual(ex_resp.data['connection']['account_mask'], '5678')
        self.assertEqual(ex_resp.data['initial_sync']['transactions_imported'], 1)

        tesco_tx = Transaction.objects.get(user=self.user, merchant_name='Tesco')
        self.assertEqual(tesco_tx.status, TransactionStatusChoices.PENDING)
        self.assertEqual(tesco_tx.amount, Decimal('45.20'))
        self.assertEqual(tesco_tx.currency, 'GBP')

        # Expire access token and verify automatic refresh + pending->posted reconciliation
        conn_obj = BankConnection.objects.get(id=conn_id)
        conn_obj.token_expires_at = timezone.now() - timedelta(minutes=5)
        conn_obj.save(update_fields=['token_expires_at'])

        def tl_refresh_and_reconcile(method, url, **kwargs):
            if url.endswith('/connect/token'):
                return _mock_http_response(
                    200,
                    {
                        'access_token': 'tl_access_refreshed_2',
                        'refresh_token': 'tl_refresh_2',
                        'expires_in': 3600,
                    },
                )
            if url.endswith('/transactions/pending'):
                return _mock_http_response(200, {'results': []})
            if url.endswith('/transactions'):
                return _mock_http_response(
                    200,
                    {
                        'results': [
                            {
                                'transaction_id': 'tl_posted_1',
                                'timestamp': '2026-12-20T12:00:00Z',
                                'description': 'TESCO STORES 2104',
                                'merchant_name': 'Tesco',
                                'amount': -45.20,
                                'currency': 'GBP',
                                'transaction_type': 'DEBIT',
                                'transaction_category': 'PURCHASE',
                            }
                        ]
                    },
                )
            raise AssertionError(f'Unexpected TrueLayer URL: {url}')

        with patch('requests.Session.request', side_effect=tl_refresh_and_reconcile):
            sync_resp = self.client.post(reverse('bank-sync', args=[conn_id]))
        self.assertEqual(sync_resp.status_code, status.HTTP_200_OK)
        self.assertEqual(sync_resp.data['sync_log']['pending_reconciled'], 1)
        self.assertEqual(Transaction.objects.filter(user=self.user).count(), 1)
        tesco_tx.refresh_from_db()
        self.assertEqual(tesco_tx.status, TransactionStatusChoices.POSTED)
        conn_obj.refresh_from_db()
        self.assertEqual(conn_obj.get_access_token(), 'tl_access_refreshed_2')
