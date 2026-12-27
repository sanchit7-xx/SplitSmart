import uuid
from django.conf import settings
from django.db import models
from splitwise.token_crypto import decrypt_token, encrypt_token
from transactions.models import Transaction


class BankProviderChoices(models.TextChoices):
    PLAID = 'plaid', 'Plaid'
    TRUELAYER = 'truelayer', 'TrueLayer'
    MANUAL = 'manual', 'Manual Entry'
    REGIONAL_FUTURE = 'regional_future', 'Regional Provider'


class BankConnection(models.Model):
    ACCOUNT_TYPES = (
        ('savings', 'Savings Account'),
        ('credit_card', 'Credit Card'),
        ('upi', 'UPI Handle'),
    )
    STATUS_CHOICES = (
        ('active', 'Active'),
        ('syncing', 'Syncing'),
        ('pending_reauth', 'Reconnection Required'),
        ('error', 'Sync Error'),
        ('disconnected', 'Disconnected'),
        ('placeholder_ready', 'Placeholder Ready'),
        ('mock_linked', 'Mock Linked'),
    )

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name='bank_connections',
    )
    provider = models.CharField(
        max_length=24,
        choices=BankProviderChoices.choices,
        default=BankProviderChoices.PLAID,
        db_index=True,
    )
    environment = models.CharField(max_length=24, default='sandbox')
    country_code = models.CharField(max_length=8, default='US')
    institution_id = models.CharField(max_length=120, blank=True, default='')
    bank_name = models.CharField(max_length=120)
    account_mask = models.CharField(max_length=20, default='0000')
    account_type = models.CharField(max_length=20, choices=ACCOUNT_TYPES, default='savings')
    external_item_id = models.CharField(max_length=150, blank=True, default='', db_index=True)
    external_account_id = models.CharField(max_length=150, blank=True, default='')
    encrypted_access_token = models.TextField(blank=True, default='')
    encrypted_refresh_token = models.TextField(blank=True, default='')
    token_expires_at = models.DateTimeField(null=True, blank=True)
    sync_cursor = models.TextField(blank=True, default='')
    status = models.CharField(max_length=24, choices=STATUS_CHOICES, default='active')
    last_error = models.TextField(blank=True, default='')
    is_simulated = models.BooleanField(default=False)
    last_synced_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['-created_at']

    def set_tokens(self, access_token: str, refresh_token: str = ''):
        self.encrypted_access_token = encrypt_token(access_token)
        self.encrypted_refresh_token = encrypt_token(refresh_token) if refresh_token else ''

    def get_access_token(self) -> str:
        return decrypt_token(self.encrypted_access_token)

    def get_refresh_token(self) -> str:
        return decrypt_token(self.encrypted_refresh_token)

    def clear_tokens(self):
        self.encrypted_access_token = ''
        self.encrypted_refresh_token = ''
        self.token_expires_at = None

    def __str__(self):
        return f'{self.bank_name} ({self.provider}:{self.account_mask}) - {self.status}'


class BankOAuthState(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name='bank_oauth_states',
    )
    provider = models.CharField(max_length=24, choices=BankProviderChoices.choices)
    country_code = models.CharField(max_length=8, default='GB')
    state = models.CharField(max_length=128, unique=True, db_index=True)
    redirect_uri = models.CharField(max_length=500, blank=True, default='')
    expires_at = models.DateTimeField()
    consumed_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)


class BankTransactionLink(models.Model):
    """
    Keeps provider-specific IDs and pending-to-posted linkage separate from the
    provider-independent transactions.Transaction model.
    """

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    connection = models.ForeignKey(
        BankConnection,
        on_delete=models.CASCADE,
        related_name='transaction_links',
    )
    transaction = models.OneToOneField(
        Transaction,
        on_delete=models.CASCADE,
        related_name='bank_link',
    )
    provider = models.CharField(max_length=24, choices=BankProviderChoices.choices)
    external_transaction_id = models.CharField(max_length=180, db_index=True)
    pending_external_id = models.CharField(max_length=180, blank=True, default='', db_index=True)
    last_provider_status = models.CharField(max_length=24, default='posted')
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(
                fields=['connection', 'external_transaction_id'],
                name='unique_bank_connection_external_tx',
            ),
        ]


class BankSyncLog(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    connection = models.ForeignKey(
        BankConnection,
        on_delete=models.CASCADE,
        related_name='sync_logs',
    )
    transactions_imported = models.PositiveIntegerField(default=0)
    transactions_updated = models.PositiveIntegerField(default=0)
    pending_reconciled = models.PositiveIntegerField(default=0)
    refunds_processed = models.PositiveIntegerField(default=0)
    duplicates_skipped = models.PositiveIntegerField(default=0)
    synced_at = models.DateTimeField(auto_now_add=True)
    note = models.CharField(max_length=255, blank=True, default='Bank sync')

    class Meta:
        ordering = ['-synced_at']


class BankWebhookEvent(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    provider = models.CharField(max_length=24, choices=BankProviderChoices.choices)
    connection = models.ForeignKey(
        BankConnection,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='webhook_events',
    )
    external_item_id = models.CharField(max_length=150, blank=True, default='', db_index=True)
    webhook_type = models.CharField(max_length=64, blank=True, default='')
    webhook_code = models.CharField(max_length=64, blank=True, default='')
    payload = models.JSONField(default=dict)
    processed = models.BooleanField(default=False)
    error_message = models.TextField(blank=True, default='')
    received_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['-received_at']
 