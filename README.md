# Northstar Supply Chain Portal

A responsive portal for shipment visibility across Solar panels, Batteries, and Equipment. Supply-chain managers update shipment milestones and documents. Sales users can review shipments for their assigned division and submit order requests. Administrators manage accounts.

The frontend is a static React app for GitHub Pages. The Cloudflare Worker API stores accounts and operational records in D1 and private shipment documents in R2.

## Local development

Requirements are Node.js 22 or newer and npm.

```powershell
npm ci
npm test
npm run build
$env:VITE_API_URL = 'http://localhost:8787'
npm run dev
```

Open the Vite URL shown in the terminal. The API URL can also be set as `VITE_API_BASE_URL`. With no API URL, the sign-in screen still provides an interactive sample workspace whose changes remain in the browser session.

## Cloudflare API setup

Follow [worker/README.md](worker/README.md) to create D1 and R2 resources, set the exact allowed origins, deploy the Worker, and securely bootstrap the first administrator. The database ID in `wrangler.toml` is a placeholder until a Cloudflare account is selected. Do not publish the frontend with a live API until the D1 migration, R2 bucket, bootstrap, and CORS origin are configured.

## GitHub Pages

The workflow in `.github/workflows/pages.yml` builds the frontend and deploys `dist` to GitHub Pages when `main` is pushed or the workflow is started manually. In the repository Pages settings, select GitHub Actions as the deployment source. Set one repository Actions variable, `VITE_API_URL`, to the Cloudflare Worker origin. Add the Pages origin, without the repository path, to `ALLOWED_ORIGINS` in `wrangler.toml` before deploying the Worker.

The Vite base path is relative, so the built app works at both the repository Pages path and a local preview URL.

## Current order scope

Sales order requests capture division, customer or project, requested delivery date, and free-form product requirements. Requests are stored with a submitted status. Approval, conversion, and fulfillment details remain for a later workflow decision.
