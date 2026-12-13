# PayPal Sandbox checklist — Swift Invoice Pro

This integration is intentionally Sandbox-first. It does not use your personal PayPal balance and does not collect real money.

1. Open the PayPal Developer Dashboard and sign in.
2. Create/use a Sandbox Business app. Copy its Client ID and Secret.
3. Create a Sandbox Product named Swift Invoice Pro Premium.
4. Create a monthly recurring plan for IDR 49,000 (every 1 month).
5. Create a yearly recurring plan for IDR 399,000 (every 1 year).
6. Copy both Plan IDs into `PAYPAL_MONTHLY_PLAN_ID` and `PAYPAL_YEARLY_PLAN_ID` in Cloudflare Worker variables.
7. Create a webhook for the deployed Worker `/api/webhook` endpoint. Subscribe to:
   - BILLING.SUBSCRIPTION.ACTIVATED
   - BILLING.SUBSCRIPTION.CANCELLED
   - BILLING.SUBSCRIPTION.SUSPENDED
   - BILLING.SUBSCRIPTION.EXPIRED
   - PAYMENT.SALE.COMPLETED
   - PAYMENT.SALE.DENIED
8. Copy the webhook ID into the Cloudflare Worker secret `PAYPAL_WEBHOOK_ID`.
9. Add `PAYPAL_CLIENT_ID` and `PAYPAL_CLIENT_SECRET` as Cloudflare Worker secrets.
10. Use a Sandbox Personal buyer account to approve a test subscription.
11. Confirm that a verified PayPal webhook updates D1 and the website status endpoint reports Premium active only after a completed payment.

Do not copy Sandbox credentials into public GitHub files. Do not switch `PAYPAL_API_BASE` to Live until PayPal Business account eligibility, Live credentials, Live plans, Live webhook and end-to-end tests are complete. A personal PayPal account alone is not proof that Live recurring subscriptions or API access are enabled.
