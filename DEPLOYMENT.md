# Swift Invoice Pro — deployment and payment setup

## Website files
Upload the website files in this package to the root of the GitHub repository. Keep `index.html` at the root. Replace matching files only.

## Premium launch pricing
- Free: 5 templates.
- Premium: 20 additional templates.
- Monthly: IDR 49,000, billed monthly.
- Yearly: IDR 399,000, billed every 12 months.
- Subscription billing is IDR-only in this deployment. The currency selector inside the invoice editor is for invoice formatting only and does not change the subscription charge.

## Cloudflare setup (required for checkout)
1. Create a Cloudflare D1 database named `swift-invoice-premium`.
2. Execute all SQL in `schema.sql`.
3. Deploy `worker.js` as a Cloudflare Worker.
4. Bind D1 to the Worker using the binding name `DB`.
5. Set the Worker variable `FRONTEND_URL` to the exact HTTPS origin of the GitHub Pages site.
6. Add Worker secrets `XENDIT_SECRET_KEY` and `XENDIT_WEBHOOK_TOKEN`. Never place these secrets in GitHub or `config.js`.
7. Set `window.SWIFT_INVOICE_API` in `config.js` to the deployed Worker URL.
8. In Xendit, configure the Subscription webhook URL as `https://YOUR-WORKER-URL/api/webhook` and use the matching callback verification token.
9. Confirm that Subscriptions and a payment channel supporting Merchant-Initiated Transactions are enabled for the merchant account. Availability is account- and country-dependent.

## Required test checklist
Use Xendit test mode first. Test successful activation, monthly renewal, yearly schedule, failed payment and retry, plan inactivation, duplicate webhook delivery, invalid webhook token, invalid email, checkout cancellation, and browser status polling. Also test all 25 templates, all 11 languages, currency formatting, tax/discount calculations, logo upload, signature, history, JSON backup and print-to-PDF on mobile and desktop.

## Operational launch blockers
- Replace the placeholder support email in `contact.html` with a monitored address.
- Review Privacy Policy and Terms with the actual operator/business identity, governing jurisdiction, retention periods, cancellation workflow and refund policy.
- Configure the exact GitHub Pages origin and live Xendit credentials only after test mode passes.
- The website does not currently have user accounts, cloud invoice storage, team workspaces or a secure customer self-service cancellation portal.
- Browser-side Premium gating is not tamper-proof; it should not be described as DRM.
