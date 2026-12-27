from django.db import transaction as db_transaction
from django.utils import timezone
from merchants.models import Merchant, MerchantAlias, normalize_merchant_text
from splitwise.models import Friend, SplitwiseGroup
from .models import (
    MerchantFriendCombination,
    MerchantFriendHistory,
    MerchantFriendStat,
    build_friend_signature,
)


def compute_frequency_recency_score(
    selection_count: int,
    last_selected_at,
    reference_dt=None,
) -> float:
    """
    Deterministic rule-based ranking score combining selection frequency and recency.
    - Frequency weight: 10 points per confirmed split
    - Recency weight: up to 15 points with 7-day half-life decay
    """
    ref = reference_dt or timezone.now()
    days_ago = max(0.0, (ref - last_selected_at).total_seconds() / 86400.0)
    frequency_score = float(selection_count) * 10.0
    recency_score = 15.0 / (1.0 + (days_ago / 7.0))
    return round(frequency_score + recency_score, 2)


def resolve_merchant_for_suggestion(
    *,
    merchant: Merchant | None = None,
    merchant_name: str = '',
) -> Merchant | None:
    if merchant is not None:
        return merchant
    norm = normalize_merchant_text(merchant_name)
    if not norm:
        return None

    alias = (
        MerchantAlias.objects.select_related('merchant')
        .filter(normalized_alias=norm)
        .first()
    )
    if alias:
        return alias.merchant

    exact = Merchant.objects.filter(normalized_name=norm).first()
    if exact:
        return exact

    for item in sorted(
        MerchantAlias.objects.select_related('merchant').all(),
        key=lambda a: len(a.normalized_alias),
        reverse=True,
    ):
        if item.normalized_alias and item.normalized_alias in norm:
            return item.merchant

    for known in Merchant.objects.all():
        if known.normalized_name and known.normalized_name in norm:
            return known

    return None


@db_transaction.atomic
def record_merchant_split_selection(
    *,
    user,
    merchant: Merchant,
    selected_friends: list[Friend],
    group: SplitwiseGroup | None,
    split_mode: str,
    selected_at=None,
) -> MerchantFriendHistory:
    """
    Record merchant-friend selection history, individual frequency/recency stats,
    and distinct (group, friend combination) presets after a confirmed split.
    """
    now = selected_at or timezone.now()

    history, created = MerchantFriendHistory.objects.get_or_create(
        user=user,
        merchant=merchant,
        defaults={
            'last_group': group,
            'last_split_mode': split_mode,
            'split_count': 1,
            'last_split_at': now,
        },
    )
    if not created:
        history.last_group = group
        history.last_split_mode = split_mode
        history.split_count += 1
        if now >= history.last_split_at:
            history.last_split_at = now
        history.save()

    for friend in selected_friends:
        stat, stat_created = MerchantFriendStat.objects.get_or_create(
            user=user,
            merchant=merchant,
            friend=friend,
            defaults={
                'selection_count': 1,
                'last_selected_at': now,
            },
        )
        if not stat_created:
            stat.selection_count += 1
            if now >= stat.last_selected_at:
                stat.last_selected_at = now
            stat.save(update_fields=['selection_count', 'last_selected_at'])

    if selected_friends:
        signature = build_friend_signature([f.id for f in selected_friends])
        group_key = str(group.id) if group else 'none'
        combo, combo_created = MerchantFriendCombination.objects.get_or_create(
            user=user,
            merchant=merchant,
            group_key=group_key,
            friend_signature=signature,
            defaults={
                'group': group,
                'split_mode': split_mode,
                'selection_count': 1,
                'last_selected_at': now,
            },
        )
        if combo_created:
            combo.friends.set(selected_friends)
        else:
            combo.group = group
            combo.split_mode = split_mode
            combo.selection_count += 1
            if now >= combo.last_selected_at:
                combo.last_selected_at = now
            combo.save(update_fields=['group', 'split_mode', 'selection_count', 'last_selected_at'])

    # Keep history.friends synced to the top-ranked combination's friends for quick lookup
    ranked = get_ranked_suggestions_for_merchant(user=user, merchant=merchant, reference_dt=now)
    top_ids = ranked['preselected_friend_ids']
    if top_ids:
        history.friends.set(Friend.objects.filter(user=user, id__in=top_ids))
    else:
        history.friends.set(selected_friends)

    return history


def _serialize_friend_brief(friend: Friend, *, selection_count: int = 0, last_selected_at=None, score: float = 0.0, is_preselected: bool = False) -> dict:
    return {
        'id': str(friend.id),
        'name': friend.name,
        'email': friend.email,
        'phone': friend.phone,
        'avatar_color': friend.avatar_color,
        'splitwise_friend_id': friend.splitwise_friend_id,
        'splitwise_status': friend.splitwise_status,
        'net_balance': float(friend.net_balance),
        'selection_count': selection_count,
        'last_selected_at': last_selected_at.isoformat() if last_selected_at else None,
        'score': score,
        'is_preselected': is_preselected,
    }


def get_ranked_suggestions_for_merchant(
    *,
    user,
    merchant: Merchant | None = None,
    merchant_name: str = '',
    reference_dt=None,
) -> dict:
    ref = reference_dt or timezone.now()
    resolved_merchant = resolve_merchant_for_suggestion(
        merchant=merchant,
        merchant_name=merchant_name,
    )
    if not resolved_merchant:
        return {
            'merchant_id': None,
            'merchant_name': merchant_name,
            'has_history': False,
            'preselected_friend_ids': [],
            'suggested_group_id': None,
            'suggested_group_name': None,
            'suggested_split_mode': None,
            'suggested_friends': [],
            'suggested_combinations': [],
        }

    combos = list(
        MerchantFriendCombination.objects.filter(user=user, merchant=resolved_merchant)
        .select_related('group')
        .prefetch_related('friends')
    )
    stats = list(
        MerchantFriendStat.objects.filter(user=user, merchant=resolved_merchant)
        .select_related('friend')
    )
    history = (
        MerchantFriendHistory.objects.filter(user=user, merchant=resolved_merchant)
        .select_related('last_group')
        .prefetch_related('friends')
        .first()
    )

    ranked_combos = []
    for combo in combos:
        combo_friends = list(combo.friends.all())
        if not combo_friends:
            continue
        score = compute_frequency_recency_score(
            combo.selection_count, combo.last_selected_at, reference_dt=ref
        )
        ranked_combos.append(
            {
                'id': str(combo.id),
                'group_id': str(combo.group_id) if combo.group_id else None,
                'group_name': combo.group.name if combo.group else None,
                'split_mode': combo.split_mode,
                'selection_count': combo.selection_count,
                'last_selected_at': combo.last_selected_at,
                'score': score,
                'friend_ids': [str(f.id) for f in combo_friends],
                'friends': [
                    {
                        'id': str(f.id),
                        'name': f.name,
                        'avatar_color': f.avatar_color,
                    }
                    for f in combo_friends
                ],
            }
        )

    ranked_combos.sort(
        key=lambda c: (c['score'], c['selection_count'], c['last_selected_at']),
        reverse=True,
    )

    # Fallback if legacy history exists without combo rows
    if not ranked_combos and history and history.friends.exists():
        legacy_friends = list(history.friends.all())
        legacy_score = compute_frequency_recency_score(
            history.split_count, history.last_split_at, reference_dt=ref
        )
        ranked_combos.append(
            {
                'id': str(history.id),
                'group_id': str(history.last_group_id) if history.last_group_id else None,
                'group_name': history.last_group.name if history.last_group else None,
                'split_mode': history.last_split_mode,
                'selection_count': history.split_count,
                'last_selected_at': history.last_split_at,
                'score': legacy_score,
                'friend_ids': [str(f.id) for f in legacy_friends],
                'friends': [
                    {
                        'id': str(f.id),
                        'name': f.name,
                        'avatar_color': f.avatar_color,
                    }
                    for f in legacy_friends
                ],
            }
        )

    top_combo = ranked_combos[0] if ranked_combos else None
    preselected_ids = top_combo['friend_ids'] if top_combo else []
    preselected_set = set(preselected_ids)

    ranked_friends = []
    seen_friend_ids = set()
    for stat in stats:
        score = compute_frequency_recency_score(
            stat.selection_count, stat.last_selected_at, reference_dt=ref
        )
        fid = str(stat.friend_id)
        seen_friend_ids.add(fid)
        ranked_friends.append(
            {
                '_sort': (score, stat.selection_count, stat.last_selected_at),
                'data': _serialize_friend_brief(
                    stat.friend,
                    selection_count=stat.selection_count,
                    last_selected_at=stat.last_selected_at,
                    score=score,
                    is_preselected=fid in preselected_set,
                ),
            }
        )

    # Include any friends from legacy history if stats haven't been backfilled
    if history:
        for f in history.friends.all():
            fid = str(f.id)
            if fid not in seen_friend_ids:
                score = compute_frequency_recency_score(
                    history.split_count, history.last_split_at, reference_dt=ref
                )
                ranked_friends.append(
                    {
                        '_sort': (score, history.split_count, history.last_split_at),
                        'data': _serialize_friend_brief(
                            f,
                            selection_count=history.split_count,
                            last_selected_at=history.last_split_at,
                            score=score,
                            is_preselected=fid in preselected_set,
                        ),
                    }
                )

    ranked_friends.sort(key=lambda item: item['_sort'], reverse=True)

    formatted_combos = [
        {
            **c,
            'last_selected_at': c['last_selected_at'].isoformat(),
        }
        for c in ranked_combos
    ]

    return {
        'merchant_id': str(resolved_merchant.id),
        'merchant_name': resolved_merchant.name,
        'has_history': bool(ranked_combos or ranked_friends or history),
        'preselected_friend_ids': preselected_ids,
        'suggested_group_id': top_combo['group_id'] if top_combo else None,
        'suggested_group_name': top_combo['group_name'] if top_combo else None,
        'suggested_split_mode': top_combo['split_mode'] if top_combo else None,
        'suggested_friends': [item['data'] for item in ranked_friends],
        'suggested_combinations': formatted_combos,
    }
