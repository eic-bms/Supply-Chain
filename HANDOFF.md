# EIC Supply Chain Portal — 22 December 2026

## Live deployment

- **https://eic-supply-chain-portal.modo151.workers.dev** — live frontend and API. The Arabic sign-in page is open for the user.
- Cloudflare account verified through official OAuth and its existing `eic-sales-tool` Pages project. Dashboard explicitly showed **Free, $0, Current plan**. No subscription upgrade, payment method, R2 activation or billing change occurred.
- Dedicated D1: `eic-supply-chain-portal-db` (`8d546a10-5fb8-4e66-bf26-6e7a635f7fc9`). All four additive migrations applied successfully, including selected-division membership with existing single/all access preserved. The Sales Tool database/project were not modified.
- Worker `eic-supply-chain-portal`, private SQLite Durable Object `PortalBackend`, static assets. Current bundle version: `55b1803e-36f3-4607-bec7-14cbdcbe23ab`. Two locally built application deployments and one bootstrap-secret cleanup; all on Free.
- Sole production account initialized as the user's **Super admin**. First sign-in/session/role/financial access verified; verification session logged out. No QA users or sample shipments were inserted in production.
- Owner credentials remain in an ignored private local file; its parent ACL is limited to the current Windows user and SYSTEM. No password/token is included in source, chat or logs. Temporary bootstrap JSON, duplicate owner JSON and local QA password/secret files were removed. Cloudflare secret list returned `[]` after bootstrap removal.
- OAuth credentials use encrypted Wrangler storage with the key in Windows Credential Manager. Only required account/Workers/D1/Pages scopes were authorized; no billing scope.

## Features

- EIC branding and official transparent logo; green/black glass theme based on the local Sales Tool; English/Arabic shipment, sales request and payment statuses; responsive mobile cards/navigation.
- Three roles: reserved super admin; sales manager with one or more selected divisions, or all divisions; supply chain. Super admin manages account division checkboxes, disable/password updates and explicit financial permission. Selections apply to shipments, sales requests, status update requests, reports and private downloads. Existing canonical roles and password/session formats are preserved.
- New/replacement passwords require at least eight characters, as explicitly requested, with the existing 256-character maximum. Creation, first-owner setup, password changes and localized form guidance agree. Existing passwords remain valid and password changes revoke sessions.
- Supply chain manages shipments, company/supplier, documents/datasheets, submission date, required arrival date, duration and daily calendar countdown. Schedule changes require a reason and retain actor/time/before/after values.
- Sales request submission, supply chain status updates with conflict protection, status update requests/replies and immutable API history for shipments and sales requests.
- Separate supplier value, shipping cost and customs broker fee: exact-decimal amounts, USD/EUR/EGP dropdowns, paid/unpaid states. Financial access defaults off for new/migrated non-admin accounts. Permitted sales users read only; permitted supply chain users also edit. Financial permission never widens division access.
- Financial data/history/notes are redacted server-side; financial-only documents require the same permission for listing/downloading. Uploaders must mark financial files. Generic logistics free-text notes are visible to authorized division users.
- CSV and print/save-PDF controls on all tabs, complete shipment/order history exports, supplier and optional financial CSV import/export; formula escaping retained.

## Free-only architecture and limits

- The edge Worker forwards API requests into a private **SQLite Durable Object**, retaining the existing PBKDF2-SHA-256 600,000-iteration format without reducing password protection to fit the edge CPU limit. Native-runtime compatibility uses established `@noble/hashes` code.
- Operational records remain in D1. Private documents use atomic SQLite chunks and authorized streaming downloads rather than R2, avoiding R2's billing/subscription activation.
- Application document budget: **500 MiB total**, **15 MiB per file**. Free account-wide request/database/compute quotas also apply. Quota exhaustion can stop operations; the application never upgrades the plan or activates paid usage.
- Former automatic GitHub Pages workflow removed. Builds/tests run locally; direct Wrangler deployment uses the local built assets.

## Verification actually completed

- `npm test`: **40 passing local tests**, including selected-division read/write/download scope, live-session narrowing, invalid/empty/duplicate scope rejection, eight-character acceptance/seven-character rejection, reset/session revocation, migration preservation and all prior finance/workflow/localization/storage checks.
- `npm run build`: TypeScript and Vite production build passed after the final frontend accessibility change. `git diff --check` passed.
- Official local Wrangler emulator: all migrations applied; full bootstrap/login/accounts/shipment/date reason/audit/request/reply/order lifecycle passed. Finance/storage integration passed eight checks. A fresh four-migration local runtime passed another eight selected-division/password checks, including current-session narrowing and an eight-character reset. Both disposable emulators were stopped afterward; temporary setup secrets removed.
- Wrangler dry run passed with D1/SQLite Durable Object/assets only; final deployed Worker bundle 79.38 KiB (19.72 KiB gzip), startup 2 ms. No R2 binding in production.
- Necessary live deployment checks: root frontend matched the latest locally built asset filenames and API health returned 200. Initial owner setup/login/session worked and bootstrap secret removal was confirmed. No remote unit/test workflow was run.
- Browser: English/Arabic statuses, forms, filters, history and sales workflows; a 60-day shipment created ten days earlier showed 50 left. A date extension required a reason and displayed old/new values and reason.
- Browser: disposable shipment with supplier, USD supplier value, EUR freight, EGP customs and independent paid/unpaid states; payment before/after history; sales without permission saw no amounts, permitted sales saw amounts without shipment editing; team account permission form reviewed.
- Downloaded/reviewed reports from overview, shipments, sales requests, update requests and team, plus shipment history. Additional financial/unprivileged shipment exports confirmed the financial boundary. All fixtures stayed local.
- Desktop and 390 px mobile checks: no horizontal document overflow; Arabic financial rows/dropdowns fit. Viewport reset. Nested edit dialog now exposes only one accessible dialog. Local and live checked browser consoles had no errors.
- Live Arabic sign-in page verified in browser. Physical devices and actual print/PDF output have not been tested.
- Browser follow-up: saved/reopened a two-division sample account; empty selection was blocked; account row and exported CSV showed both departments. Sales preview had four permitted shipments and only its two divisions in navigation/request choices; all-division selection restored the third. Arabic mobile account form fit at 390 px; password input minimum was eight. No checked console errors; viewport and sample data reset afterward.

## Working state

- GitHub publication target: `https://github.com/eic-bms/Supply-Chain`, branch `main`, as explicitly requested by the user. Publishing source does not initiate a GitHub Actions build or change the Free Cloudflare plan.
- Preview at `http://127.0.0.1:5173/` remains available with original sample records. The local API emulator is stopped.
- GitHub automatically published the repository root via Pages on the two previous pushes, serving an uncompiled TSX entry that returned 404. The user approved one additional built-in Pages deployment to redirect the GitHub address to Cloudflare. Application tests and Vite builds run locally. Paid/native/IPA builds: **0**.
- The user can sign in as super admin and create sales/supply-chain accounts, choose sales division scope and explicitly grant financial access. No additional role accounts were pre-created.
