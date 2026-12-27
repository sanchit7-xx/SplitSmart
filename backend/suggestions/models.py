import uuid
from django.conf import settings
from django.db import models
from django.utils import timezone
from accounts.models import SplitModeChoices
from merchants.models import Merchant
from splitwise.models import Friend, SplitwiseGroup


def build_friend_signature(friend_ids: list) -> str:
    return '|'.join(sorted(str(fid) for fid in friend_ids))


class MerchantFriendHistory(models.Model):
    """Aggregate merchant memory summary per user and canonical merchant."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name='merchant_friend_histories',
    )
    merchant = models.ForeignKey(
        Merchant,
        on_delete=models.CASCADE,
        related_name='friend_histories',
    )
    friends = models.ManyToManyField(
        Friend,
        related_name='merchant_histories',
        blank=True,
    )
    last_group = models.ForeignKey(
        SplitwiseGroup,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='merchant_histories',
    )
    last_split_mode = models.CharField(
        max_length=10,
        choices=SplitModeChoices.choices,
        default=SplitModeChoices.EQUAL,
    )
    split_count = models.PositiveIntegerField(default=1)
    last_split_at = models.DateTimeField(default=timezone.now)

    class Meta:
        verbose_name_plural = 'Merchant friend histories'
        ordering = ['-last_split_at']
        constraints = [
            models.UniqueConstraint(
                fields=['user', 'merchant'],
                name='unique_user_merchant_friend_history',
            ),
        ]

    def __str__(self):
        return f'{self.user.email} @ {self.merchant.name} ({self.split_count} splits)'


class MerchantFriendStat(models.Model):
    """Tracks per-friend selection frequency and recency at a merchant."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name='merchant_friend_stats',
    )
    merchant = models.ForeignKey(
        Merchant,
        on_delete=models.CASCADE,
        related_name='friend_stats',
    )
    friend = models.ForeignKey(
        Friend,
        on_delete=models.CASCADE,
        related_name='merchant_stats',
    )
    selection_count = models.PositiveIntegerField(default=1)
    last_selected_at = models.DateTimeField(default=timezone.now)

    class Meta:
        ordering = ['-selection_count', '-last_selected_at']
        constraints = [
            models.UniqueConstraint(
                fields=['user', 'merchant', 'friend'],
                name='unique_user_merchant_friend_stat',
            ),
        ]

    def __str__(self):
        return f'{self.friend.name} @ {self.merchant.name} ({self.selection_count}x)'


class MerchantFriendCombination(models.Model):
    """Tracks distinct (group, friend combination) presets used at a merchant."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name='merchant_friend_combinations',
    )
    merchant = models.ForeignKey(
        Merchant,
        on_delete=models.CASCADE,
        related_name='friend_combinations',
    )
    group = models.ForeignKey(
        SplitwiseGroup,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='merchant_combinations',
    )
    group_key = models.CharField(max_length=64, default='none')
    friend_signature = models.CharField(max_length=600)
    friends = models.ManyToManyField(
        Friend,
        related_name='merchant_combinations',
        blank=True,
    )
    split_mode = models.CharField(
        max_length=10,
        choices=SplitModeChoices.choices,
        default=SplitModeChoices.EQUAL,
    )
    selection_count = models.PositiveIntegerField(default=1)
    last_selected_at = models.DateTimeField(default=timezone.now)

    class Meta:
        ordering = ['-selection_count', '-last_selected_at']
        constraints = [
            models.UniqueConstraint(
                fields=['user', 'merchant', 'group_key', 'friend_signature'],
                name='unique_user_merchant_group_combo',
            ),
        ]

    def __str__(self):
        grp = self.group.name if self.group else 'No Group'
        return f'{self.merchant.name} [{grp}] ({self.selection_count}x)'
