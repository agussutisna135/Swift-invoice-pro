# Swift Invoice Pro — Global Invoice Generator

A browser-based invoice generator for freelancers, small businesses, and companies. The static invoice editor runs on GitHub Pages; recurring Premium subscriptions use a separate Cloudflare Worker and D1 database.

## Website features
- 11 interface languages: English, Indonesian, Spanish, French, German, Portuguese, Arabic (RTL), Japanese, Simplified Chinese, Traditional Chinese, and Russian.
- 28 currency formatting options (not live exchange-rate conversion).
- 25 visually distinct invoice templates: 5 free and 20 Premium, each with its own layout, typography, header treatment, table styling, and totals presentation.
- SKU and Description are separate columns in the invoice preview and print/PDF output.
- 12 business presets and 5 document types.
- Business logo upload, signature canvas, line items, tax, percentage/fixed discount, notes, and payment details.
- Automatic local draft saving, invoice history (up to 100), JSON backup export/import, and print-to-PDF.
- Responsive layout and informational pages: About, Privacy, Terms, Contact.

## Publish the website on GitHub Pages
1. Upload the website files to the repository root. `index.html` must be at the root.
2. Open **Settings → Pages** and select **Deploy from a branch**, branch `main`, folder `/ (root)`.
3. Wait for deployment and open the exact GitHub Pages URL.
4. Edit `contact.html` and replace the contact email placeholder with an email address you monitor.
5. Edit `config.js` after the Cloudflare Worker has been deployed (see `DEPLOYMENT.md`).

## Premium pricing
- Monthly: Rp49,000, recurring monthly.
- Yearly: Rp399,000, recurring every 12 months.
- Free users can use the first 5 templates; Premium subscribers can use all 25.

## Important
GitHub Pages cannot store secret API keys or receive secure payment webhooks. Never put the Xendit secret key in `config.js`, `app.js`, or any public GitHub file. Deploy `worker.js` separately to Cloudflare, bind D1 as `DB`, and store Xendit credentials as Worker secrets. Follow `DEPLOYMENT.md` and test with Xendit test mode before accepting real payments.

Invoice data, drafts, and history remain in each visitor's browser; there is no cloud account or cross-device sync. Premium access is confirmed by the Cloudflare Worker from Xendit subscription webhooks. Xendit must enable recurring-payment capability and eligible payment channels for the merchant account; not all QRIS, transfer, or e-wallet channels support automatic recurring charges.

## Premium template artwork update

The 20 Premium templates now use the corresponding landscape artwork from the supplied 20-page invoice reference PDF as their visual master. The editable invoice data (business/client details, dates, line items, totals, notes, payment details, logo and signature) continues to be rendered dynamically by the app. Premium preview and print geometry use A4 landscape; the five original free templates retain their existing portrait layout. The reference artwork is stored in `assets/premium-bg/`.

Note: the artwork is rasterized from the supplied reference pages and its sample text has been partially cleaned for dynamic content overlay. Browser/device-specific visual QA and final comparison of every printed page should still be performed before production release.

## Shared Template Studio (new)
This package also includes `admin.html`, a protected template-management page. Configure the Cloudflare Worker, D1 database, R2 bucket binding (`TEMPLATES`), and the `ADMIN_PASSWORD` + `SESSION_SECRET` secrets as described in `DEPLOYMENT.md`. Administrators can upload JPG/PNG/WebP invoice artwork, position invoice data fields, publish templates globally, edit their positions, and delete templates. The original 25 bundled templates and Xendit subscription endpoints are retained. PDF pages must be rasterized to an image before upload; invoice text is overlaid using manually configured percentage coordinates.
