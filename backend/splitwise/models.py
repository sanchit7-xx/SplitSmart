import uuid
from decimal import Decimal
from django.conf import settings
from django.core.validators import MinValueValidator
from django.db import models
from django.db.models import Q
from django.utils import timezone
from accounts.models import SplitModeChoices
from transactions.models import Transaction
from .token_crypto import decrypt_token, encrypt_token


class SplitwiseFriendStatusChoices(models.TextChoices):
    CONNECTED = 'connected', 'Connected'
    PENDING = 'pending', 'Invite Pending'
    NOT_LINKED = 'not_linked', 'Not Linked'


class GroupTypeChoices(models.TextChoices):
    HOME = 'home', 'Home'
    TRIP = 'trip', 'Trip'
    OFFICE = 'office', 'Office'
    FRIENDS = 'friends', 'Friends'


class ExpenseStatusChoices(models.TextChoices):
    DRAFT = 'draft', 'Draft'
    PENDING_CONFIRMATION = 'pending_confirmation', 'Pending Confirmation'
    CONFIRMED = 'confirmed', 'Confirmed'
    SYNCED = 'synced', 'Synced to Splitwise'
    SIMULATED_SYNCED = 'simulated_synced', 'Simulated Synced'
    FAILED = 'failed', 'Failed'
    CANCELLED = 'cancelled', 'Cancelled'


class SplitwiseConnection(models.Model):
    """Stores encrypted Splitwise OAuth2 credentials and connection status per user."""

    STATUS_CHOICES = (
        ('not_connected', 'Not Connected'),
        ('connected', 'Connected'),
        ('expired', 'Token Expired'),
        ('error', 'Connection Error'),
    )

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    user = models.OneToOneField(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name='splitwise_connection',
    )
    status = models.CharField(max_length=24, choices=STATUS_CHOICES, default='not_connected')
    splitwise_user_id = models.CharField(max_length=100, blank=True, default='')
    splitwise_email = models.EmailField(blank=True, default='')
    display_label = models.CharField(max_length=150, default='Splitwise Account')
    encrypted_access_token = models.TextField(blank=True, default='')
    encrypted_refresh_token = models.TextField(blank=True, default='')
    token_type = models.CharField(max_length=32, blank=True, default='Bearer')
    token_expires_at = models.DateTimeField(null=True, blank=True)
    last_synced_at = models.DateTimeField(null=True, blank=True)
    last_error = models.TextField(blank=True, default='')
    is_simulated = models.BooleanField(default=False)
    updated_at = models.DateTimeField(auto_now=True)

    def set_tokens(self, access_token: str, refresh_token: str = ''):
        self.encrypted_access_token = encrypt_token(access_token)
        self.encrypted_refresh_token = encrypt_token(refresh_token) if refresh_token else ''

    def get_access_token(self) -> str:
        return decrypt_token(self.encrypted_access_token)

    def clear_tokens(self):
        self.encrypted_access_token = ''
        self.encrypted_refresh_token = ''
        self.token_expires_at = None

    @property
    def has_valid_token(self) -> bool:
        if self.status != 'connected' or not self.encrypted_access_token:
            return False
        if self.token_expires_at and timezone.now() >= self.token_expires_at:
            return False
        return True

    def __str__(self):
        return f'{self.user.email} - {self.status}'


class SplitwiseOAuthState(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name='splitwise_oauth_states',
    )
    state = models.CharField(max_length=128, unique=True, db_index=True)
    redirect_uri = models.CharField(max_length=500)
    expires_at = models.DateTimeField()
    consumed_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)


class Friend(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name='friends',
    )
    name = models.CharField(max_length=150)
    email = models.EmailField(blank=True, default='')
    phone = models.CharField(max_length=32, blank=True, default='')
    avatar_color = models.CharField(max_length=16, default='#0EA5E9')
    splitwise_friend_id = models.CharField(max_length=100, blank=True, default='', db_index=True)
    splitwise_status = models.CharField(
        max_length=20,
        choices=SplitwiseFriendStatusChoices.choices,
        default=SplitwiseFriendStatusChoices.NOT_LINKED,
    )
    net_balance = models.DecimalField(max_digits=12, decimal_places=2, default=Decimal('0.00'))
    last_activity_at = models.DateTimeField(default=timezone.now)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['name']

    def __str__(self):
        return f'{self.name} ({self.user.email})'


class SplitwiseGroup(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name='splitwise_groups',
    )
    name = models.CharField(max_length=150)
    group_type = models.CharField(
        max_length=20,
        choices=GroupTypeChoices.choices,
        default=GroupTypeChoices.FRIENDS,
    )
    splitwise_group_id = models.CharField(max_length=100, blank=True, default='', db_index=True)
    members = models.ManyToManyField(
        Friend,
        through='FriendGroupMapping',
        related_name='groups',
    )
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['name']

    def __str__(self):
        return self.name


class FriendGroupMapping(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    group = models.ForeignKey(
        SplitwiseGroup,
        on_delete=models.CASCADE,
        related_name='friend_mappings',
    )
    friend = models.ForeignKey(
        Friend,
        on_delete=models.CASCADE,
        related_name='group_mappings',
    )
    external_member_id = models.CharField(max_length=100, blank=True, default='')
    joined_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(
                fields=['group', 'friend'],
                name='unique_friend_in_group',
            ),
        ]


class ExpenseConfirmation(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name='expense_confirmations',
    )
    transaction = models.ForeignKey(
        Transaction,
        on_delete=models.CASCADE,
        related_name='expense_confirmations',
    )
    group = models.ForeignKey(
        SplitwiseGroup,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='expense_confirmations',
    )
    split_mode = models.CharField(
        max_length=10,
        choices=SplitModeChoices.choices,
        default=SplitModeChoices.EQUAL,
    )
    include_self = models.BooleanField(default=True)
    total_amount = models.DecimalField(
        max_digits=12,
        decimal_places=2,
        validators=[MinValueValidator(Decimal('0.01'))],
    )
    expense_status = models.CharField(
        max_length=24,
        choices=ExpenseStatusChoices.choices,
        default=ExpenseStatusChoices.PENDING_CONFIRMATION,
    )
    explicit_confirmation = models.BooleanField(default=False)
    idempotency_key = models.CharField(max_length=128, null=True, blank=True, db_index=True)
    is_simulated = models.BooleanField(default=False)
    external_splitwise_expense_id = models.CharField(max_length=120, blank=True, default='')
    error_message = models.TextField(blank=True, default='')
    note = models.TextField(blank=True, default='')
    confirmed_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['-created_at']
        constraints = [
            models.UniqueConstraint(
                fields=['user', 'idempotency_key'],
                condition=Q(idempotency_key__isnull=False),
                name='unique_user_splitwise_idempotency',
            ),
        ]

    def __str__(self):
        return f'Split {self.transaction.merchant_name} ({self.total_amount}) - {self.expense_status}'


class ExpenseConfirmationParticipant(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    confirmation = models.ForeignKey(
        ExpenseConfirmation,
        on_delete=models.CASCADE,
        related_name='participants',
    )
    friend = models.ForeignKey(
        Friend,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='expense_shares',
    )
    is_self = models.BooleanField(default=False)
    participant_name = models.CharField(max_length=150)
    share_amount = models.DecimalField(
        max_digits=12,
        decimal_places=2,
        validators=[MinValueValidator(Decimal('0.00'))],
    )


class ExpenseStatusLog(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    confirmation = models.ForeignKey(
        ExpenseConfirmation,
        on_delete=models.CASCADE,
        related_name='status_logs',
    )
    from_status = models.CharField(
        max_length=24,
        choices=ExpenseStatusChoices.choices,
        blank=True,
        default='',
    )
    to_status = models.CharField(max_length=24, choices=ExpenseStatusChoices.choices)
    message = models.CharField(max_length=255, blank=True, default='')
    changed_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['-changed_at']
