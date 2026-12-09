# SwiftInvoice Pro — Global Edition

A static, client-side invoice generator for GitHub Pages.

## Features
- 10 interface languages: English, Indonesian, Spanish, French, German, Portuguese, Arabic (RTL layout), Japanese, Simplified Chinese and Traditional Chinese.
- 10 currency choices: USD, EUR, GBP, CAD, AUD, JPY, INR, IDR, SGD and AED.
- Five invoice layouts: Modern Accent, Classic Corporate, Minimalist Clean, Bold Executive and Compact Receipt.
- Seven business presets, five document types, logo upload, signature canvas, tax and discount calculations.
- Browser local storage, JSON backup import/export, responsive layout and print-to-PDF without an app watermark.
- SEO basics: title, description, canonical placeholders, structured data, robots.txt, sitemap.xml, privacy, terms, about and contact pages.
- AdSense placement placeholders. No AdSense account or approval is included.

## Publish on GitHub Pages
1. Create a public GitHub repository (or use an existing one).
2. Upload the contents of this ZIP to the repository root. `index.html` must be at the root.
3. Edit `index.html`, all support page canonical URLs, `robots.txt`, and `sitemap.xml`: replace `YOUR-GITHUB-USERNAME` and `YOUR-REPOSITORY` with your real GitHub Pages address.
4. Replace the contact email placeholder in `contact.html` with an email address you control.
5. In GitHub: Settings → Pages → Deploy from a branch → `main` → `/ (root)` → Save.
6. Open the published URL and test the invoice on mobile and desktop.

## Google AdSense setup (important)
1. Publish a complete, working website first, preferably on a custom domain you control.
2. Apply to Google AdSense using your own Google account and add the exact site URL.
3. Wait for Google's review and follow the current AdSense policies and consent requirements for your audience.
4. If approved, add the AdSense script Google provides to the `<head>` of `index.html` and any pages where required. Replace the ad placeholder blocks with the exact ad-unit code generated in your AdSense account.
5. Replace `ads.txt` with the exact authorized seller line supplied by Google. Do not use the example line as-is.
6. Never click your own ads, encourage ad clicks, place ads next to misleading controls, or show ads on empty/under-construction pages.

## Important limitations
- This static version does not send invoices by email, sync across devices, provide user accounts, or store data on a server.
- Local storage is specific to the browser/device. Export JSON backups regularly. Uploaded logo and signature are stored in the browser profile.
- Currency selection formats amounts; it does not perform live currency conversion.
- Tax rates and invoice formats vary by jurisdiction. Users must verify local legal and tax requirements.
- The Arabic interface uses RTL page direction; the generated invoice preview follows RTL direction. Some mixed-language or numeric layouts may need manual review.
- Google AdSense approval, earnings, traffic, domain ownership and ranking are not guaranteed.


## V4 Global Ultimate — improvements
- Fixed line-item typing: entering a description or number no longer rebuilds the input row on every keystroke.
- Added SKU and unit fields for products, stock, services, materials and labor.
- Added invoice history saved in the current browser (save, open, duplicate and delete).
- Added a New Invoice action that increments the trailing invoice number.
- Added multi-line business presets for freelancers, agencies, retail, consulting, construction, healthcare, events, restaurants, suppliers, distributors, general companies and professional services.
- Added ten new design themes beyond the original five (15 total), including Elegant Serif, Corporate Blue, Emerald Fresh, Rose Premium, Midnight Luxe, Cobalt Edge, Copper Classic, Violet Studio, Warm Sand and Monochrome.
- Restores the signature canvas after reloading a saved profile.
- Backup export/import now includes both the current profile and saved invoice history.
- Currency/date formatting follows the selected interface locale.

## Before publishing
1. Replace the placeholder GitHub Pages URL in `sitemap.xml` and `robots.txt` with your final published URL.
2. Replace `YOUR-CONTACT-EMAIL` in `contact.html` with a working public contact address.
3. Do not add a made-up AdSense publisher ID. Keep ad placeholders until Google approves the site; then insert the exact ad code and `ads.txt` record supplied by AdSense.
4. Test invoice creation, history, backup import/export and PDF printing on both desktop and mobile browsers.
5. Invoice data and history are stored in the visitor's browser only. They are not synchronized across devices and can be lost when browser storage is cleared.
