import os
from datetime import timedelta
from pathlib import Path
from dotenv import load_dotenv

BASE_DIR = Path(__file__).resolve().parent.parent
load_dotenv(BASE_DIR / '.env')

SECRET_KEY = os.environ.get('DJANGO_SECRET_KEY', '')
if not SECRET_KEY:
    raise RuntimeError('DJANGO_SECRET_KEY environment variable must be set.')

DEBUG = os.environ.get('DJANGO_DEBUG', 'False').lower() in ('1', 'true', 'yes')

ALLOWED_HOSTS = [
    h.strip()
    for h in os.environ.get('DJANGO_ALLOWED_HOSTS', 'localhost,127.0.0.1').split(',')
    if h.strip()
]

INSTALLED_APPS = [
    'django.contrib.admin',
    'django.contrib.auth',
    'django.contrib.contenttypes',
    'django.contrib.sessions',
    'django.contrib.messages',
    'django.contrib.staticfiles',
    # Third-party
    'corsheaders',
    'rest_framework',
    'rest_framework_simplejwt',
    'rest_framework_simplejwt.token_blacklist',
    'django_filters',
    'drf_spectacular',
    # SplitSmart modular apps
    'accounts',
    'merchants',
    'transactions',
    'splitwise',
    'suggestions',
    'bank_integration',
    'payment_detection',
    'analytics',
]

MIDDLEWARE = [
    'corsheaders.middleware.CorsMiddleware',
    'django.middleware.security.SecurityMiddleware',
    'django.contrib.sessions.middleware.SessionMiddleware',
    'django.middleware.common.CommonMiddleware',
    'django.middleware.csrf.CsrfViewMiddleware',
    'django.contrib.auth.middleware.AuthenticationMiddleware',
    'django.contrib.messages.middleware.MessageMiddleware',
    'django.middleware.clickjacking.XFrameOptionsMiddleware',
]

ROOT_URLCONF = 'config.urls'

TEMPLATES = [
    {
        'BACKEND': 'django.template.backends.django.DjangoTemplates',
        'DIRS': [],
        'APP_DIRS': True,
        'OPTIONS': {
            'context_processors': [
                'django.template.context_processors.request',
                'django.contrib.auth.context_processors.auth',
                'django.contrib.messages.context_processors.messages',
            ],
        },
    },
]

WSGI_APPLICATION = 'config.wsgi.application'
ASGI_APPLICATION = 'config.asgi.application'

DATABASES = {
    'default': {
        'ENGINE': os.environ.get('DB_ENGINE', 'django.db.backends.postgresql'),
        'NAME': os.environ.get('DB_NAME', 'splitsmart'),
        'USER': os.environ.get('DB_USER', 'splitsmart'),
        'PASSWORD': os.environ.get('DB_PASSWORD', ''),
        'HOST': os.environ.get('DB_HOST', 'localhost'),
        'PORT': os.environ.get('DB_PORT', '5432'),
    }
}

AUTH_USER_MODEL = 'accounts.User'

AUTH_PASSWORD_VALIDATORS = [
    {'NAME': 'django.contrib.auth.password_validation.UserAttributeSimilarityValidator'},
    {'NAME': 'django.contrib.auth.password_validation.MinimumLengthValidator'},
    {'NAME': 'django.contrib.auth.password_validation.CommonPasswordValidator'},
    {'NAME': 'django.contrib.auth.password_validation.NumericPasswordValidator'},
]

LANGUAGE_CODE = 'en-us'
TIME_ZONE = 'Asia/Kolkata'
USE_I18N = True
USE_TZ = True

STATIC_URL = 'static/'
DEFAULT_AUTO_FIELD = 'django.db.models.BigAutoField'

CORS_ALLOWED_ORIGINS = [
    origin.strip()
    for origin in os.environ.get(
        'CORS_ALLOWED_ORIGINS',
        'http://localhost:8081,http://localhost:8085,http://localhost:19006',
    ).split(',')
    if origin.strip()
]

REST_FRAMEWORK = {
    'DEFAULT_AUTHENTICATION_CLASSES': (
        'rest_framework_simplejwt.authentication.JWTAuthentication',
    ),
    'DEFAULT_PERMISSION_CLASSES': (
        'rest_framework.permissions.IsAuthenticated',
    ),
    'DEFAULT_PAGINATION_CLASS': 'config.pagination.StandardResultsPagination',
    'DEFAULT_FILTER_BACKENDS': (
        'django_filters.rest_framework.DjangoFilterBackend',
        'rest_framework.filters.SearchFilter',
        'rest_framework.filters.OrderingFilter',
    ),
    'DEFAULT_SCHEMA_CLASS': 'drf_spectacular.openapi.AutoSchema',
    'EXCEPTION_HANDLER': 'config.exceptions.custom_exception_handler',
}

SIMPLE_JWT = {
    'ACCESS_TOKEN_LIFETIME': timedelta(
        minutes=int(os.environ.get('JWT_ACCESS_TOKEN_MINUTES', '60'))
    ),
    'REFRESH_TOKEN_LIFETIME': timedelta(
        days=int(os.environ.get('JWT_REFRESH_TOKEN_DAYS', '7'))
    ),
    'ROTATE_REFRESH_TOKENS': True,
    'BLACKLIST_AFTER_ROTATION': True,
    'AUTH_HEADER_TYPES': ('Bearer',),
}

SPECTACULAR_SETTINGS = {
    'TITLE': 'SplitSmart API',
    'DESCRIPTION': 'Phase 2 Django REST Framework backend for SplitSmart expense detection, splitting, analytics, and mock integrations.',
    'VERSION': '2.0.0',
    'SERVE_INCLUDE_SCHEMA': False,
}

# Official Splitwise OAuth 2.0 & API v3.0 configuration
SPLITWISE_CLIENT_ID = os.environ.get('SPLITWISE_CLIENT_ID', '')
SPLITWISE_CLIENT_SECRET = os.environ.get('SPLITWISE_CLIENT_SECRET', '')
SPLITWISE_REDIRECT_URI = os.environ.get(
    'SPLITWISE_REDIRECT_URI',
    'http://localhost:8000/api/splitwise/oauth/callback/',
)
SPLITWISE_FRONTEND_REDIRECT_URI = os.environ.get(
    'SPLITWISE_FRONTEND_REDIRECT_URI',
    'http://localhost:8085',
)
SPLITWISE_API_BASE_URL = os.environ.get(
    'SPLITWISE_API_BASE_URL',
    'https://secure.splitwise.com/api/v3.0',
)
SPLITWISE_OAUTH_AUTHORIZE_URL = os.environ.get(
    'SPLITWISE_OAUTH_AUTHORIZE_URL',
    'https://secure.splitwise.com/oauth/authorize',
)
SPLITWISE_OAUTH_TOKEN_URL = os.environ.get(
    'SPLITWISE_OAUTH_TOKEN_URL',
    'https://secure.splitwise.com/oauth/token',
)
SPLITWISE_TOKEN_ENCRYPTION_KEY = os.environ.get('SPLITWISE_TOKEN_ENCRYPTION_KEY', '')

# International Bank Integration Providers (Phase 5 - Sandbox by default)
PLAID_CLIENT_ID = os.environ.get('PLAID_CLIENT_ID', '')
PLAID_SECRET = os.environ.get('PLAID_SECRET', '')
PLAID_ENV = os.environ.get('PLAID_ENV', 'sandbox').lower()
PLAID_REDIRECT_URI = os.environ.get('PLAID_REDIRECT_URI', '')
PLAID_WEBHOOK_URL = os.environ.get('PLAID_WEBHOOK_URL', '')
PLAID_WEBHOOK_SECRET = os.environ.get('PLAID_WEBHOOK_SECRET', '')

TRUELAYER_CLIENT_ID = os.environ.get('TRUELAYER_CLIENT_ID', '')
TRUELAYER_CLIENT_SECRET = os.environ.get('TRUELAYER_CLIENT_SECRET', '')
TRUELAYER_ENV = os.environ.get('TRUELAYER_ENV', 'sandbox').lower()
TRUELAYER_REDIRECT_URI = os.environ.get(
    'TRUELAYER_REDIRECT_URI',
    'http://localhost:8000/api/bank/truelayer/callback/',
)
TRUELAYER_WEBHOOK_SECRET = os.environ.get('TRUELAYER_WEBHOOK_SECRET', '')
