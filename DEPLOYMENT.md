# Swift Invoice Pro — Final setup and deployment

## Website package
Upload the website files in this ZIP to the **root** of the GitHub repository. `index.html` must be in the repository root. Keep the existing repository files; replace matching files with the versions in this package and add `config.js`, `worker.js`, `schema.sql`, `wrangler.toml`, and this guide.

## Subscription prices and template access
- Free: 5 templates.
- Premium: 20 templates.
- Monthly: IDR 49,000, billed every month.
- Yearly: IDR 399,000, billed every 12 months.

## Cloudflare setup (required before checkout can work)
1. Create a Cloudflare D1 database named `swift-invoice-premium`.
2. Open the D1 console and execute all SQL in `schema.sql`.
3. Create a Cloudflare Worker. Upload/deploy `worker.js` as the Worker entry point.
4. Add a D1 binding named `DB` pointing to the database you created.
5. Add Worker variable `FRONTEND_URL` with the exact HTTPS GitHub Pages origin, for example `https://USERNAME.github.io` or `https://USERNAME.github.io/REPOSITORY` only if that is the actual origin. Do not include a trailing slash.
6. Add Worker secrets in Cloudflare: `XENDIT_SECRET_KEY` and `XENDIT_WEBHOOK_TOKEN`. Never put either secret in GitHub or `config.js`.
7. Edit `config.js` and set `window.SWIFT_INVOICE_API` to the deployed Worker URL, e.g. `https://swift-invoice-premium.YOUR-SUBDOMAIN.workers.dev`.
8. In Xendit Dashboard, set the Subscription webhook URL to `https://YOUR-WORKER-URL/api/webhook` and use the same callback verification token stored as `XENDIT_WEBHOOK_TOKEN`.
9. Confirm the Xendit merchant account has Subscriptions enabled and at least one payment channel eligible for recurring / merchant-initiated transactions. Not every QRIS, bank transfer, or e-wallet method supports automatic recurring deductions.

## How it works
The Worker creates a Xendit Payment Session with `session_type: SUBSCRIPTION` and redirects customers to Xendit Hosted Checkout. Monthly uses a one-month interval; yearly uses a 12-month interval. Premium is activated only after the authenticated `recurring.plan.activated` webhook. Renewal success, failed cycles, and plan inactivation update the D1 subscription record. The browser checks the Worker status endpoint; the return URL alone never grants access.

## Required testing before production
Use Xendit test mode first. Verify: successful first activation, monthly renewal, yearly renewal schedule, failed cycle and retry, plan inactivation, duplicate webhook delivery, wrong webhook token, invalid email, and a customer who cancels checkout. Also test the invoice editor, 25 template buttons, all 11 language choices, currency formatting, item add/remove, logo, signature, invoice history, JSON import/export, and print-to-PDF on mobile and desktop.

## Important limitations
- Xendit must approve and enable recurring payment capabilities for the merchant account. The Worker code cannot enable those capabilities by itself.
- GitHub Pages hosts only the static website. The Worker and D1 database must be deployed separately.
- Invoice drafts and history remain in each visitor's browser storage; this package does not create user accounts or cloud-sync invoices.
- The Premium template lock in the browser is a user-interface restriction. The invoice generator itself is client-side; do not treat this as protection for confidential server-side assets.
- Replace the contact email placeholder in `contact.html` with an address you control before public launch.
