# Multilingual update

- Shared language selector added across all site pages, including dashboard, admin, payment status and legal pages.
- Selected language persists in `localStorage` (`swiftInvoiceProLanguage`) and is reused while navigating.
- Invoice generator retains its existing 11-language translation dictionary.
- Shared primary navigation and sign-in label are translated in all 11 supported languages.
- Public structured pricing metadata now uses USD; free plan display is $0.00.

**Remaining work:** this does not yet translate every paragraph, form label, validation message, admin field, or dynamic server response on every page. Those page-specific strings still need a full translation pass and manual QA.
