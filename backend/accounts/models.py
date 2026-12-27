import uuid
from django.contrib.auth.models import AbstractUser, BaseUserManager
from django.db import models


class UserManager(BaseUserManager):
    use_in_migrations = True

    def _create_user(self, email, password, **extra_fields):
        if not email:
            raise ValueError('Email address is required.')
        email = self.normalize_email(email)
        username = extra_fields.pop('username', None) or email.split('@')[0]
        user = self.model(email=email, username=username, **extra_fields)
        user.set_password(password)
        user.save(using=self._db)
        return user

    def create_user(self, email, password=None, **extra_fields):
        extra_fields.setdefault('is_staff', False)
        extra_fields.setdefault('is_superuser', False)
        return self._create_user(email, password, **extra_fields)

    def create_superuser(self, email, password=None, **extra_fields):
        extra_fields.setdefault('is_staff', True)
        extra_fields.setdefault('is_superuser', True)
        if extra_fields.get('is_staff') is not True:
            raise ValueError('Superuser must have is_staff=True.')
        if extra_fields.get('is_superuser') is not True:
            raise ValueError('Superuser must have is_superuser=True.')
        return self._create_user(email, password, **extra_fields)


class User(AbstractUser):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    email = models.EmailField(unique=True, db_index=True)
    username = models.CharField(max_length=150)

    USERNAME_FIELD = 'email'
    REQUIRED_FIELDS = []

    objects = UserManager()

    def __str__(self):
        return self.email


class CurrencyChoices(models.TextChoices):
    INR = 'INR', 'Indian Rupee (₹)'
    USD = 'USD', 'US Dollar ($)'
    EUR = 'EUR', 'Euro (€)'
    GBP = 'GBP', 'British Pound (£)'


class ThemeChoices(models.TextChoices):
    LIGHT = 'light', 'Light'
    DARK = 'dark', 'Dark'
    SYSTEM = 'system', 'System'


class PaymentMethodChoices(models.TextChoices):
    UPI = 'UPI', 'UPI'
    CREDIT_CARD = 'Credit Card', 'Credit Card'
    DEBIT_CARD = 'Debit Card', 'Debit Card'
    CASH = 'Cash', 'Cash'
    NET_BANKING = 'NetBanking', 'NetBanking'


class SplitModeChoices(models.TextChoices):
    EQUAL = 'equal', 'Equal'
    CUSTOM = 'custom', 'Custom'


class UserProfile(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    user = models.OneToOneField(User, on_delete=models.CASCADE, related_name='profile')
    full_name = models.CharField(max_length=150)
    phone = models.CharField(max_length=32, blank=True, default='')
    upi_id = models.CharField(max_length=100, blank=True, default='')
    avatar_color = models.CharField(max_length=16, default='#0F766E')
    country = models.CharField(max_length=80, default='India')
    default_currency = models.CharField(
        max_length=3,
        choices=CurrencyChoices.choices,
        default=CurrencyChoices.INR,
    )
    theme_preference = models.CharField(
        max_length=10,
        choices=ThemeChoices.choices,
        default=ThemeChoices.SYSTEM,
    )
    notify_split_reminders = models.BooleanField(default=True)
    notify_expense_alerts = models.BooleanField(default=True)
    notify_weekly_digest = models.BooleanField(default=False)
    default_payment_method = models.CharField(
        max_length=20,
        choices=PaymentMethodChoices.choices,
        default=PaymentMethodChoices.UPI,
    )
    auto_suggest_friends = models.BooleanField(default=True)
    default_split_mode = models.CharField(
        max_length=10,
        choices=SplitModeChoices.choices,
        default=SplitModeChoices.EQUAL,
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    def __str__(self):
        return f'{self.full_name} ({self.user.email})'
