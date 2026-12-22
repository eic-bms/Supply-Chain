# EIC Supply Chain Portal

An English/Arabic portal for shipments, sales requests, status updates and team access across Solar panels, Batteries and Equipment. The dark green glass interface follows the EIC Sales Tool palette. Shipment and payment statuses are localized, while API/import status keys remain stable.

## Access and workflow

- **Super admin:** owns the portal and manages accounts, division access and financial permission. Additional accounts cannot acquire this reserved role through the account form/API.
- **Sales manager:** has one or more selected divisions, or explicit access to all divisions; submits sales requests and asks supply chain for status updates. Financial permission grants read access within the same division scope. The super admin chooses divisions using account checkboxes.
- **Supply chain:** manages shipments, expected dates, documents and sales request statuses, and answers update requests. Financial permission is required to read or edit financial details.

Every shipment includes a company/supplier, submission date and required expected arrival date. Duration and remaining days use calendar dates; the countdown updates as days pass. Changing the submission/arrival date requires a reason and records the previous/new dates, actor and time.

New and replacement passwords require 8–256 characters. Existing passwords remain valid.

Supplier value, shipping cost and customs broker fee each have a separate amount, USD/EUR/EGP currency and paid/unpaid state. Amounts are stored as integer minor units. Financial data is omitted server-side from unauthorized shipment responses and audit values. Documents marked financial also require financial permission for listing and downloading. Uploaders must mark invoices and other sensitive financial files accordingly.

Shipment and sales request history includes creation, recorded changes, documents and status update requests/replies. Each tab offers a CSV report and browser print/save PDF; individual shipments and sales requests also offer full history CSV. Financial report columns require permission. Canonical shipment CSV exports can be reimported; financial columns are opt-in and validated.

## Local development

Requirements: Node.js 22.13+ (including `node:sqlite`) and npm.

```powershell
npm ci
npm test
npm run build
npm run dev
```

Open the Vite URL and choose **Explore sample workspace / استعرض بيانات تجريبية** to review sample data. Changes reset on reload; preview role/financial controls only affect the sample workspace.

For a local API, apply all migrations with `wrangler d1 migrations apply eic-supply-chain-portal-db --local`, add a local-only bootstrap secret to ignored `.dev.vars` for an empty local database, then run `npm run dev:api`. Point the Vite process at `VITE_API_URL=http://127.0.0.1:8787`. The alternative variable `VITE_API_BASE_URL` remains supported. Keep disposable local data and secrets in ignored `.local/` or `.dev.vars` files. Local storage is separate from production; never use `--remote` for local QA.

## Cloudflare deployment

Live portal: **https://eic-supply-chain-portal.modo151.workers.dev**. The locally built frontend is served by a Cloudflare Worker; its private SQLite Durable Object runs the API and stores document chunks, with dedicated D1 for operational data. The account is the same verified Free account as the EIC Sales Tool. This portal does not share the Sales Tool database or users. No R2 subscription, paid upgrade or payment method was activated.

Follow [worker/README.md](worker/README.md) for the free-plan architecture and deployment. `wrangler.toml` contains the dedicated production D1 ID. The sole super admin is initialized; the one-time bootstrap secret has been removed. Initial owner credentials are in an owner-only ignored local file and are never committed.

Document storage is capped at 500 MiB per portal and 15 MiB per file. Cloudflare's free daily request/database/compute quotas are shared across the account. Requests can fail when quotas are exhausted; the application never upgrades the plan or activates usage billing.

The [GitHub Pages address](https://eic-bms.github.io/Supply-Chain/) redirects to the live Cloudflare portal so the frontend and API share an origin. GitHub automatically publishes the repository root through its built-in Pages deployment when main changes. Application builds and tests run locally.
