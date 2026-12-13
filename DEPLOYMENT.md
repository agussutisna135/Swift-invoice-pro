# Swift Invoice Pro — deployment and PayPal Sandbox setup

## Website files
Upload the website files in this package to the root of the GitHub repository. Keep `index.html` at the root. Replace matching files only.

## Premium pricing
- Free: 5 templates.
- Premium: 20 additional templates.
- Monthly: IDR 49,000, billed monthly.
- Yearly: IDR 399,000, billed every 12 months.
- Invoice currency selection only formats invoices; it does not change the subscription charge.

## Cloudflare D1
1. Create a D1 database named `swift-invoice-premium`.
2. Execute the SQL in `schema.sql`. For an existing Xendit D1 database, back it up first and run `migrate-xendit-to-paypal.sql` once. Do not run the fresh-install schema over an existing table.
3. Deploy `worker.js` as a Cloudflare Worker.
4. Bind D1 using binding name `DB`.
5. Set `FRONTEND_URL` to the exact HTTPS GitHub Pages origin.
6. Configure the Sandbox variables in `wrangler.toml`: `PAYPAL_API_BASE`, `PAYPAL_MONTHLY_PLAN_ID`, and `PAYPAL_YEARLY_PLAN_ID`.
7. Add secrets using `wrangler secret put PAYPAL_CLIENT_ID` and `wrangler secret put PAYPAL_CLIENT_SECRET`. Never put credentials in GitHub Pages files.
8. Create the Sandbox webhook in PayPal Developer Dashboard pointing to `https://YOUR-WORKER-URL/api/webhook`, subscribe to subscription activation/cancellation/suspension/expiration and payment sale completed/denied events, then set `PAYPAL_WEBHOOK_ID` as a Worker secret.
9. Set `window.SWIFT_INVOICE_API` in `config.js` to the deployed Worker URL.

## PayPal Sandbox plans
Create a Product and two recurring Plans in the PayPal Developer Dashboard (Sandbox):
- Monthly plan: IDR 49,000, billing frequency MONTH, interval count 1.
- Yearly plan: IDR 399,000, billing frequency YEAR, interval count 1.
Copy their Plan IDs into the Worker variables. The Worker creates a subscription using the matching Plan ID and redirects the customer to PayPal approval.

## Required test checklist
Use PayPal Sandbox buyer and business accounts. Test successful approval and first payment, webhook signature verification, monthly/yearly billing schedule, renewal payment, failed/denied payment, cancellation, duplicate webhook delivery, invalid webhook signature, checkout cancellation, and browser status polling. Also test all 25 templates, all 11 languages, currency formatting, tax/discount calculations, logo upload, signature, history, JSON backup and print-to-PDF on mobile and desktop.

## Important launch limitations
- This is a Sandbox integration package, not a live payment launch. No real payment can be collected until Live credentials, Live plan IDs, Live webhook ID, account eligibility and end-to-end tests are completed.
- PayPal subscription approval and recurring billing depend on account/country eligibility and the account's access to the relevant PayPal features.
- The package does not create PayPal products/plans automatically; they must be created in the PayPal dashboard first.
- The D1 schema in this package is a fresh-install schema. Existing Xendit D1 databases need a backup and explicit migration.
- The website does not have user accounts, cloud invoice storage, team workspaces or a secure customer self-service cancellation portal.
- Browser-side Premium gating is not tamper-proof; do not describe it as DRM.
