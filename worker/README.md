# EIC Supply Chain Portal Worker

The edge Worker serves built React assets and forwards `/api/*` through the private `PORTAL` SQLite Durable Object binding. The object runs the existing API with `DB` for dedicated D1 records and a private SQLite document adapter named `FILES`. API authentication, financial/division checks and `no-store` headers remain unchanged. Production uses no R2 bucket or R2 subscription.

## Free-plan runtime

The verified Cloudflare account is on **Workers Free ($0)**. SQLite Durable Objects are available on Free and have a separate per-invocation CPU allowance, allowing the existing PBKDF2-SHA-256 600,000-iteration password format to remain intact. The native-runtime compatibility implementation is the established `@noble/hashes` library. Hashing parameters were not reduced to fit the edge Worker's CPU allowance.

`worker/entry.js` declares the private `PortalBackend` Durable Object. `new_sqlite_classes` creates the free-compatible storage backend; no legacy KV-backed class, paid resource or billing API is used. `worker/documents.js` atomically stores 256 KiB chunks and streams downloads after API authorization. The portal has a 500 MiB document budget and retains the existing 15 MiB per-file limit. Quota exhaustion fails requests instead of upgrading the plan. Account-wide free quotas also apply.

Current production URL: `https://eic-supply-chain-portal.modo151.workers.dev`. D1 database: `eic-supply-chain-portal-db`. The sole owner is initialized and bootstrap is disabled.

References: [Durable Objects free-plan pricing](https://developers.cloudflare.com/durable-objects/platform/pricing/), [CPU/storage limits](https://developers.cloudflare.com/durable-objects/platform/limits/), [R2 subscription requirements](https://developers.cloudflare.com/r2/get-started/).

## Provisioning

1. Authenticate official Wrangler with the Cloudflare account that owns the EIC Sales Tool. Verify the account and its existing `eic-sales-tool` Pages project before creating anything. Use dedicated portal resources and never point this app at the Sales Tool database. OAuth credentials in this session use encrypted storage with the key in Windows Credential Manager.
2. Keep the account on Workers Free. Do not activate R2 billing, change subscriptions or reduce password-hashing parameters. Run the API through the configured SQLite Durable Object rather than directly in the edge Worker.
3. Create the resources and put the real D1 `database_id` (and the verified account ID when needed) in `wrangler.toml`:

   ```powershell
   npx wrangler d1 create eic-supply-chain-portal-db
   ```

4. Apply **all** additive migrations to the dedicated database. `0001_init.sql` remains unchanged; `0002_workflows.sql` adds division scope and history/update workflows; `0003_supplier_finance.sql` adds supplier, money and financial access/document flags; `0004_selected_divisions.sql` adds selected-division membership while preserving existing single/all scopes. Existing account permissions default to no financial access.

   ```powershell
   npx wrangler d1 migrations apply eic-supply-chain-portal-db --remote
   ```

   Use `--local` instead for the disposable local emulator. Do not import the `.local/` QA database into production.

5. Keep `ALLOWED_ORIGINS` limited to exact browser origins. Same-origin requests to the Worker are allowed automatically. Separate frontend deployments need their exact origin here and `VITE_API_URL` set before the frontend build. Wildcards are rejected.
6. Build and validate locally (`npm test`, `npm run build`, `npm run check:cloudflare` after real resource configuration), then deploy the local assets and Worker with `npx wrangler deploy`. No GitHub workflow is required.
7. For a new empty installation only, upload a unique one-time `BOOTSTRAP_SECRET` with `wrangler secret put` or `wrangler deploy --secrets-file` using an ignored, restricted JSON file. From a trusted local client, POST `{username,name,password}` to `/api/bootstrap` with the `X-Bootstrap-Secret` header. Use a unique owner password of 8–256 characters and keep it in the owner's password manager; never put secrets in committed files or chat. Bootstrap only succeeds while the users table is empty. Remove the secret using `wrangler secret delete BOOTSTRAP_SECRET` immediately afterward. Do not recreate the already initialized production owner.

Owner credentials and financial access must be configured deliberately; production is not seeded with demo or QA users.

## API contract

All routes except health, login and one-time bootstrap require a current bearer session. Logout safely revokes a token when supplied.

| Route | Purpose |
| --- | --- |
| `GET /api/health` | Public health response without operational data. |
| `POST /api/login`, `POST /api/logout`, `GET /api/session` | Session lifecycle and current public permissions. |
| `GET /api/shipments` | Scoped shipments, audit events and allowed file metadata. Unauthorized financial fields are omitted. |
| `POST /api/shipments` | Supply chain/admin create `{shipment}` with submission and expected arrival dates. |
| `PATCH /api/shipments/:id` | Supply chain/admin update `{changes,note?,delayReason?}`; date changes require a reason. Financial changes additionally require financial permission. |
| `POST /api/shipments/:id/files` | Supply chain/admin multipart upload: `file`, optional `financeOnly=true`. Financial documents require financial permission. |
| `GET /api/files/:id` | Download after current division and financial-document authorization. |
| `GET /api/orders`, `POST /api/orders` | Scoped sales requests; new requests always start as `submitted`. |
| `PATCH /api/orders/:id` | Supply chain/admin status change with `previousStatus`, `status`, optional `note`; conflicting edits return 409. |
| `GET /api/update-requests`, `POST /api/update-requests` | Read or request a status update for an accessible shipment/order. |
| `PATCH /api/update-requests/:id` | Supply chain/admin answer once; request/reply are added to target history. |
| `GET /api/users`, `POST /api/users`, `PATCH /api/users/:id` | Super admin account management, division scope, explicit `canViewFinance`, disable/password changes. |

Canonical roles remain `admin`, `supply_manager`, `sales`. Sales accounts accept a nonempty `divisions` array chosen from `solar`, `batteries`, `equipment`, or explicit `allDivisions:true`. The legacy `division` field remains supported. Invalid, duplicate, empty restricted selections and conflicting legacy/array values are rejected. Membership applies to shipments, orders, update requests and downloads, including already signed-in sessions. Financial permission never broadens division access. New and replacement passwords require 8–256 characters. Account disable and password changes revoke existing sessions. Session tokens are random, stored only as digests and expire after 12 hours. Login attempts are throttled.

Shipment `finance` contains `supplier`, `shipping`, `customs`, each with `{amount:decimalString|null,currency:'USD'|'EUR'|'EGP',paymentStatus:'paid'|'unpaid'}`. Amounts allow at most two decimal places; marking paid requires an amount. Financial notes and before/after values are redacted without permission. Files are limited to 15 MB and allowed PDF/Office/CSV/text/JPEG/PNG types.

History is append-only through the API. There is no public registration, shipment/order deletion, email invitation, emailed password reset, currency conversion or payment execution. Paid/unpaid records a manually entered payment state.
