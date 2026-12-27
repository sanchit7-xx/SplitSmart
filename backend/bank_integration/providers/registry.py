from dataclasses import asdict
from .base import BankProviderError, BaseBankProvider
from .manual import ManualEntryProvider
from .plaid import PLAID_SUPPORTED_COUNTRIES, PlaidProvider
from .regional import FutureRegionalProvider
from .truelayer import TRUELAYER_SUPPORTED_COUNTRIES, TrueLayerProvider

COUNTRY_NAME_TO_ISO = {
    'india': 'IN',
    'in': 'IN',
    'united states': 'US',
    'usa': 'US',
    'us': 'US',
    'canada': 'CA',
    'ca': 'CA',
    'united kingdom': 'GB',
    'uk': 'GB',
    'gb': 'GB',
    'great britain': 'GB',
    'france': 'FR',
    'fr': 'FR',
    'germany': 'DE',
    'de': 'DE',
    'spain': 'ES',
    'es': 'ES',
    'netherlands': 'NL',
    'nl': 'NL',
    'ireland': 'IE',
    'ie': 'IE',
    'italy': 'IT',
    'it': 'IT',
    'portugal': 'PT',
    'pt': 'PT',
    'belgium': 'BE',
    'be': 'BE',
    'austria': 'AT',
    'at': 'AT',
    'finland': 'FI',
    'fi': 'FI',
    'sweden': 'SE',
    'se': 'SE',
    'denmark': 'DK',
    'dk': 'DK',
    'norway': 'NO',
    'no': 'NO',
    'poland': 'PL',
    'pl': 'PL',
    'lithuania': 'LT',
    'lt': 'LT',
    'latvia': 'LV',
    'lv': 'LV',
    'estonia': 'EE',
    'ee': 'EE',
    'singapore': 'SG',
    'sg': 'SG',
    'uae': 'AE',
    'united arab emirates': 'AE',
    'ae': 'AE',
}


def normalize_country_code(country_or_code: str | None) -> str:
    cleaned = (country_or_code or '').strip().lower()
    if cleaned in COUNTRY_NAME_TO_ISO:
        return COUNTRY_NAME_TO_ISO[cleaned]
    if len(cleaned) == 2 and cleaned.isalpha():
        return cleaned.upper()
    return 'IN'


def get_provider_instance(provider_code: str) -> BaseBankProvider:
    code = (provider_code or '').strip().lower()
    if code == 'plaid':
        return PlaidProvider()
    if code == 'truelayer':
        return TrueLayerProvider()
    if code == 'manual':
        return ManualEntryProvider()
    if code == 'regional_future':
        return FutureRegionalProvider()
    raise BankProviderError(f'Unsupported bank provider "{provider_code}".', status_code=400)


def get_providers_for_country(country_or_code: str) -> dict:
    """
    Returns ordered provider options and honest coverage status for a given country.
    Never claims Plaid or TrueLayer supports every country or every institution.
    """
    code = normalize_country_code(country_or_code)
    plaid = PlaidProvider()
    truelayer = TrueLayerProvider()
    manual = ManualEntryProvider()
    regional = FutureRegionalProvider()

    ordered: list[BaseBankProvider] = []
    if code in ('US', 'CA'):
        ordered = [plaid, manual]
    elif code == 'GB':
        ordered = [truelayer, plaid, manual]
    elif code in set(PLAID_SUPPORTED_COUNTRIES) | set(TRUELAYER_SUPPORTED_COUNTRIES):
        if code in TRUELAYER_SUPPORTED_COUNTRIES:
            ordered.append(truelayer)
        if code in PLAID_SUPPORTED_COUNTRIES:
            ordered.append(plaid)
        ordered.append(manual)
    else:
        ordered = [regional, manual]

    providers_payload = []
    for idx, provider in enumerate(ordered):
        caps = provider.get_capabilities()
        coverage = provider.check_coverage(code)
        providers_payload.append(
            {
                **asdict(caps),
                'priority': idx + 1,
                'supported_for_country': bool(coverage['supported']),
                'configured': provider.is_configured(),
                'recommended': bool(coverage['supported'] and idx == 0 and caps.provider_code != 'manual'),
                'coverage_reason': coverage['reason'],
            }
        )

    return {
        'country_code': code,
        'providers': providers_payload,
    }
