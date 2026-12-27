from .models import CategoryChoices, Merchant, MerchantAlias, normalize_merchant_text


def resolve_or_create_merchant(
    raw_name: str,
    default_category: str = CategoryChoices.OTHERS,
    location: str = '',
) -> tuple[Merchant, bool]:
    """Resolve raw merchant text via aliases/canonical names, or create a new Merchant."""
    cleaned_display = (raw_name or '').strip() or 'Unknown Merchant'
    norm = normalize_merchant_text(cleaned_display)

    # 1. Exact normalized alias match
    alias = MerchantAlias.objects.select_related('merchant').filter(normalized_alias=norm).first()
    if alias:
        return alias.merchant, False

    # 2. Exact normalized merchant name match
    merchant = Merchant.objects.filter(normalized_name=norm).first()
    if merchant:
        return merchant, False

    # 3. Substring match against known aliases or merchant names (longest match first)
    candidates = list(MerchantAlias.objects.select_related('merchant').all())
    candidates.sort(key=lambda a: len(a.normalized_alias), reverse=True)
    for item in candidates:
        if item.normalized_alias and item.normalized_alias in norm:
            return item.merchant, False

    for known in Merchant.objects.all():
        if known.normalized_name and known.normalized_name in norm:
            MerchantAlias.objects.get_or_create(
                alias_text=cleaned_display,
                defaults={'merchant': known},
            )
            return known, False

    # 4. Create canonical merchant
    valid_category = (
        default_category
        if default_category in CategoryChoices.values
        else CategoryChoices.OTHERS
    )
    merchant = Merchant.objects.create(
        name=cleaned_display,
        default_category=valid_category,
        location=location,
    )
    return merchant, True
