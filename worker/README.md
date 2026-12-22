# Supply Chain Portal API

This folder contains the Cloudflare Worker API, its D1 schema, and the first D1 migration. The React app is a static site and must call this API using VITE_API_BASE_URL (for example, https://supply-chain-portal-api.<account>.workers.dev). The Worker stores records in D1 and attachments in the private R2 bucket binding FILES.

## Cloudflare setup

1. Install and sign in to Wrangler (npx wrangler login). Create the resources:

       npx wrangler d1 create supply-chain-portal
       npx wrangler r2 bucket create supply-chain-portal-files

2. Copy the D1 database_id from the first command into wrangler.toml. Keep the binding names DB and FILES. The R2 bucket name must match supply-chain-portal-files or the configuration.

3. Set ALLOWED_ORIGINS in wrangler.toml to exact web origins separated by commas. For GitHub Pages use the origin only, such as https://company.github.io (no repository path or trailing slash). For local Vite also include http://localhost:5173. Wildcards are rejected by design.

4. Apply the migration locally while developing, then remotely before the first deployment:

       npx wrangler d1 migrations apply supply-chain-portal --local
       npx wrangler d1 migrations apply supply-chain-portal --remote

5. Set a one-time secret and deploy:

       npx wrangler secret put BOOTSTRAP_SECRET
       npx wrangler deploy

6. Create the first administrator from a trusted machine. Use the Worker URL and a unique secret value set in step 5. The endpoint only inserts an admin while the users table is empty; subsequent calls return 409.

       $body = '{"username":"admin","name":"Portal Admin","password":"use-a-unique-password-at-least-12-chars"}'
       Invoke-RestMethod -Method Post -Uri 'https://supply-chain-portal-api.<account>.workers.dev/api/bootstrap' -Headers @{ 'X-Bootstrap-Secret' = '<the-secret-you-entered>' } -ContentType 'application/json' -Body $body

   Remove the bootstrap secret after the first administrator exists with npx wrangler secret delete BOOTSTRAP_SECRET. Keep the administrator password in your password manager. All later accounts are created through the admin-only users API.

7. Set either `VITE_API_URL` or `VITE_API_BASE_URL` to the Worker origin in the GitHub Pages repository variables. The Worker must list the Pages origin in `ALLOWED_ORIGINS`.

Never commit account passwords, bootstrap secrets, Cloudflare API tokens, or production credentials. The checked-in D1 ID is only a placeholder until the user selects a Cloudflare account and creates the database.

## API contract

Every route except /api/health, /api/login, and the one-time /api/bootstrap requires a bearer session token, except /api/logout which safely revokes one when supplied. JSON responses are no-store.

| Method and route | Purpose |
| --- | --- |
| POST /api/login | Accept {username,password}; return {token,user,expiresAt}. |
| POST /api/logout | Revoke the presented token; return {ok:true}. |
| GET /api/session | Return the current public user profile. |
| GET /api/shipments | Return {shipments:[...]}; sales users see only their assigned division. |
| POST /api/shipments | Supply manager/admin create {shipment}. |
| PATCH /api/shipments/:id | Supply manager/admin update {changes,note?} and append an immutable event. |
| POST /api/shipments/:id/files | Supply manager/admin upload multipart field file; returns {file}. |
| GET /api/files/:id | Stream a file after checking the shipment's division access. |
| GET /api/orders | Return {orders:[...]}; sales users see only their division. |
| POST /api/orders | Submit {order}. Data remains a flexible JSON payload; new orders always start as submitted. |
| GET /api/users | Admin-only list of accounts without credential fields. |
| POST /api/users | Admin-only create {user:{username,name,role,division?,password}}. |
| PATCH /api/users/:id | Admin-only update {changes}; accepts profile, role/division, disabled, or replacement password. |

Roles are admin, supply_manager, and sales. Division values are solar, batteries, and equipment. Sales accounts require a division; their shipment, order, and file reads are scoped server-side. Passwords are PBKDF2-HMAC-SHA-256 hashes with per-account random salts; bearer tokens are random and only their SHA-256 digests are stored in D1. Sessions expire after 12 hours. Login attempts are throttled per username/IP key. Attachments are limited to 15 MB and an allowlist of PDF, Office spreadsheet/document, CSV/text, JPEG, and PNG types.

Shipment response fields use camelCase: id, reference, division, customer, origin, destination, carrier, containerNo, billOfLading, eta, status, notes, contents, createdAt, updatedAt, events, and files. Shipment statuses are booked, in_transit, customs, arrived, delivered, and exception. Event entries include the update actor, timestamp, summary, and before/after values.

## Operational limits

The API intentionally has no public registration route and no unauthenticated data routes. It does not yet define order approval, conversion, or fulfillment steps; submitted order payloads are retained as JSON until that workflow is agreed. It also does not implement shipment/order deletion, password-reset email, or account invitations. CORS is an additional browser boundary, not a replacement for bearer authentication.
