# Swift Invoice Pro — Invoice Generator

A browser-based invoice generator for freelancers, independent professionals and small businesses. The static editor runs on GitHub Pages; recurring Premium subscriptions are handled separately by a Cloudflare Worker and D1 database.

## Current capabilities
- 25 invoice layouts: 5 free and 20 Premium.
- 11 interface languages: English, Indonesian, Spanish, French, German, Portuguese, Arabic, Japanese, Simplified Chinese, Traditional Chinese and Russian.
- 28 currency display/format options. Currency selection formats invoice values; it does not perform foreign-exchange conversion or collect invoice payments.
- Invoice, tax invoice, proforma invoice, receipt and estimate/quote document types.
- Business logo, signature, line items, SKU, quantity, unit, rate, tax, discounts, notes and payment details.
- Local draft saving, invoice history (up to 100), JSON backup export/import and browser print-to-PDF.
- Responsive interface and informational pages.

## Premium pricing (launch pricing)
- Monthly: IDR 49,000, recurring monthly.
- Yearly: IDR 399,000, recurring every 12 months.
- Subscription prices are currently configured in IDR; this package prepares PayPal Sandbox recurring checkout. The selected invoice currency is independent of the subscription currency.
- The yearly plan is approximately 32.1% less than 12 monthly payments at the listed monthly price.

## Data and service boundaries
- Invoice details, logos, drafts and history stay in the visitor's browser storage. There are no user accounts, cloud invoice storage, cross-device sync or team workspaces in this release.
- The D1 database stores subscription reference, customer email, plan, amount, PayPal plan/subscription IDs, status and billing-period dates. PayPal hosts the approval and payment flow; Cloudflare Worker verifies signed webhooks before Premium access is granted.
- Premium template access is a client-side feature gate backed by a server-side subscription status check. The template HTML/CSS and image previews are shipped to the browser, so this is not DRM or a secure way to protect confidential design assets.
- The 28 currency choices format invoice amounts only. They do not fetch exchange rates, calculate tax compliance, or validate local tax rules.

## Publish on GitHub Pages
1. Upload website files to the repository root; `index.html` must be at the root.
2. Open **Settings → Pages** and choose **Deploy from a branch**, branch `main`, folder `/ (root)`.
3. Set `window.SWIFT_INVOICE_API` in `config.js` to the deployed Worker URL.
4. Configure a real support email in `contact.html` before launch.

## Configure PayPal Sandbox and Cloudflare
See `DEPLOYMENT.md` and `PAYPAL-SANDBOX-SETUP.md`. Never put PayPal Client Secret or webhook IDs in public GitHub files. This package is Sandbox-first; Live mode requires a verified PayPal Business account and successful end-to-end testing.

## Not yet an enterprise SaaS
This release is suitable for personal and small-business invoice creation. Company accounts, roles, team approvals, cloud storage, multi-user collaboration, automated invoice delivery, payment collection for invoices, audit logs and a globally localized subscription checkout require additional backend work. Do not market those capabilities as available until implemented and tested.
