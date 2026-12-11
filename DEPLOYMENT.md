# Swift Invoice Pro — Xendit Premium setup

## Fixed prices
- Monthly: IDR 49,000, recurring every month
- Yearly: IDR 399,000, recurring every year
- Free: first 5 templates
- Premium: remaining 20 templates

## Important status
This package includes the frontend paywall, subscription pricing UI, Cloudflare Worker scaffold, and D1 schema. It is **not live payment-ready** yet. The Worker deliberately returns HTTP 501 rather than generating a fake checkout URL. The Xendit subscription Payment Session request schema, merchant account eligibility, supported merchant-initiated payment channels, webhook event handling, and D1 license updates must be completed and tested with your Xendit account.

Xendit recurring subscriptions require an active payment channel that supports Merchant-Initiated Transactions. Availability depends on merchant/account and customer payment method. Do not promise that every QRIS or bank transfer method can auto-debit.

## Deploy
1. Create a Cloudflare Worker and D1 database.
2. Run `schema.sql` against D1.
3. Bind D1 as `DB` and set `database_id` in `wrangler.toml`.
4. Add Worker secrets `XENDIT_SECRET_KEY` and `XENDIT_WEBHOOK_TOKEN` using Cloudflare dashboard/CLI. Never put these secrets in GitHub Pages or frontend JS.
5. Set `FRONTEND_URL` and configure `window.SWIFT_INVOICE_API = "https://YOUR-WORKER.workers.dev"` before `premium.js` loads.
6. Complete the `SUBSCRIPTION` Payment Session create call in `worker.js` using the current Xendit API docs and your account's enabled channels.
7. Implement signature/token verification, idempotent webhook processing, subscription state transitions, and license status lookup in D1.
8. Test success, failed first payment, renewal success, renewal failure/retries, cancellation, expiry, duplicate webhook, and unauthorized webhook in Xendit test mode before production.

## Frontend note
The local browser flag is only a display convenience and is not a security boundary. Production access must be authorized by the Worker license-status endpoint; never trust a client-side localStorage flag as proof of payment.
