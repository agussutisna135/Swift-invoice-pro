# Swift Invoice Pro – Global multilingual interface update

This update adds a site-wide translation layer for the existing 11 language choices (English, Indonesian, Spanish, French, German, Portuguese, Arabic, Japanese, Simplified Chinese, Traditional Chinese, and Russian).

## What changed
- `site-i18n.js` now reads and persists the selected language in `localStorage` across pages.
- The language selector is available on pages that did not previously expose one.
- Static page copy, navigation, form labels/placeholders, accessibility labels, and dynamically inserted UI text are translated at runtime.
- Existing `data-i18n` invoice-generator translations are preserved and continue to use the project's bundled dictionary.
- Arabic sets right-to-left document direction.
- HTML script cache version changed to `20261220-i18n2`.

## Translation service requirement
For text that does not already have a bundled translation, this update uses Google's public web translation endpoint (`translate.googleapis.com`) from the visitor's browser. This requires an internet connection and the endpoint to be reachable from the visitor's network/browser. Results are cached in session storage. If the translation service is blocked or unavailable, those uncovered phrases remain in their original language; this is a limitation of using a public, unauthenticated translation endpoint. For a guaranteed production-grade multilingual site, replace this endpoint with a managed translation API or bundle reviewed translations for every phrase.

## Important data handling
Text entered into form controls, editable areas, code blocks, and invoice content marked as user content is not translated. This avoids translating customer names, addresses, descriptions, or other user-provided invoice data. UI labels around those fields are translated.

## Deployment and verification
1. Deploy the contents of this project folder to the same hosting service as the current site.
2. Open the site in a private/incognito window or clear the site's cached files.
3. Select each language and check the generator, pricing, guides, dashboard, admin, contact, legal, and payment-status pages.
4. Test login, invoice editing, save/export, subscription, and admin workflows. Payment provider settings are not changed by this multilingual patch.
