import re
import uuid
from django.db import models


class CategoryChoices(models.TextChoices):
    FOOD = 'Food', 'Food'
    GROCERY = 'Grocery', 'Grocery'
    TRAVEL = 'Travel', 'Travel'
    SHOPPING = 'Shopping', 'Shopping'
    ENTERTAINMENT = 'Entertainment', 'Entertainment'
    RENT = 'Rent', 'Rent'
    UTILITIES = 'Utilities', 'Utilities'
    OTHERS = 'Others', 'Others'


PAYMENT_PREFIX_RE = re.compile(
    r'^(?:upi|pos|imps|neft|rtgs|pay|ach|bil|onl)[\s\-\*\/:]+',
    re.IGNORECASE,
)


def normalize_merchant_text(raw_text: str) -> str:
    text = (raw_text or '').strip().lower()
    while True:
        updated = PAYMENT_PREFIX_RE.sub('', text).strip()
        if updated == text:
            break
        text = updated
    cleaned = re.sub(r'[^a-zA-Z0-9\s]', ' ', text)
    return re.sub(r'\s+', ' ', cleaned).strip()


class Merchant(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    name = models.CharField(max_length=150, unique=True)
    normalized_name = models.CharField(max_length=150, db_index=True)
    default_category = models.CharField(
        max_length=32,
        choices=CategoryChoices.choices,
        default=CategoryChoices.OTHERS,
    )
    location = models.CharField(max_length=150, blank=True, default='')
    is_verified = models.BooleanField(default=False)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['name']

    def save(self, *args, **kwargs):
        self.normalized_name = normalize_merchant_text(self.name)
        super().save(*args, **kwargs)

    def __str__(self):
        return self.name


class MerchantAlias(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    merchant = models.ForeignKey(Merchant, on_delete=models.CASCADE, related_name='aliases')
    alias_text = models.CharField(max_length=200, unique=True)
    normalized_alias = models.CharField(max_length=200, db_index=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        verbose_name_plural = 'Merchant aliases'
        ordering = ['alias_text']

    def save(self, *args, **kwargs):
        self.normalized_alias = normalize_merchant_text(self.alias_text)
        super().save(*args, **kwargs)

    def __str__(self):
        return f'{self.alias_text} -> {self.merchant.name}'
