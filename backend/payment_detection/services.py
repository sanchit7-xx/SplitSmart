import hashlib
import re
from datetime import datetime
from decimal import Decimal, InvalidOperation
from django.utils import timezone

PARSER_VERSION = '1.0.0'

SUPPORTED_APP_PACKAGES = {
    'com.google.android.apps.nbu.paisa.user': 'gpay',
    'com.phonepe.app': 'phonepe',
    'net.one97.paytm': 'paytm',
}

AMOUNT_PATTERN = re.compile(
    r'(?:Rs\.?|INR|₹)\s*([0-9,]+(?:\.[0-9]{1,2})?)',
    re.IGNORECASE,
)
MERCHANT_PATTERN = re.compile(
    r'(?:at|to|towards)\s+([A-Za-z0-9\s\*\-\.&]+?)(?:\s+(?:on|via|Ref|UTR|dated|using|from|with|for)\b|[.,!]|$)',
    re.IGNORECASE,
)
REF_PATTERN = re.compile(
    r'(?:UPI\s*Ref(?:\s*No\.?)?|Ref(?:\s*No\.?|\s*ID)?|UTR|Txn(?:\s*ID)?|Order(?:\s*ID)?)[:\s#-]*([A-Za-z0-9\-]{5,})',
    re.IGNORECASE,
)

PROMO_KEYWORDS = (
    'cashback',
    'scratch card',
    'reward',
    'offer',
    'voucher',
    'win up to',
    'unlocked',
    'discount',
    'refer and earn',
    'reminder',
    'autopay reminder',
    'bill due',
)

FAILED_KEYWORDS = (
    'failed',
    'declined',
    'unsuccessful',
    'could not be completed',
    'cancelled',
    'reversed',
    'debited amount will be refunded',
)

PENDING_OR_AMBIGUOUS_KEYWORDS = (
    'pending',
    'processing',
    'awaiting',
    'in progress',
    'under review',
    'you received',
    'received from',
    'credited',
    'refund',
    'requested',
    'collect request',
    'requesting',
    'mandate',
)

DEBIT_KEYWORDS = (
    'paid',
    'sent',
    'debited',
    'payment successful',
    'payment of',
    'spent',
    'transferred',
)


def compute_notification_fingerprint(
    *,
    user_id,
    package_name: str,
    title: str,
    text: str,
    external_reference: str = '',
    posted_at: datetime | None = None,
) -> str:
    if external_reference and external_reference.strip():
        raw = f'{user_id}|{package_name}|ref|{external_reference.strip().lower()}'
    else:
        dt_bucket = (posted_at or timezone.now()).strftime('%Y-%m-%dT%H:%M')
        norm_title = re.sub(r'\s+', ' ', (title or '').strip().lower())
        norm_text = re.sub(r'\s+', ' ', (text or '').strip().lower())
        raw = f'{user_id}|{package_name}|{dt_bucket}|{norm_title}|{norm_text}'
    return hashlib.sha256(raw.encode('utf-8')).hexdigest()


def _extract_amount(text: str) -> Decimal | None:
    match = AMOUNT_PATTERN.search(text or '')
    if not match:
        return None
    raw_amt = match.group(1).replace(',', '')
    try:
        amt = Decimal(raw_amt).quantize(Decimal('0.01'))
    except InvalidOperation:
        return None
    return amt if amt > Decimal('0.00') else None


def _extract_reference(text: str) -> str:
    match = REF_PATTERN.search(text or '')
    return match.group(1).strip() if match else ''


def _extract_currency(text: str) -> str:
    lowered = (text or '').lower()
    if '₹' in lowered or 'rs' in lowered or 'inr' in lowered:
        return 'INR'
    if '$' in lowered or 'usd' in lowered:
        return 'USD'
    if '£' in lowered or 'gbp' in lowered:
        return 'GBP'
    if '€' in lowered or 'eur' in lowered:
        return 'EUR'
    return 'INR'


def _extract_payment_method(text: str, default: str = 'UPI') -> str:
    lowered = (text or '').lower()
    if 'credit card' in lowered or 'cc ' in lowered:
        return 'Credit Card'
    if 'debit card' in lowered or 'dc ' in lowered:
        return 'Debit Card'
    if 'netbanking' in lowered or 'neft' in lowered or 'imps' in lowered:
        return 'NetBanking'
    return default


def _base_notification_result(
    *,
    source_app: str,
    package_name: str,
    outcome: str,
    confidence: str = 'none',
    needs_attention: bool = False,
    amount: Decimal | None = None,
    currency: str = 'INR',
    merchant_text: str = '',
    external_reference: str = '',
    payment_method: str = 'UPI',
    tx_status: str = 'posted',
    error: str = '',
) -> dict:
    return {
        'ok': outcome == 'parsed',
        'outcome': outcome,
        'source_app': source_app,
        'source_package': package_name,
        'parser_version': PARSER_VERSION,
        'confidence': confidence,
        'needs_attention': needs_attention,
        'amount': amount,
        'currency': currency,
        'merchant_text': merchant_text,
        'external_reference': external_reference,
        'payment_method': payment_method,
        'tx_status': tx_status,
        'error': error,
    }


def _classify_and_parse(
    *,
    source_app: str,
    package_name: str,
    title: str,
    text: str,
    merchant_patterns: list[re.Pattern],
    default_payment_method: str = 'UPI',
) -> dict:
    combined = f'{(title or "").strip()} {(text or "").strip()}'.strip()
    lowered = combined.lower()

    if not combined:
        return _base_notification_result(
            source_app=source_app,
            package_name=package_name,
            outcome='incomplete',
            confidence='none',
            needs_attention=True,
            error='Notification content is empty or redacted by the OS.',
        )

    # 1. Promotional / non-payment notifications
    if any(k in lowered for k in PROMO_KEYWORDS) and not any(
        d in lowered for d in ('paid ', 'debited', 'payment successful')
    ):
        return _base_notification_result(
            source_app=source_app,
            package_name=package_name,
            outcome='ignored',
            confidence='none',
            needs_attention=False,
            error='Non-payment promotional or reminder notification ignored.',
        )

    amount = _extract_amount(combined)
    currency = _extract_currency(combined)
    ref = _extract_reference(combined)
    payment_method = _extract_payment_method(combined, default=default_payment_method)

    merchant_text = ''
    for pattern in merchant_patterns:
        m = pattern.search(combined)
        if m:
            candidate = m.group(1).strip(' .,-:')
            if candidate and candidate.lower() not in ('upi', 'bank', 'account', 'your'):
                merchant_text = candidate
                break

    # 2. Failed / declined / reversed payments — never treat as successful transactions
    if any(k in lowered for k in FAILED_KEYWORDS):
        return _base_notification_result(
            source_app=source_app,
            package_name=package_name,
            outcome='failed_payment',
            confidence='high' if amount else 'low',
            needs_attention=False,
            amount=amount,
            currency=currency,
            merchant_text=merchant_text,
            external_reference=ref,
            payment_method=payment_method,
            tx_status='failed',
            error='Payment failed, declined, or reversed. Not recorded as a successful expense.',
        )

    # 3. Pending / incoming / request / ambiguous notifications
    if any(k in lowered for k in PENDING_OR_AMBIGUOUS_KEYWORDS):
        return _base_notification_result(
            source_app=source_app,
            package_name=package_name,
            outcome='ambiguous',
            confidence='low',
            needs_attention=True,
            amount=amount,
            currency=currency,
            merchant_text=merchant_text,
            external_reference=ref,
            payment_method=payment_method,
            tx_status='pending',
            error='Payment is pending, incoming, or ambiguous. Review before recording.',
        )

    # 4. Require clear debit/paid signal
    has_debit_signal = any(k in lowered for k in DEBIT_KEYWORDS)
    if not has_debit_signal:
        return _base_notification_result(
            source_app=source_app,
            package_name=package_name,
            outcome='ambiguous',
            confidence='low',
            needs_attention=bool(amount),
            amount=amount,
            currency=currency,
            merchant_text=merchant_text,
            external_reference=ref,
            payment_method=payment_method,
            error='Could not confirm whether this notification is an outgoing payment.',
        )

    # 5. Incomplete if missing amount or merchant
    if amount is None:
        return _base_notification_result(
            source_app=source_app,
            package_name=package_name,
            outcome='incomplete',
            confidence='low',
            needs_attention=True,
            currency=currency,
            merchant_text=merchant_text,
            external_reference=ref,
            payment_method=payment_method,
            error='Amount missing from payment notification. Enter manually if needed.',
        )

    if not merchant_text:
        return _base_notification_result(
            source_app=source_app,
            package_name=package_name,
            outcome='incomplete',
            confidence='medium',
            needs_attention=True,
            amount=amount,
            currency=currency,
            external_reference=ref,
            payment_method=payment_method,
            error='Merchant name missing from payment notification. Review or enter manually.',
        )

    return _base_notification_result(
        source_app=source_app,
        package_name=package_name,
        outcome='parsed',
        confidence='high' if ref else 'medium',
        needs_attention=False,
        amount=amount,
        currency=currency,
        merchant_text=merchant_text,
        external_reference=ref,
        payment_method=payment_method,
        tx_status='posted',
    )


def parse_google_pay_notification(title: str, text: str) -> dict:
    patterns = [
        re.compile(
            r'paid\s+(?:₹|Rs\.?|INR)\s*[0-9,]+(?:\.[0-9]{1,2})?\s+to\s+([A-Za-z0-9\s\*\-\.&]+?)(?:\s+(?:using|via|on|UPI|Ref|UTR|from)\b|[.,!]|$)',
            re.IGNORECASE,
        ),
        re.compile(
            r'sent\s+(?:₹|Rs\.?|INR)\s*[0-9,]+(?:\.[0-9]{1,2})?\s+to\s+([A-Za-z0-9\s\*\-\.&]+?)(?:\s+(?:using|via|on|UPI|Ref|UTR|from)\b|[.,!]|$)',
            re.IGNORECASE,
        ),
        MERCHANT_PATTERN,
    ]
    return _classify_and_parse(
        source_app='gpay',
        package_name='com.google.android.apps.nbu.paisa.user',
        title=title,
        text=text,
        merchant_patterns=patterns,
    )


def parse_phonepe_notification(title: str, text: str) -> dict:
    patterns = [
        re.compile(
            r'(?:paid|sent)\s+(?:₹|Rs\.?|INR)\s*[0-9,]+(?:\.[0-9]{1,2})?\s+to\s+([A-Za-z0-9\s\*\-\.&]+?)(?:\s+(?:from|via|on|UPI|Ref|UTR|using)\b|[.,!]|$)',
            re.IGNORECASE,
        ),
        re.compile(
            r'payment\s+of\s+(?:₹|Rs\.?|INR)\s*[0-9,]+(?:\.[0-9]{1,2})?\s+to\s+([A-Za-z0-9\s\*\-\.&]+?)(?:\s+(?:is|was|successful|via|on|UPI|Ref|UTR)\b|[.,!]|$)',
            re.IGNORECASE,
        ),
        MERCHANT_PATTERN,
    ]
    return _classify_and_parse(
        source_app='phonepe',
        package_name='com.phonepe.app',
        title=title,
        text=text,
        merchant_patterns=patterns,
    )


def parse_paytm_notification(title: str, text: str) -> dict:
    patterns = [
        re.compile(
            r'(?:paid|sent)\s+(?:₹|Rs\.?|INR)\s*[0-9,]+(?:\.[0-9]{1,2})?\s+(?:to|at)\s+([A-Za-z0-9\s\*\-\.&]+?)(?:\s+(?:via|from|on|Order|Ref|UTR|using|at)\b|[.,!]|$)',
            re.IGNORECASE,
        ),
        re.compile(
            r'received\s+by\s+([A-Za-z0-9\s\*\-\.&]+?)(?:\s+(?:via|on|Order|Ref|UTR)\b|[.,!]|$)',
            re.IGNORECASE,
        ),
        MERCHANT_PATTERN,
    ]
    return _classify_and_parse(
        source_app='paytm',
        package_name='net.one97.paytm',
        title=title,
        text=text,
        merchant_patterns=patterns,
    )


APP_PARSERS = {
    'gpay': parse_google_pay_notification,
    'phonepe': parse_phonepe_notification,
    'paytm': parse_paytm_notification,
}


def parse_android_payment_notification(
    *,
    package_name: str,
    title: str,
    text: str,
) -> dict:
    """Route an Android payment notification to the dedicated app parser safely."""
    pkg = (package_name or '').strip()
    source_app = SUPPORTED_APP_PACKAGES.get(pkg)
    if not source_app:
        return _base_notification_result(
            source_app='unknown',
            package_name=pkg,
            outcome='unsupported',
            confidence='none',
            needs_attention=False,
            error=f'Package "{pkg}" is not a supported Indian payment app.',
        )

    parser = APP_PARSERS[source_app]
    try:
        return parser(title or '', text or '')
    except Exception as exc:
        return _base_notification_result(
            source_app=source_app,
            package_name=pkg,
            outcome='failed',
            confidence='none',
            needs_attention=True,
            error=f'Parser error ({PARSER_VERSION}): {exc}'[:255],
        )


def parse_payment_message(raw_text: str) -> dict:
    """Legacy generic parser for Indian bank SMS / UPI notification text."""
    text = (raw_text or '').strip()
    amount = _extract_amount(text)
    if amount is None:
        return {'ok': False, 'error': 'Could not extract payment amount from message.'}

    merchant_match = MERCHANT_PATTERN.search(text)
    merchant_text = (
        merchant_match.group(1).strip(' .,-') if merchant_match else 'Unknown Merchant'
    )
    external_reference = _extract_reference(text)
    lowered = text.lower()
    payment_method = _extract_payment_method(text, default='UPI')
    tx_status = 'pending' if 'pending' in lowered else 'failed' if 'failed' in lowered else 'posted'

    return {
        'ok': True,
        'amount': amount,
        'merchant_text': merchant_text,
        'payment_method': payment_method,
        'external_reference': external_reference,
        'tx_status': tx_status,
    }
