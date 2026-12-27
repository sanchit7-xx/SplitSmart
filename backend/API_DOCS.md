# SplitSmart Backend API Documentation (Phase 2)

Modular Django REST Framework + PostgreSQL backend powering the SplitSmart mobile application.

---

## 1. Architecture & Modular Django Apps

| App | Responsibility |
| --- | --- |
| `accounts` | Email-based custom `User` model, JWT auth (register, login, refresh, logout blacklist), `UserProfile` (country, currency, theme, notifications, manual transaction preferences), and `seed_demo_data`. |
| `merchants` | Canonical `Merchant` & `MerchantAlias` models and raw-descriptor normalization/resolution service. |
| `transactions` | `Transaction` & `TransactionStatusLog` models with payment status lifecycle (`pending`, `posted`, `failed`, `refunded`, `reversed`), SHA-256 `dedup_hash` constraint, pagination, search, and filtering. |
| `splitwise` | `Friend`, `SplitwiseGroup`, `FriendGroupMapping`, `SplitwiseConnection` (placeholder), `ExpenseConfirmation`, `ExpenseConfirmationParticipant`, and `ExpenseStatusLog` models + equal/custom split validation & simulated sync. |
| `suggestions` | `MerchantFriendHistory` model and transaction suggestion API returning preselected friends & past group/mode by merchant. |
| `bank_integration` | `BankConnection` & `BankSyncLog` mock placeholders with deduplicated simulated feed sync. |
| `payment_detection` | `DetectedPaymentEvent` model and deterministic SMS/UPI message parser + deduplication ingestion API. |
| `analytics` | Home dashboard KPIs (`waiting_to_split`, net expenses, shared total, pending balances, status counts) and charts summary (monthly bar, category donut, merchant spend, 7-day trend). |

---

## 2. Local Setup Instructions

### Prerequisites
- Python 3.10+
- PostgreSQL 15+ (running on `localhost:5432` or `5433`)
- Node.js 20+ (for the React Native Expo frontend)

### Backend Setup

```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\pip.exe install -r requirements.txt
```

1. Copy `.env.example` to `.env` and set your PostgreSQL and Django secrets:
   - `DJANGO_SECRET_KEY`
   - `DB_NAME`, `DB_USER`, `DB_PASSWORD`, `DB_HOST`, `DB_PORT`
   - Never commit `.env` or real API keys.
2. Run migrations & seed sample Indian Rupee demo data:

```powershell
.\.venv\Scripts\python.exe manage.py migrate
.\.venv\Scripts\python.exe manage.py seed_demo_data
```

Seeded demo login:
- **Email:** `rohan.mehta@splitsmart.in`
- **Password:** `SplitSmart@2026`

3. Run automated backend tests:

```powershell
.\.venv\Scripts\python.exe manage.py test
```

4. Start the API server:

```powershell
.\.venv\Scripts\python.exe manage.py runserver 8000
```

Interactive OpenAPI / Swagger docs are available at:
- `http://localhost:8000/api/docs/`
- `http://localhost:8000/api/schema/`

### Connecting the Phase 1 Frontend

The frontend reads `EXPO_PUBLIC_API_BASE_URL` (default: `http://localhost:8000/api` on web/iOS, `http://10.0.2.2:8000/api` on Android emulator).

```powershell
npx expo start
```

On the launch screen, sign in with the seeded demo credentials (or register a new account), or choose **Continue Offline with Mock Data**.

---

## 3. REST API Reference

All endpoints except `/api/health/`, `/api/auth/register/`, `/api/auth/login/`, `/api/auth/refresh/`, and `/api/docs/` require `Authorization: Bearer <access_token>`.

### Authentication & Accounts
- `POST /api/auth/register/` — Create user & profile, returns `{ access, refresh, user }`.
- `POST /api/auth/login/` — Authenticate with `{ email, password }`, returns `{ access, refresh, user }`.
- `POST /api/auth/refresh/` — Refresh JWT `{ refresh }` -> `{ access, refresh }`.
- `POST /api/auth/logout/` — Blacklist `{ refresh }` token.
- `GET / PATCH /api/accounts/profile/` (and `/api/auth/me/`) — Read or update `full_name`, `phone`, `upi_id`, `country`, `default_currency`, `theme_preference`, notification toggles, and manual transaction defaults.
- `POST /api/accounts/seed-demo/` — Idempotently populate sample INR data for the signed-in user.

### Transactions & Unified Automation (Phase 7)
- `GET /api/transactions/` — Paginated list (`?page=`, `?page_size=`).
  - Search: `?search=` (merchant name, descriptor, category, notes)
  - Filters: `?category=`, `?split_status=waiting|split|personal`, `?status=pending|posted|failed|refunded|reversed`, `?payment_method=`, `?detection_source=`, `?date_range=today|week|month`, `?date_from=`, `?date_to=`
- `POST /api/transactions/` — Create manual/imported transaction through the unified pipeline (`transactions.pipeline.process_incoming_transaction`). Resolves merchant aliases and enforces cross-source deduplication (`409 Conflict` on duplicate).
- `POST /api/transactions/ingest/` — Unified Phase 7 ingestion endpoint for all sources (`manual`, `upi_notification`, `sms_detection`, `bank_sync`, `import`). Runs validation, merchant resolution, cross-source deduplication, pending→posted / posted→refunded reconciliation, and returns ranked friend suggestions + review payload. **Never** auto-creates a Splitwise expense.
- `GET /api/transactions/<uuid:id>/review/` — Returns the mobile-ready review payload combining transaction details, canonical merchant, `is_splittable`, ranked friend suggestions, `requires_explicit_confirmation: true`, and Splitwise expense status.
- `GET / PATCH / DELETE /api/transactions/<uuid:id>/` — Strictly scoped to the authenticated user.
- `POST /api/transactions/<uuid:id>/status/` — Transition payment status (`pending -> posted|failed|reversed`, `posted -> refunded|reversed`, `failed -> pending|posted`) and append `TransactionStatusLog`.
- `POST /api/transactions/<uuid:id>/mark-personal/` — Mark transaction as `personal`.

### Merchants & Suggestions (Phase 4 Merchant Memory)
- `GET / POST /api/merchants/` — List/search canonical merchants and their aliases.
- `GET / POST /api/merchants/aliases/` — List or create `MerchantAlias` entries mapping payment descriptors to canonical merchants.
- `POST /api/merchants/resolve/` — Resolve `{ raw_name, default_category }` via normalized text & `MerchantAlias`.
- `GET /api/suggestions/merchants/` — List user's merchant-friend memory summaries with ranked friends & saved combinations.
- `GET /api/suggestions/merchant/?name=<raw_merchant_name>` — Look up ranked suggestions by raw merchant name or alias.
- `GET /api/suggestions/transaction/<uuid:transaction_id>/` — Returns rule-based ranked suggestions (`preselected_friend_ids`, `suggested_group_id`, `suggested_split_mode`, `suggested_friends` ranked by frequency + recency, and `suggested_combinations` across multiple groups/friend sets). Never auto-creates expenses.

### Splitwise (Official Splitwise API v3.0 Integration — Phase 3)
- `GET /api/splitwise/connection/` — Connection status (`not_connected | connected | expired | error`), `splitwise_user_id`, `display_label`, `last_synced_at`. **Never** exposes OAuth tokens.
- `GET /api/splitwise/oauth/authorize/` — Generates signed `state` and returns official Splitwise OAuth2 `authorize_url`.
- `GET /api/splitwise/oauth/callback/` — Exchanges OAuth2 `code`, encrypts tokens with Fernet (`SPLITWISE_TOKEN_ENCRYPTION_KEY`), syncs friends & groups, and redirects back to the frontend.
- `POST /api/splitwise/oauth/exchange/` — Authenticated `{ code, state, redirect_uri? }` exchange for mobile/web OAuth redirects.
- `POST /api/splitwise/connection/personal-token/` — Connect with an official Splitwise developer API key verified live against `GET /api/v3.0/get_current_user` (encrypted at rest).
- `POST /api/splitwise/oauth/disconnect/` — Clears stored encrypted tokens and resets connection status.
- `POST /api/splitwise/sync/` — Syncs `get_friends` and `get_groups` from Splitwise into PostgreSQL (`Friend`, `SplitwiseGroup`, `FriendGroupMapping`).
- `GET / POST /api/splitwise/friends/` — Search/list/create user-scoped friends (pass `?sync=1` to refresh from Splitwise first).
- `GET / PATCH / DELETE /api/splitwise/friends/<uuid:id>/` — Friend details including `shared_expenses`.
- `GET / POST /api/splitwise/groups/` — List/create Splitwise groups with `FriendGroupMapping` members (pass `?sync=1` to refresh from Splitwise first).
- `POST /api/splitwise/confirmations/preview/` — Validates participants & shares sum == transaction total (`equal` or `custom`).
- `GET / POST /api/splitwise/confirmations/` — Requires `explicit_confirmation: true` and supports `Idempotency-Key` header (or `idempotency_key` body field). Calls `POST https://secure.splitwise.com/api/v3.0/create_expense`, saves the returned `external_splitwise_expense_id` in PostgreSQL (`expense_status = 'synced'`, `is_simulated = false`), logs `ExpenseStatusLog`, updates `Friend.net_balance`, and updates `MerchantFriendHistory`. Handles HTTP `401` expiry and HTTP `200` Splitwise `errors` payloads cleanly.

### Bank Integration (Country-Aware International Providers — Phase 5)
- `GET /api/bank/providers/?country=<name_or_iso>` — Returns ordered provider options & honest coverage disclosures (`Plaid`, `TrueLayer`, `Regional Future`, `Manual Entry`) for the user's country.
- `POST /api/bank/providers/coverage/` — Verifies country & optional `institution_id` (`transactions` product) coverage before linking.
- `POST /api/bank/plaid/link-token/` — Calls Plaid `/link/token/create` (`sandbox` by default) and returns `link_token`.
- `POST /api/bank/plaid/exchange/` — Exchanges Plaid `public_token` via `/item/public_token/exchange`, encrypts `access_token` at rest, and runs initial `/transactions/sync`.
- `GET /api/bank/truelayer/authorize/?country=<name_or_iso>` — Returns TrueLayer OAuth2 authorization URL & signed `state` for UK and supported European countries.
- `GET /api/bank/truelayer/callback/` and `POST /api/bank/truelayer/exchange/` — Exchanges TrueLayer OAuth `code` for encrypted tokens & runs initial sync (`/transactions/pending` + `/transactions`).
- `GET / POST /api/bank/connections/` — Lists user-scoped bank connections (never exposes tokens) and sync logs.
- `POST /api/bank/connections/<uuid:id>/sync/` — Synchronizes incremental bank transactions with pending-to-posted reconciliation, refund/reversal handling, and deduplication.
- `POST /api/bank/connections/<uuid:id>/disconnect/` — Revokes provider access (`/item/remove` on Plaid) and clears stored tokens.
- `POST /api/bank/webhooks/<plaid|truelayer>/` — Verifies optional HMAC webhook signature, records `BankWebhookEvent`, triggers sync or marks `pending_reauth`.
### Payment Detection (Android NotificationListenerService — Phase 6)
- `GET /api/detection/events/` — List detected notification events (supports `?source_app=gpay|phonepe|paytm`, `?detection_status=`, `?needs_attention=true`).
- `POST /api/detection/events/<uuid:id>/dismiss/` — Dismiss an event flagged as needing attention.
- `POST /api/detection/android-notification/` — Ingest normalized notifications from Kotlin `PaymentNotificationListenerService` (`Google Pay`, `PhonePe`, `Paytm`). Enforces SHA-256 fingerprint & `dedup_hash` deduplication, rejects failed/ambiguous/incomplete/promo/unsupported notifications from creating successful expenses, and returns an actionable notification payload (`action_notification`) without ever auto-creating Splitwise expenses.
- `POST /api/detection/test-parse/` — Dry-run parser endpoint to test sample notifications without persisting transactions.
- `POST /api/detection/ingest/` — Legacy generic SMS/UPI text ingestion endpoint.

### Analytics
- `GET /api/analytics/dashboard/` — Home dashboard KPIs & payment status counts (`?reference_date=YYYY-MM-DD` optional).
- `GET /api/analytics/summary/` — Monthly 6-month bars, category donut breakdown, top merchants, and 7-day weekly trend (`?scope=month|all`).
