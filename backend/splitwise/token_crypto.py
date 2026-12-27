import base64
import hashlib
from cryptography.fernet import Fernet, InvalidToken
from django.conf import settings
from django.core.exceptions import ImproperlyConfigured


def _get_fernet() -> Fernet:
    configured = getattr(settings, 'SPLITWISE_TOKEN_ENCRYPTION_KEY', '') or ''
    if configured.strip():
        try:
            return Fernet(configured.strip().encode('utf-8'))
        except Exception as exc:
            raise ImproperlyConfigured(
                'SPLITWISE_TOKEN_ENCRYPTION_KEY must be a valid 32-byte url-safe base64 Fernet key.'
            ) from exc

    if not settings.DEBUG:
        raise ImproperlyConfigured(
            'SPLITWISE_TOKEN_ENCRYPTION_KEY must be set in production.'
        )

    derived = base64.urlsafe_b64encode(
        hashlib.sha256(settings.SECRET_KEY.encode('utf-8')).digest()
    )
    return Fernet(derived)


def encrypt_token(plaintext: str) -> str:
    if not plaintext:
        return ''
    return _get_fernet().encrypt(plaintext.encode('utf-8')).decode('utf-8')


def decrypt_token(ciphertext: str) -> str:
    if not ciphertext:
        return ''
    try:
        return _get_fernet().decrypt(ciphertext.encode('utf-8')).decode('utf-8')
    except InvalidToken as exc:
        raise ValueError('Stored Splitwise token could not be decrypted.') from exc
