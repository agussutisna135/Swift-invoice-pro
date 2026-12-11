# Swift Invoice Pro — Global Edition

A static, browser-based invoice generator designed for GitHub Pages. The current version processes invoice data in the visitor’s browser and does not require an account.

## Current features

- 11 interface languages: English, Indonesian, Spanish, French, German, Portuguese, Arabic (RTL), Japanese, Simplified Chinese and Traditional Chinese.
- 28 currency options (formatting only; no live currency conversion).
- 25 invoice design templates.
- 12 business presets.
- Six document types: invoice, tax invoice, proforma invoice, prepayment invoice, receipt and estimate/quote.
- 5 basic invoice designs and 20 advanced designs. All 25 are currently selectable; premium checkout/payment activation is not connected in this static release.
- Business logo upload and signature canvas.
- Line items with SKU, description, quantity, unit and rate.
- Tax, percentage/fixed discount, notes and payment details.
- Automatic draft saving in browser storage.
- Invoice history: save, open, duplicate and delete (up to 100 entries).
- JSON backup export and import, including draft and invoice history.
- Print dialog for saving documents as PDF without an app watermark.
- Responsive layout, SEO content pages, privacy policy, terms and contact page.
- Ad placement placeholders only; no AdSense account, approval or earnings are included.

## Publish on GitHub Pages

1. Create or open the GitHub repository that will host this site.
2. Upload the contents of this folder to the repository root; `index.html` must be at the root.
3. In GitHub, open **Settings → Pages** and select **Deploy from a branch**, branch `main`, folder `/ (root)`, then save.
4. Confirm the exact published GitHub Pages URL. Add that URL as the canonical URL on each public page and populate `sitemap.xml` and the sitemap line in `robots.txt`.
5. Replace the contact email placeholder in `contact.html` with an email address you control.
6. Test all invoice workflows on mobile and desktop before promoting the website.

## Google AdSense

- Publish a complete, useful and working website before applying.
- Apply using your own Google account and the exact published site URL.
- Add the AdSense script and ad-unit code only after approval, using the exact code supplied by Google.
- Replace `ads.txt` with the exact authorized-seller record supplied by Google. Do not publish a made-up publisher ID or the example record.
- Keep ads away from invoice controls and never encourage clicks or click your own ads.
- Follow current Google policies and applicable consent requirements for visitors in different regions.

## Important limitations of this static version

- Invoice data, profile details, logos, signatures, drafts and history are stored in the visitor’s browser/device only. There is no account system, server-side database or cross-device synchronization.
- Export JSON backups regularly. Clearing browser storage can remove saved data.
- Currency selection formats amounts; it does not convert exchange rates.
- Tax rates, invoice requirements and legal formats vary by jurisdiction. Users must verify local requirements.
- The print-to-PDF result depends on the browser and print settings.
- AdSense approval, revenue, traffic, search rankings and domain ownership are not guaranteed.

## Pre-publication checklist

- [ ] Confirm the exact GitHub Pages URL and configure canonical URLs.
- [ ] Populate `sitemap.xml` and `robots.txt` with that exact URL.
- [ ] Replace the contact email placeholder with a monitored address.
- [ ] Verify the favicon loads from `/favicon.svg`.
- [ ] Test language switching (including Russian), all 25 templates, prepayment invoice, currency formatting, line items, taxes, discounts, logo, signature, history, backup import/export and print-to-PDF.
- [ ] Confirm no placeholder AdSense publisher ID or example ads.txt record is being presented as real.
