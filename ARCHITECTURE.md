# Architecture — Cloudflare Edition

Android WebView / PWA -> Cloudflare Pages static frontend -> same-origin `/api/proxy` Cloudflare Pages Function -> existing Google Apps Script Web App -> existing Spreadsheet / Drive.

The Pages Function reads `CALLSHEET_GAS_URL` and `CALLSHEET_API_TOKEN` from Cloudflare environment variables/secrets. API token is never placed in browser JavaScript.

The Apps Script files included in `apps-script/` are reference copies only. Do not redeploy or replace the production Apps Script project as part of this frontend hosting migration.
