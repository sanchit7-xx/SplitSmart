from datetime import datetime
from decimal import Decimal
from django.utils import timezone
from accounts.models import User, UserProfile
from bank_integration.models import BankConnection
from merchants.models import MerchantAlias
from merchants.services import resolve_or_create_merchant
from splitwise.models import (
    Friend,
    FriendGroupMapping,
    SplitwiseConnection,
    SplitwiseGroup,
)
from splitwise.services import seed_local_demo_split
from transactions.models import (
    DetectionSourceChoices,
    SplitStatusChoices,
    Transaction,
    TransactionStatusChoices,
    compute_transaction_dedup_hash,
)


def _ist(dt_str: str):
    dt = datetime.fromisoformat(dt_str)
    if timezone.is_naive(dt):
        return timezone.make_aware(dt, timezone.get_current_timezone())
    return dt


def seed_demo_data_for_user(user: User) -> dict:
    """Idempotently populate realistic Indian Rupee demo data for a user."""
    profile, _ = UserProfile.objects.get_or_create(
        user=user,
        defaults={
            'full_name': 'Rohan Mehta',
            'phone': '+91 98765 43210',
            'upi_id': 'rohan.mehta@okaxis',
            'country': 'India',
            'default_currency': 'INR',
        },
    )

    SplitwiseConnection.objects.get_or_create(
        user=user,
        defaults={
            'status': 'not_connected',
            'display_label': 'Splitwise Account',
            'is_simulated': False,
        },
    )

    BankConnection.objects.get_or_create(
        user=user,
        bank_name='HDFC Bank',
        account_mask='XX4821',
        defaults={
            'provider': 'regional_future',
            'country_code': 'IN',
            'environment': 'sandbox',
            'account_type': 'savings',
            'status': 'mock_linked',
            'is_simulated': True,
        },
    )

    # Merchants & Aliases
    merchant_specs = [
        ('ABC Grocery', 'Grocery', 'Indiranagar, Bengaluru', ['ABC GROCERY BLR', 'ABC GROCERY*UPI']),
        ('Swiggy', 'Food', 'Online Order', ['SWIGGY*ORDER', 'SWIGGY INSTAMART']),
        ('Uber India', 'Travel', 'Bengaluru', ['UBER TRIP INDIA', 'UBER*BLR']),
        ('Blue Tokai Coffee', 'Food', '100 Feet Rd', ['BLUE TOKAI*IND']),
        ('BigBasket', 'Grocery', 'Online Delivery', ['BIGBASKET*SUPER']),
        ('BookMyShow', 'Entertainment', 'PVR Koramangala', ['BOOKMYSHOW*PVR']),
        ('Zomato', 'Food', 'Online Order', ['ZOMATO*ORDER']),
        ('BESCOM Electricity', 'Utilities', 'Bill Pay', ['BESCOM*BBPS']),
        ('Prestige Flat Rent', 'Rent', 'Bank Transfer', ['NEFT-PRESTIGE-RENT']),
        ('Zara India', 'Shopping', 'Phoenix Marketcity', ['ZARA*PHOENIX']),
        ('Airtel Fiber', 'Utilities', 'Autopay', ['AIRTEL*BROADBAND']),
        ('Apollo Pharmacy', 'Others', 'HSR Layout', ['APOLLO*PHARMACY']),
    ]
    for name, cat, loc, aliases in merchant_specs:
        merchant, _ = resolve_or_create_merchant(name, default_category=cat, location=loc)
        merchant.is_verified = True
        merchant.save(update_fields=['is_verified'])
        for alias_text in aliases:
            MerchantAlias.objects.get_or_create(
                alias_text=alias_text,
                defaults={'merchant': merchant},
            )

    # Friends
    friends_specs = [
        ('Aarav Sharma', 'aarav.sharma@gmail.com', '+91 98201 11223', '#0EA5E9', 'connected', Decimal('300.00')),
        ('Priya Nair', 'priya.nair@outlook.com', '+91 99104 44556', '#8B5CF6', 'connected', Decimal('0.00')),
        ('Kabir Verma', 'kabir.v@yahoo.in', '+91 98450 77889', '#F97316', 'connected', Decimal('-1040.00')),
        ('Ananya Iyer', 'ananya.iyer@gmail.com', '+91 97412 33445', '#EC4899', 'pending', Decimal('0.00')),
        ('Vikram Patel', 'vikram.patel@gmail.com', '+91 98980 55667', '#10B981', 'not_linked', Decimal('0.00')),
        ('Meera Krishnan', 'meera.k@icloud.com', '+91 98111 99001', '#6366F1', 'connected', Decimal('160.00')),
    ]
    friends_by_name = {}
    for name, email, phone, color, sw_status, init_bal in friends_specs:
        friend, _ = Friend.objects.get_or_create(
            user=user,
            name=name,
            defaults={
                'email': email,
                'phone': phone,
                'avatar_color': color,
                'splitwise_status': sw_status,
                'net_balance': init_bal,
            },
        )
        friends_by_name[name] = friend

    # Groups & mappings
    groups_specs = [
        ('Flat 402 Crew', 'home', ['Aarav Sharma', 'Priya Nair', 'Kabir Verma']),
        ('Indiranagar Lunch Gang', 'office', ['Priya Nair', 'Ananya Iyer', 'Meera Krishnan']),
        ('Goa Weekend 2026', 'trip', ['Aarav Sharma', 'Kabir Verma', 'Ananya Iyer', 'Vikram Patel']),
        ('Weekend Outings', 'friends', ['Aarav Sharma', 'Priya Nair', 'Meera Krishnan']),
    ]
    groups_by_name = {}
    for g_name, g_type, members in groups_specs:
        grp, _ = SplitwiseGroup.objects.get_or_create(
            user=user,
            name=g_name,
            defaults={'group_type': g_type},
        )
        for m_name in members:
            FriendGroupMapping.objects.get_or_create(group=grp, friend=friends_by_name[m_name])
        groups_by_name[g_name] = grp

    # Transactions
    tx_specs = [
        ('SEED-ABC-1200', 'ABC Grocery', '1200.00', '2026-12-15T11:30:00+05:30', 'Grocery', 'UPI', 'posted', 'waiting', 'sms_detection', 'Weekly fruits, milk, bread, and household staples', None),
        ('SEED-SWIGGY-840', 'Swiggy', '840.00', '2026-12-15T09:15:00+05:30', 'Food', 'UPI', 'posted', 'waiting', 'upi_notification', 'Breakfast bowls & filter coffee', None),
        ('SEED-BT-690', 'Blue Tokai Coffee', '690.00', '2026-12-14T16:40:00+05:30', 'Food', 'Credit Card', 'posted', 'waiting', 'sms_detection', 'Team coffee catch-up', None),
        ('SEED-BMS-1280', 'BookMyShow', '1280.00', '2026-12-14T19:20:00+05:30', 'Entertainment', 'Credit Card', 'posted', 'waiting', 'bank_sync', '4 IMAX movie tickets', ('Weekend Outings', 'equal', ['Aarav Sharma', 'Priya Nair', 'Meera Krishnan'], None)),
        ('SEED-ZOMATO-1650', 'Zomato', '1650.00', '2026-12-13T21:05:00+05:30', 'Food', 'UPI', 'posted', 'waiting', 'upi_notification', 'Saturday dinner from Meghana Foods', ('Flat 402 Crew', 'equal', ['Aarav Sharma', 'Priya Nair'], None)),
        ('SEED-UBER-460', 'Uber India', '460.00', '2026-12-12T18:45:00+05:30', 'Travel', 'UPI', 'pending', 'waiting', 'upi_notification', 'Cab from Indiranagar to MG Road', None),
        ('SEED-BESCOM-2100', 'BESCOM Electricity', '2100.00', '2026-12-11T10:15:00+05:30', 'Utilities', 'NetBanking', 'posted', 'waiting', 'bank_sync', 'December flat electricity bill', ('Flat 402 Crew', 'equal', ['Aarav Sharma', 'Kabir Verma'], None)),
        ('SEED-ZARA-3499', 'Zara India', '3499.00', '2026-12-10T17:30:00+05:30', 'Shopping', 'Credit Card', 'posted', 'personal', 'sms_detection', 'Winter jacket', None),
        ('SEED-AIRTEL-1199', 'Airtel Fiber', '1199.00', '2026-12-09T08:00:00+05:30', 'Utilities', 'UPI', 'posted', 'waiting', 'bank_sync', 'Broadband monthly plan', ('Flat 402 Crew', 'custom', ['Ananya Iyer'], [('self', Decimal('599.00')), ('Ananya Iyer', Decimal('600.00'))])),
        ('SEED-RENT-18000', 'Prestige Flat Rent', '18000.00', '2026-12-05T09:00:00+05:30', 'Rent', 'NetBanking', 'posted', 'personal', 'bank_sync', 'Own share of December apartment rent', None),
        ('SEED-BB-2340', 'BigBasket', '2340.00', '2026-12-03T18:10:00+05:30', 'Grocery', 'Debit Card', 'posted', 'waiting', 'sms_detection', 'Monthly pantry & cleaning supplies', ('Flat 402 Crew', 'equal', ['Aarav Sharma', 'Priya Nair'], None)),
        ('SEED-APOLLO-580', 'Apollo Pharmacy', '580.00', '2026-12-02T14:20:00+05:30', 'Others', 'Cash', 'posted', 'personal', 'manual', 'Vitamins and first-aid', None),
        ('SEED-NOV-RENT', 'Prestige Flat Rent', '18000.00', '2026-11-05T09:00:00+05:30', 'Rent', 'NetBanking', 'posted', 'personal', 'bank_sync', '', None),
        ('SEED-NOV-ABC', 'ABC Grocery', '3450.00', '2026-11-18T19:00:00+05:30', 'Grocery', 'UPI', 'posted', 'waiting', 'upi_notification', 'November household grocery run', ('Flat 402 Crew', 'equal', ['Aarav Sharma', 'Priya Nair'], None)),
        ('SEED-NOV-UBER', 'Uber India', '4200.00', '2026-11-22T15:10:00+05:30', 'Travel', 'Credit Card', 'posted', 'personal', 'sms_detection', '', None),
        ('SEED-OCT-RENT', 'Prestige Flat Rent', '18000.00', '2026-10-05T09:00:00+05:30', 'Rent', 'NetBanking', 'posted', 'personal', 'bank_sync', '', None),
        ('SEED-OCT-ZARA', 'Zara India', '5800.00', '2026-10-19T16:40:00+05:30', 'Shopping', 'Credit Card', 'posted', 'personal', 'sms_detection', '', None),
        ('SEED-SEP-RENT', 'Prestige Flat Rent', '18000.00', '2026-09-05T09:00:00+05:30', 'Rent', 'NetBanking', 'posted', 'personal', 'bank_sync', '', None),
        ('SEED-SEP-SWIGGY', 'Swiggy', '4600.00', '2026-09-14T20:00:00+05:30', 'Food', 'UPI', 'posted', 'personal', 'upi_notification', '', None),
        ('SEED-AUG-RENT', 'Prestige Flat Rent', '18000.00', '2026-08-05T09:00:00+05:30', 'Rent', 'NetBanking', 'posted', 'personal', 'bank_sync', '', None),
        ('SEED-JUL-RENT', 'Prestige Flat Rent', '18000.00', '2026-07-05T09:00:00+05:30', 'Rent', 'NetBanking', 'posted', 'personal', 'bank_sync', '', None),
    ]

    created_count = 0
    for (
        ext_ref,
        m_name,
        amt_str,
        dt_str,
        cat,
        pm,
        tx_status,
        split_status,
        source,
        notes,
        split_spec,
    ) in tx_specs:
        merchant, _ = resolve_or_create_merchant(m_name, default_category=cat)
        occurred_at = _ist(dt_str)
        amt = Decimal(amt_str)
        dedup_hash = compute_transaction_dedup_hash(
            user_id=user.id,
            merchant_name=merchant.name,
            amount=amt,
            occurred_at=occurred_at,
            payment_method=pm,
            external_reference=ext_ref,
        )
        tx, created = Transaction.objects.get_or_create(
            user=user,
            dedup_hash=dedup_hash,
            defaults={
                'merchant': merchant,
                'merchant_name': merchant.name,
                'raw_merchant_descriptor': m_name,
                'amount': amt,
                'currency': 'INR',
                'occurred_at': occurred_at,
                'payment_method': pm,
                'category': cat,
                'detection_source': source,
                'status': tx_status,
                'split_status': split_status,
                'notes': notes,
                'external_reference': ext_ref,
            },
        )
        if created:
            created_count += 1
            if split_spec:
                grp_name, mode, friend_names, custom_shares = split_spec
                if custom_shares:
                    participants_payload = []
                    for who, share in custom_shares:
                        if who == 'self':
                            participants_payload.append({'is_self': True, 'share_amount': share})
                        else:
                            participants_payload.append(
                                {
                                    'is_self': False,
                                    'friend_id': friends_by_name[who].id,
                                    'share_amount': share,
                                }
                            )
                else:
                    participants_payload = [{'is_self': True}] + [
                        {'is_self': False, 'friend_id': friends_by_name[fn].id}
                        for fn in friend_names
                    ]
                seed_local_demo_split(
                    user=user,
                    tx=tx,
                    group=groups_by_name.get(grp_name),
                    split_mode=mode,
                    include_self=True,
                    participants_payload=participants_payload,
                    note=notes,
                )

    return {'created_transactions': created_count, 'profile': profile.full_name}
