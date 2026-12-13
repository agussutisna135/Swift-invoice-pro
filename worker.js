/** Swift Invoice Pro — Cloudflare Worker / PayPal Subscriptions.
 * Sandbox-first implementation. Secrets: PAYPAL_CLIENT_ID, PAYPAL_CLIENT_SECRET, PAYPAL_WEBHOOK_ID.
 * Vars: FRONTEND_URL, PAYPAL_API_BASE, PAYPAL_MONTHLY_PLAN_ID, PAYPAL_YEARLY_PLAN_ID.
 * D1 binding: DB. Never expose PayPal secrets in GitHub Pages.
 */
const PLANS = {
  monthly: { amount: 49000, interval_count: 1, label: "Monthly" },
  yearly: { amount: 399000, interval_count: 12, label: "Yearly" }
};
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const SUPPORTED_LOCALES = new Set(["en", "id", "es", "fr", "de", "pt", "ar", "ja", "zh", "ru"]);
const cleanOrigin = value => String(value || "").replace(/\/$/, "");
const cors = origin => ({
  "Access-Control-Allow-Origin": origin,
  "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
  "Vary": "Origin"
});
const json = (data, status, origin) => new Response(JSON.stringify(data), {
  status, headers: { ...cors(origin), "Content-Type": "application/json", "Cache-Control": "no-store" }
});
const addMonths = (date, count) => {
  const d = new Date(date); const day = d.getUTCDate();
  d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() + count);
  const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  d.setUTCDate(Math.min(day, last)); return d;
};
async function paypalRequest(env, path, options = {}) {
  const base = String(env.PAYPAL_API_BASE || "https://api-m.sandbox.paypal.com").replace(/\/$/, "");
  if (!["https://api-m.sandbox.paypal.com", "https://api-m.paypal.com"].includes(base))
    throw new Error("PAYPAL_API_BASE must be the official PayPal Sandbox or Live API host.");
  if (!env.PAYPAL_CLIENT_ID || !env.PAYPAL_CLIENT_SECRET) throw new Error("PayPal credentials are not configured.");
  const auth = await fetch(`${base}/v1/oauth2/token`, {
    method: "POST",
    headers: { "Authorization": `Basic ${btoa(`${env.PAYPAL_CLIENT_ID}:${env.PAYPAL_CLIENT_SECRET}`)}`, "Content-Type": "application/x-www-form-urlencoded" },
    body: "grant_type=client_credentials"
  });
  const authData = await auth.json();
  if (!auth.ok || !authData.access_token) throw new Error("Could not authenticate with PayPal.");
  const response = await fetch(`${base}${path}`, {
    ...options,
    headers: { "Authorization": `Bearer ${authData.access_token}`, "Content-Type": "application/json", ...(options.headers || {}) }
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.message || data.details?.[0]?.description || "PayPal request failed.");
  return data;
}
async function verifyPayPalWebhook(req, env, event) {
  const headers = req.headers;
  const required = {
    auth_algo: headers.get("paypal-auth-algo"),
    cert_url: headers.get("paypal-cert-url"),
    transmission_id: headers.get("paypal-transmission-id"),
    transmission_sig: headers.get("paypal-transmission-sig"),
    transmission_time: headers.get("paypal-transmission-time")
  };
  if (Object.values(required).some(v => !v) || !env.PAYPAL_WEBHOOK_ID) return false;
  const result = await paypalRequest(env, "/v1/notifications/verify-webhook-signature", {
    method: "POST",
    body: JSON.stringify({ ...required, webhook_id: env.PAYPAL_WEBHOOK_ID, webhook_event: event })
  });
  return result.verification_status === "SUCCESS";
}
export default {
  async fetch(req, env) {
    const configuredOrigin = cleanOrigin(env.FRONTEND_URL);
    const requestOrigin = cleanOrigin(req.headers.get("Origin"));
    const origin = configuredOrigin || requestOrigin || "null";
    if (configuredOrigin && requestOrigin && requestOrigin !== configuredOrigin) return new Response("Origin not allowed", { status: 403 });
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors(origin) });
    const url = new URL(req.url);

    if (url.pathname === "/api/health" && req.method === "GET")
      return json({ ok: true, service: "Swift Invoice Pro API", payment: "PayPal Sandbox" }, 200, origin);

    if (url.pathname === "/api/subscribe" && req.method === "POST") {
      let body; try { body = await req.json(); } catch { return json({ error: "Invalid JSON." }, 400, origin); }
      const planKey = String(body.plan || "");
      const plan = PLANS[planKey];
      const email = String(body.email || "").trim().toLowerCase();
      const requestedLocale = String(body.locale || "en").toLowerCase().slice(0, 2);
      const checkoutLocale = SUPPORTED_LOCALES.has(requestedLocale) ? requestedLocale : "en";
      const paypalPlanId = planKey === "monthly" ? env.PAYPAL_MONTHLY_PLAN_ID : env.PAYPAL_YEARLY_PLAN_ID;
      if (!plan || !EMAIL_RE.test(email) || email.length > 50) return json({ error: "Choose a valid plan and email address." }, 400, origin);
      if (!paypalPlanId) return json({ error: "Create the matching PayPal Sandbox subscription plan and configure its plan ID first." }, 503, origin);
      if (!env.DB) return json({ error: "Subscription database is not configured yet." }, 503, origin);
      if (!configuredOrigin || !/^https:\/\//.test(configuredOrigin)) return json({ error: "Set FRONTEND_URL to your HTTPS GitHub Pages URL." }, 503, origin);

      const reference = `SIP-${crypto.randomUUID()}`;
      const now = new Date().toISOString();
      await env.DB.prepare(`INSERT INTO subscriptions
        (reference_id, customer_email, plan, amount, currency, paypal_plan_id, status, current_period_end, created_at, updated_at)
        VALUES (?, ?, ?, ?, 'IDR', ?, 'PENDING', NULL, ?, ?)`)
        .bind(reference, email, planKey, plan.amount, paypalPlanId, now, now).run();

      try {
        const subscription = await paypalRequest(env, "/v1/billing/subscriptions", {
          method: "POST",
          headers: { "PayPal-Request-Id": reference },
          body: JSON.stringify({
            plan_id: paypalPlanId,
            custom_id: reference,
            subscriber: { email_address: email },
            application_context: {
              brand_name: "Swift Invoice Pro",
              locale: checkoutLocale,
              user_action: "SUBSCRIBE_NOW",
              shipping_preference: "NO_SHIPPING",
              return_url: `${configuredOrigin}/?subscription=success&reference=${encodeURIComponent(reference)}`,
              cancel_url: `${configuredOrigin}/?subscription=cancelled&reference=${encodeURIComponent(reference)}`
            }
          })
        });
        const approve = (subscription.links || []).find(link => link.rel === "approve")?.href;
        if (!subscription.id || !approve) throw new Error("PayPal did not return an approval link.");
        await env.DB.prepare("UPDATE subscriptions SET paypal_subscription_id=?, updated_at=? WHERE reference_id=?")
          .bind(subscription.id, new Date().toISOString(), reference).run();
        return json({ checkout_url: approve, reference }, 200, origin);
      } catch (error) {
        await env.DB.prepare("UPDATE subscriptions SET status='FAILED', updated_at=? WHERE reference_id=?")
          .bind(new Date().toISOString(), reference).run();
        return json({ error: error.message || "Could not create PayPal checkout. Check Sandbox plan configuration." }, 502, origin);
      }
    }

    if (url.pathname === "/api/webhook" && req.method === "POST") {
      let event; try { event = await req.json(); } catch { return json({ error: "Invalid webhook JSON." }, 400, origin); }
      if (!env.DB) return json({ error: "Database unavailable." }, 503, origin);
      try {
        if (!await verifyPayPalWebhook(req, env, event)) return json({ error: "PayPal webhook signature verification failed." }, 401, origin);
      } catch {
        return json({ error: "Could not verify PayPal webhook." }, 502, origin);
      }
      const eventType = String(event.event_type || "");
      const resource = event.resource || {};
      const subscriptionId = String(resource.billing_agreement_id || resource.id || "");
      if (!subscriptionId) return json({ received: true, ignored: true }, 200, origin);
      const eventId = String(event.id || `${eventType}:${subscriptionId}:${event.create_time || ""}`);
      const inserted = await env.DB.prepare("INSERT OR IGNORE INTO webhook_events (event_id,event_type,received_at,processed) VALUES (?,?,?,0)")
        .bind(eventId, eventType, new Date().toISOString()).run();
      if (!inserted.meta?.changes) return json({ received: true, duplicate: true }, 200, origin);

      const row = await env.DB.prepare("SELECT reference_id, plan, status, current_period_end FROM subscriptions WHERE paypal_subscription_id=?")
        .bind(subscriptionId).first();
      if (!row) {
        await env.DB.prepare("UPDATE webhook_events SET processed=1 WHERE event_id=?").bind(eventId).run();
        return json({ received: true, ignored: true }, 200, origin);
      }
      const now = new Date();
      const interval = PLANS[row.plan].interval_count;
      if (eventType === "BILLING.SUBSCRIPTION.ACTIVATED") {
        await env.DB.prepare("UPDATE subscriptions SET status='ACTIVE', updated_at=? WHERE paypal_subscription_id=?")
          .bind(now.toISOString(), subscriptionId).run();
      } else if (eventType === "PAYMENT.SALE.COMPLETED" || eventType === "PAYMENT.CAPTURE.COMPLETED") {
        const prior = row.current_period_end && Date.parse(row.current_period_end) > now.getTime()
          ? new Date(row.current_period_end) : now;
        const end = addMonths(prior, interval).toISOString();
        await env.DB.prepare("UPDATE subscriptions SET status='ACTIVE', current_period_end=?, updated_at=? WHERE paypal_subscription_id=?")
          .bind(end, now.toISOString(), subscriptionId).run();
      } else if (eventType === "PAYMENT.SALE.DENIED" || eventType === "BILLING.SUBSCRIPTION.SUSPENDED") {
        await env.DB.prepare("UPDATE subscriptions SET status='PAST_DUE', updated_at=? WHERE paypal_subscription_id=?")
          .bind(now.toISOString(), subscriptionId).run();
      } else if (eventType === "BILLING.SUBSCRIPTION.CANCELLED" || eventType === "BILLING.SUBSCRIPTION.EXPIRED") {
        await env.DB.prepare("UPDATE subscriptions SET status='CANCELLED', updated_at=? WHERE paypal_subscription_id=?")
          .bind(now.toISOString(), subscriptionId).run();
      }
      await env.DB.prepare("UPDATE webhook_events SET processed=1 WHERE event_id=?").bind(eventId).run();
      return json({ received: true, processed: true }, 200, origin);
    }

    if (url.pathname === "/api/status" && req.method === "GET") {
      const reference = String(url.searchParams.get("reference") || "");
      if (!reference || reference.length > 80 || !env.DB) return json({ active: false }, 400, origin);
      const row = await env.DB.prepare("SELECT status, current_period_end, plan FROM subscriptions WHERE reference_id=?")
        .bind(reference).first();
      const expires = row?.current_period_end ? Date.parse(row.current_period_end) : 0;
      const active = !!row && ["ACTIVE", "PAST_DUE", "CANCELLED"].includes(row.status) && expires > Date.now();
      return json({ active, status: row?.status || "NOT_FOUND", expiresAt: expires || null, plan: row?.plan || null }, 200, origin);
    }
    return json({ error: "Not found." }, 404, origin);
  }
};
