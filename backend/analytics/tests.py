from datetime import timedelta
from decimal import Decimal
from django.contrib.auth import get_user_model
from django.utils import timezone
from rest_framework import status
from rest_framework.test import APITestCase
from accounts.models import UserProfile
from merchants.models import CategoryChoices
from splitwise.models import (
    ExpenseConfirmation,
    ExpenseConfirmationParticipant,
    ExpenseStatusChoices,
    Friend,
    SplitwiseFriendStatusChoices,
)
from transactions.models import (
    SplitStatusChoices,
    Transaction,
    TransactionStatusChoices,
)

User = get_user_model()


class AnalyticsPhase8Tests(APITestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            username='analytics_user',
            email='analytics@splitsmart.in',
            password='Password@123',
        )
        UserProfile.objects.update_or_create(
            user=self.user,
            defaults={'full_name': 'Sanchit', 'country': 'India', 'default_currency': 'INR'},
        )
        self.client.force_authenticate(user=self.user)

        self.rahul = Friend.objects.create(
            user=self.user,
            name='Rahul',
            email='rahul@splitsmart.in',
            splitwise_friend_id='30001',
            splitwise_status=SplitwiseFriendStatusChoices.CONNECTED,
            net_balance=Decimal('600.00'),
        )
        self.aman = Friend.objects.create(
            user=self.user,
            name='Aman',
            email='aman@splitsmart.in',
            splitwise_friend_id='30002',
            splitwise_status=SplitwiseFriendStatusChoices.CONNECTED,
            net_balance=Decimal('-250.00'),
        )

    def test_empty_state_analytics(self):
        resp = self.client.get('/api/analytics/summary/?scope=month')
        self.assertEqual(resp.status_code, status.HTTP_200_OK)
        self.assertEqual(resp.data['transaction_count'], 0)
        self.assertEqual(resp.data['totals']['total_paid_by_user'], 0.0)
        self.assertEqual(resp.data['category_breakdown'], [])
        self.assertEqual(resp.data['top_merchants'], [])
        self.assertEqual(resp.data['spending_by_currency'], [])
        self.assertEqual(resp.data['pending_balances']['owed_to_you'], 600.0)
        self.assertEqual(resp.data['pending_balances']['you_owe'], 250.0)
        self.assertEqual(resp.data['pending_balances']['net_pending_balance'], 350.0)

    def test_personal_vs_shared_refunds_reversals_comparison_and_currencies(self):
        now = timezone.now()
        last_month = now - timedelta(days=32)

        # Split expense in current month: ₹1,200 (self ₹400, Rahul ₹400, Aman ₹400)
        tx_split = Transaction.objects.create(
            user=self.user,
            merchant_name='ABC Grocery',
            amount=Decimal('1200.00'),
            currency='INR',
            occurred_at=now,
            category=CategoryChoices.GROCERY,
            status=TransactionStatusChoices.POSTED,
            split_status=SplitStatusChoices.SPLIT,
        )
        conf = ExpenseConfirmation.objects.create(
            user=self.user,
            transaction=tx_split,
            split_mode='equal',
            include_self=True,
            total_amount=Decimal('1200.00'),
            expense_status=ExpenseStatusChoices.SYNCED,
            explicit_confirmation=True,
            is_simulated=False,
        )
        ExpenseConfirmationParticipant.objects.create(
            confirmation=conf, is_self=True, participant_name='You', share_amount=Decimal('400.00')
        )
        ExpenseConfirmationParticipant.objects.create(
            confirmation=conf, friend=self.rahul, is_self=False, participant_name='Rahul', share_amount=Decimal('400.00')
        )
        ExpenseConfirmationParticipant.objects.create(
            confirmation=conf, friend=self.aman, is_self=False, participant_name='Aman', share_amount=Decimal('400.00')
        )

        # Personal expense in current month: ₹500
        Transaction.objects.create(
            user=self.user,
            merchant_name='Zomato',
            amount=Decimal('500.00'),
            currency='INR',
            occurred_at=now,
            category=CategoryChoices.FOOD,
            status=TransactionStatusChoices.POSTED,
            split_status=SplitStatusChoices.PERSONAL,
        )

        # USD expense in current month: $50
        Transaction.objects.create(
            user=self.user,
            merchant_name='Whole Foods',
            amount=Decimal('50.00'),
            currency='USD',
            occurred_at=now,
            category=CategoryChoices.GROCERY,
            status=TransactionStatusChoices.POSTED,
            split_status=SplitStatusChoices.PERSONAL,
        )

        # Excluded: refunded ₹900, reversed ₹300, failed ₹200
        Transaction.objects.create(
            user=self.user,
            merchant_name='Amazon Refund',
            amount=Decimal('900.00'),
            currency='INR',
            occurred_at=now,
            category=CategoryChoices.SHOPPING,
            status=TransactionStatusChoices.REFUNDED,
        )
        Transaction.objects.create(
            user=self.user,
            merchant_name='Uber Reversed',
            amount=Decimal('300.00'),
            currency='INR',
            occurred_at=now,
            category=CategoryChoices.TRAVEL,
            status=TransactionStatusChoices.REVERSED,
        )
        Transaction.objects.create(
            user=self.user,
            merchant_name='Swiggy Failed',
            amount=Decimal('200.00'),
            currency='INR',
            occurred_at=now,
            category=CategoryChoices.FOOD,
            status=TransactionStatusChoices.FAILED,
        )

        # Previous month expense: ₹1,000 for monthly comparison
        Transaction.objects.create(
            user=self.user,
            merchant_name='Rent',
            amount=Decimal('1000.00'),
            currency='INR',
            occurred_at=last_month,
            category=CategoryChoices.RENT,
            status=TransactionStatusChoices.POSTED,
        )

        # INR-filtered current month summary
        resp = self.client.get(
            f'/api/analytics/summary/?scope=month&currency=INR&reference_date={now.isoformat()}'
        )
        self.assertEqual(resp.status_code, status.HTTP_200_OK)
        self.assertEqual(resp.data['transaction_count'], 2)
        self.assertEqual(resp.data['totals']['total_paid_by_user'], 1700.0)
        self.assertEqual(resp.data['totals']['total_shared_with_friends'], 800.0)
        self.assertEqual(resp.data['totals']['personal_spending'], 500.0)
        self.assertEqual(resp.data['totals']['user_share_of_splits'], 400.0)
        self.assertEqual(resp.data['totals']['net_user_spending'], 900.0)

        # Excluded refunds/reversals/failed tracked separately
        self.assertEqual(resp.data['excluded_summary']['refunded_total'], 900.0)
        self.assertEqual(resp.data['excluded_summary']['reversed_total'], 300.0)
        self.assertEqual(resp.data['excluded_summary']['failed_total'], 200.0)

        # Monthly comparison: 1700 vs 1000 => +70%
        self.assertEqual(resp.data['monthly_comparison']['current_month_total'], 1700.0)
        self.assertEqual(resp.data['monthly_comparison']['previous_month_total'], 1000.0)
        self.assertEqual(resp.data['monthly_comparison']['delta_percentage'], 70.0)
        self.assertEqual(resp.data['monthly_comparison']['direction'], 'up')

        # Daily & Weekly buckets present
        self.assertEqual(len(resp.data['daily_trend']), 7)
        self.assertEqual(len(resp.data['weekly_buckets']), 4)

        # All-currency summary splits INR and USD separately
        all_resp = self.client.get(
            f'/api/analytics/summary/?scope=month&reference_date={now.isoformat()}'
        )
        self.assertEqual(all_resp.status_code, status.HTTP_200_OK)
        currencies = {item['currency'] for item in all_resp.data['spending_by_currency']}
        self.assertEqual(currencies, {'INR', 'USD'})
        # Date range filter test (using local IST date matching Django TIME_ZONE)
        date_str = timezone.localtime(now).date().isoformat()
        range_resp = self.client.get(
            f'/api/analytics/summary/?date_from={date_str}&date_to={date_str}&currency=USD'
        )
        self.assertEqual(range_resp.status_code, status.HTTP_200_OK)
        self.assertEqual(range_resp.data['transaction_count'], 1)
        self.assertEqual(range_resp.data['totals']['total_paid_by_user'], 50.0)
