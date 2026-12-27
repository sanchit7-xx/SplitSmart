from collections import defaultdict
from datetime import date, timedelta
from decimal import Decimal
from django.utils import timezone
from merchants.models import CategoryChoices
from splitwise.models import ExpenseStatusChoices, Friend
from transactions.models import SplitStatusChoices, Transaction, TransactionStatusChoices

CATEGORY_COLORS = {
    CategoryChoices.FOOD: '#168A45',
    CategoryChoices.GROCERY: '#F59E0B',
    CategoryChoices.TRAVEL: '#0EA5E9',
    CategoryChoices.SHOPPING: '#2563EB',
    CategoryChoices.ENTERTAINMENT: '#EC4899',
    CategoryChoices.RENT: '#6366F1',
    CategoryChoices.UTILITIES: '#8B5CF6',
    CategoryChoices.OTHERS: '#94A3B8',
}

ACTIVE_SPEND_STATUSES = {
    TransactionStatusChoices.POSTED,
    TransactionStatusChoices.PENDING,
}

ACTIVE_EXPENSE_STATUSES = {
    ExpenseStatusChoices.SYNCED,
    ExpenseStatusChoices.CONFIRMED,
    ExpenseStatusChoices.SIMULATED_SYNCED,
}


def _get_split_breakdown(tx: Transaction) -> tuple[Decimal, Decimal]:
    """
    Returns (user_share, friends_share) for a single transaction without double counting.
    Only considers the most recent active ExpenseConfirmation.
    - Personal or unsplit waiting transaction: (tx.amount, 0.00)
    - Split transaction with active confirmation: (self_share, friends_share)
    """
    if tx.split_status != SplitStatusChoices.SPLIT:
        return tx.amount, Decimal('0.00')

    active_conf = next(
        (
            c
            for c in tx.expense_confirmations.all()
            if c.expense_status in ACTIVE_EXPENSE_STATUSES
        ),
        None,
    )
    if not active_conf:
        return tx.amount, Decimal('0.00')

    friends_share = Decimal('0.00')
    self_share = Decimal('0.00')
    for p in active_conf.participants.all():
        if p.is_self:
            self_share += p.share_amount
        else:
            friends_share += p.share_amount

    if self_share == Decimal('0.00') and friends_share == Decimal('0.00'):
        return tx.amount, Decimal('0.00')

    if self_share == Decimal('0.00'):
        self_share = max(Decimal('0.00'), tx.amount - friends_share)

    return self_share, friends_share


def _deduplicate_transactions(txs: list[Transaction]) -> list[Transaction]:
    """Guarantee zero double counting by transaction ID and dedup_hash."""
    seen_ids = set()
    seen_hashes = set()
    unique = []
    for tx in txs:
        if tx.id in seen_ids:
            continue
        if tx.dedup_hash and tx.dedup_hash in seen_hashes:
            continue
        seen_ids.add(tx.id)
        if tx.dedup_hash:
            seen_hashes.add(tx.dedup_hash)
        unique.append(tx)
    return unique


def _compute_pending_balances(user) -> dict:
    friends = Friend.objects.filter(user=user)
    owed_to_you = sum(
        (f.net_balance for f in friends if f.net_balance > 0),
        Decimal('0.00'),
    )
    you_owe = sum(
        (abs(f.net_balance) for f in friends if f.net_balance < 0),
        Decimal('0.00'),
    )
    return {
        'owed_to_you': float(owed_to_you),
        'you_owe': float(you_owe),
        'net_pending_balance': float(owed_to_you - you_owe),
    }


def _filter_by_scope_and_dates(
    txs: list[Transaction],
    *,
    scope: str,
    ref_local,
    date_from: date | None = None,
    date_to: date | None = None,
    currency: str | None = None,
) -> list[Transaction]:
    result = []
    ref_date = ref_local.date()

    for tx in txs:
        if currency and tx.currency.upper() != currency.upper():
            continue
        tx_local = timezone.localtime(tx.occurred_at)
        tx_date = tx_local.date()

        if date_from or date_to:
            if date_from and tx_date < date_from:
                continue
            if date_to and tx_date > date_to:
                continue
            result.append(tx)
            continue

        if scope == 'today':
            if tx_date == ref_date:
                result.append(tx)
        elif scope == 'week':
            if ref_date - timedelta(days=6) <= tx_date <= ref_date:
                result.append(tx)
        elif scope == 'month':
            if tx_local.year == ref_local.year and tx_local.month == ref_local.month:
                result.append(tx)
        elif scope == '3months':
            if ref_date - timedelta(days=89) <= tx_date <= ref_date:
                result.append(tx)
        elif scope == 'year':
            if tx_local.year == ref_local.year:
                result.append(tx)
        else:
            result.append(tx)

    return result


def compute_dashboard_summary(user, reference_dt=None) -> dict:
    ref = timezone.localtime(reference_dt or timezone.now())
    raw_txs = list(
        Transaction.objects.filter(user=user)
        .prefetch_related('expense_confirmations__participants')
        .order_by('-occurred_at', '-created_at')
    )
    user_txs = _deduplicate_transactions(raw_txs)

    month_txs = [
        tx
        for tx in user_txs
        if timezone.localtime(tx.occurred_at).year == ref.year
        and timezone.localtime(tx.occurred_at).month == ref.month
    ]

    total_paid = Decimal('0.00')
    shared_with_friends = Decimal('0.00')
    personal_spending = Decimal('0.00')

    for tx in month_txs:
        if tx.status not in ACTIVE_SPEND_STATUSES:
            continue
        total_paid += tx.amount
        user_share, friends_share = _get_split_breakdown(tx)
        shared_with_friends += friends_share
        if tx.split_status != SplitStatusChoices.SPLIT:
            personal_spending += tx.amount
        else:
            personal_spending += user_share

    total_expenses = max(Decimal('0.00'), total_paid - shared_with_friends)
    balances = _compute_pending_balances(user)

    waiting_txs = [
        tx
        for tx in user_txs
        if tx.split_status == SplitStatusChoices.WAITING
        and tx.status in ACTIVE_SPEND_STATUSES
    ]

    status_counts = defaultdict(int)
    for tx in user_txs:
        status_counts[tx.status] += 1

    return {
        'total_expenses_this_month': float(total_expenses),
        'total_paid_by_user_this_month': float(total_paid),
        'personal_spending_this_month': float(personal_spending),
        'amount_shared_with_friends_this_month': float(shared_with_friends),
        'net_pending_balance': balances['net_pending_balance'],
        'owed_to_you': balances['owed_to_you'],
        'you_owe': balances['you_owe'],
        'waiting_to_split_count': len(waiting_txs),
        'waiting_to_split_amount': float(sum((t.amount for t in waiting_txs), Decimal('0.00'))),
        'status_breakdown': {
            choice: status_counts[choice] for choice in TransactionStatusChoices.values
        },
    }


def compute_analytics_summary(
    user,
    scope: str = 'month',
    reference_dt=None,
    date_from: date | None = None,
    date_to: date | None = None,
    currency: str | None = None,
) -> dict:
    ref = timezone.localtime(reference_dt or timezone.now())
    raw_txs = list(
        Transaction.objects.filter(user=user)
        .prefetch_related('expense_confirmations__participants')
        .order_by('-occurred_at', '-created_at')
    )
    all_txs = _deduplicate_transactions(raw_txs)

    scoped_all_statuses = _filter_by_scope_and_dates(
        all_txs,
        scope=scope,
        ref_local=ref,
        date_from=date_from,
        date_to=date_to,
        currency=currency,
    )

    scoped_active = [tx for tx in scoped_all_statuses if tx.status in ACTIVE_SPEND_STATUSES]
    active_all = [
        tx
        for tx in all_txs
        if tx.status in ACTIVE_SPEND_STATUSES
        and (not currency or tx.currency.upper() == currency.upper())
    ]

    # Excluded refunds / reversals / failed summary (never counted as active spend)
    excluded_refunds = sum(
        (tx.amount for tx in scoped_all_statuses if tx.status == TransactionStatusChoices.REFUNDED),
        Decimal('0.00'),
    )
    excluded_reversals = sum(
        (tx.amount for tx in scoped_all_statuses if tx.status == TransactionStatusChoices.REVERSED),
        Decimal('0.00'),
    )
    excluded_failed = sum(
        (tx.amount for tx in scoped_all_statuses if tx.status == TransactionStatusChoices.FAILED),
        Decimal('0.00'),
    )

    # Personal vs Shared totals (avoiding double counting)
    total_paid_by_user = Decimal('0.00')
    total_shared_with_friends = Decimal('0.00')
    personal_spending = Decimal('0.00')
    user_share_of_splits = Decimal('0.00')

    for tx in scoped_active:
        total_paid_by_user += tx.amount
        user_share, friends_share = _get_split_breakdown(tx)
        if tx.split_status == SplitStatusChoices.SPLIT:
            total_shared_with_friends += friends_share
            user_share_of_splits += user_share
        else:
            personal_spending += tx.amount

    net_user_spending = personal_spending + user_share_of_splits

    # Monthly spending (last 6 months) with personal vs shared split
    monthly_spending = []
    for offset in range(5, -1, -1):
        month_index = ref.month - 1 - offset
        year = ref.year + (month_index // 12)
        month = (month_index % 12) + 1
        first_day = ref.replace(year=year, month=month, day=1)

        m_paid = Decimal('0.00')
        m_shared = Decimal('0.00')
        m_personal = Decimal('0.00')
        for tx in active_all:
            tx_local = timezone.localtime(tx.occurred_at)
            if tx_local.year == year and tx_local.month == month:
                m_paid += tx.amount
                u_share, f_share = _get_split_breakdown(tx)
                m_shared += f_share
                m_personal += u_share

        monthly_spending.append(
            {
                'month_key': f'{year}-{month:02d}',
                'label': first_day.strftime('%b'),
                'total': float(m_paid),
                'net_user_total': float(m_personal),
                'shared_total': float(m_shared),
            }
        )

    # Monthly comparison (current month vs previous month)
    current_month_paid = Decimal(str(monthly_spending[-1]['total'])) if monthly_spending else Decimal('0.00')
    previous_month_paid = Decimal(str(monthly_spending[-2]['total'])) if len(monthly_spending) >= 2 else Decimal('0.00')
    delta_amount = current_month_paid - previous_month_paid
    if previous_month_paid > 0:
        delta_pct = float(((delta_amount / previous_month_paid) * 100).quantize(Decimal('0.1')))
    elif current_month_paid > 0:
        delta_pct = 100.0
    else:
        delta_pct = 0.0

    monthly_comparison = {
        'current_month_label': monthly_spending[-1]['label'] if monthly_spending else ref.strftime('%b'),
        'current_month_total': float(current_month_paid),
        'previous_month_label': monthly_spending[-2]['label'] if len(monthly_spending) >= 2 else '',
        'previous_month_total': float(previous_month_paid),
        'delta_amount': float(delta_amount),
        'delta_percentage': delta_pct,
        'direction': 'up' if delta_amount > 0 else ('down' if delta_amount < 0 else 'flat'),
    }

    # Category-wise breakdown
    grand_total = total_paid_by_user
    category_breakdown = []
    for cat in CategoryChoices.values:
        matching = [tx for tx in scoped_active if tx.category == cat]
        if not matching:
            continue
        cat_total = sum((tx.amount for tx in matching), Decimal('0.00'))
        cat_shared = Decimal('0.00')
        cat_personal = Decimal('0.00')
        for tx in matching:
            u_share, f_share = _get_split_breakdown(tx)
            cat_personal += u_share
            cat_shared += f_share
        pct = float(((cat_total / grand_total) * 100).quantize(Decimal('0.1'))) if grand_total > 0 else 0.0
        category_breakdown.append(
            {
                'category': cat,
                'total': float(cat_total),
                'personal_total': float(cat_personal),
                'shared_total': float(cat_shared),
                'percentage': pct,
                'color': CATEGORY_COLORS.get(cat, '#94A3B8'),
                'transaction_count': len(matching),
            }
        )
    category_breakdown.sort(key=lambda item: item['total'], reverse=True)

    # Merchant-wise spending & Top Merchants
    merchant_map = {}
    for tx in scoped_active:
        u_share, f_share = _get_split_breakdown(tx)
        entry = merchant_map.get(tx.merchant_name)
        if entry:
            entry['total'] += tx.amount
            entry['personal_total'] += u_share
            entry['shared_total'] += f_share
            entry['transaction_count'] += 1
        else:
            merchant_map[tx.merchant_name] = {
                'merchant_name': tx.merchant_name,
                'category': tx.category,
                'currency': tx.currency,
                'total': tx.amount,
                'personal_total': u_share,
                'shared_total': f_share,
                'transaction_count': 1,
            }

    all_merchants = sorted(
        (
            {
                'merchant_name': m['merchant_name'],
                'category': m['category'],
                'currency': m['currency'],
                'total': float(m['total']),
                'personal_total': float(m['personal_total']),
                'shared_total': float(m['shared_total']),
                'transaction_count': m['transaction_count'],
            }
            for m in merchant_map.values()
        ),
        key=lambda item: item['total'],
        reverse=True,
    )
    top_merchants = all_merchants[:8]

    # Daily spending trend (last 7 days)
    daily_trend = []
    for i in range(6, -1, -1):
        day = (ref - timedelta(days=i)).date()
        total = sum(
            (
                tx.amount
                for tx in active_all
                if timezone.localtime(tx.occurred_at).date() == day
            ),
            Decimal('0.00'),
        )
        daily_trend.append(
            {
                'label': day.strftime('%a'),
                'date': day.isoformat(),
                'total': float(total),
            }
        )

    # Weekly spending trend (last 4 weeks: W1..W4)
    weekly_buckets = []
    for w_idx in range(3, -1, -1):
        end_day = ref.date() - timedelta(days=w_idx * 7)
        start_day = end_day - timedelta(days=6)
        w_total = sum(
            (
                tx.amount
                for tx in active_all
                if start_day <= timezone.localtime(tx.occurred_at).date() <= end_day
            ),
            Decimal('0.00'),
        )
        weekly_buckets.append(
            {
                'label': f'W{4 - w_idx}',
                'date_from': start_day.isoformat(),
                'date_to': end_day.isoformat(),
                'total': float(w_total),
            }
        )

    # Spending by currency (never mixes currencies without label)
    currency_map = {}
    for tx in scoped_active:
        u_share, f_share = _get_split_breakdown(tx)
        c_entry = currency_map.get(tx.currency)
        if c_entry:
            c_entry['total_paid'] += tx.amount
            c_entry['personal_total'] += u_share
            c_entry['shared_total'] += f_share
            c_entry['transaction_count'] += 1
        else:
            currency_map[tx.currency] = {
                'currency': tx.currency,
                'total_paid': tx.amount,
                'personal_total': u_share,
                'shared_total': f_share,
                'transaction_count': 1,
            }
    spending_by_currency = sorted(
        (
            {
                'currency': c['currency'],
                'total_paid': float(c['total_paid']),
                'personal_total': float(c['personal_total']),
                'shared_total': float(c['shared_total']),
                'transaction_count': c['transaction_count'],
            }
            for c in currency_map.values()
        ),
        key=lambda item: item['total_paid'],
        reverse=True,
    )

    balances = _compute_pending_balances(user)

    return {
        'scope': scope,
        'date_from': date_from.isoformat() if date_from else None,
        'date_to': date_to.isoformat() if date_to else None,
        'currency_filter': currency.upper() if currency else None,
        'transaction_count': len(scoped_active),
        'totals': {
            'total_monthly_spending': float(current_month_paid),
            'total_paid_by_user': float(total_paid_by_user),
            'net_user_spending': float(net_user_spending),
            'personal_spending': float(personal_spending),
            'user_share_of_splits': float(user_share_of_splits),
            'total_shared_with_friends': float(total_shared_with_friends),
        },
        'pending_balances': balances,
        'excluded_summary': {
            'refunded_total': float(excluded_refunds),
            'reversed_total': float(excluded_reversals),
            'failed_total': float(excluded_failed),
            'refunded_count': sum(1 for t in scoped_all_statuses if t.status == TransactionStatusChoices.REFUNDED),
            'reversed_count': sum(1 for t in scoped_all_statuses if t.status == TransactionStatusChoices.REVERSED),
            'failed_count': sum(1 for t in scoped_all_statuses if t.status == TransactionStatusChoices.FAILED),
        },
        'monthly_comparison': monthly_comparison,
        'monthly_spending': monthly_spending,
        'category_breakdown': category_breakdown,
        'merchant_spending': top_merchants,
        'top_merchants': top_merchants,
        'weekly_trend': daily_trend,
        'daily_trend': daily_trend,
        'weekly_buckets': weekly_buckets,
        'spending_by_currency': spending_by_currency,
    }
