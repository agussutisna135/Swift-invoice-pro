/** Swift Invoice Pro — Cloudflare Worker / PayPal Subscriptions (Sandbox & Live).
 * Secrets: PAYPAL_CLIENT_ID, PAYPAL_CLIENT_SECRET, PAYPAL_WEBHOOK_ID.
 * Vars: FRONTEND_URL, PAYPAL_MODE (sandbox|live), PAYPAL_API_BASE, PAYPAL_MONTHLY_PLAN_ID, PAYPAL_YEARLY_PLAN_ID.
 * D1 binding: DB. Never expose PayPal secrets in static frontend files.
 */
const PLANS = {
  monthly: { amount: 49000, interval_count: 1, label: "Monthly" },
  yearly: { amount: 399000, interval_count: 12, label: "Yearly" }
};
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const ALLOWED_HOSTS = new Set(["https://api-m.sandbox.paypal.com", "https://api-m.paypal.com"]);
const PAYPAL_LOCALES = {
  en: "en-US", id: "id-ID", es: "es-ES", fr: "fr-FR", de: "de-DE",
  pt: "pt-BR", ar: "ar-EG", ja: "ja-JP", zh: "zh-CN", "zh-tw": "zh-TW", ru: "ru-RU"
};
const cleanOrigin = value => String(value || "").trim().replace(/\/$/, "");
const isPlaceholder = v => !v || /^REPLACE_|^MY_|^YOUR_/i.test(String(v).trim());

function getBase(env) {
  const explicit = cleanOrigin(env.PAYPAL_API_BASE);
  if (explicit && ALLOWED_HOSTS.has(explicit)) return explicit;
  return String(env.PAYPAL_MODE || "").toLowerCase() === "live"
    ? "https://api-m.paypal.com"
    : "https://api-m.sandbox.paypal.com";
}

const cors = origin => ({
  "Access-Control-Allow-Origin": origin,
  "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type,X-Requested-With",
  "Access-Control-Allow-Credentials": "true",
  "Vary": "Origin"
});

const json = (data, status, origin) => new Response(JSON.stringify(data), {
  status,
  headers: { ...cors(origin), "Content-Type": "application/json", "Cache-Control": "no-store" }
});

const addMonths = (date, count) => {
  const d = new Date(date);
  const day = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + count);
  const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  d.setUTCDate(Math.min(day, last));
  return d;
};

async function paypalRequest(env, endpoint, options = {}) {
  const base = getBase(env);
  if (!ALLOWED_HOSTS.has(base)) throw new Error("PAYPAL_API_BASE must be an official PayPal host.");
  if (isPlaceholder(env.PAYPAL_CLIENT_ID) || isPlaceholder(env.PAYPAL_CLIENT_SECRET)) {
    throw new Error("PayPal credentials are not configured.");
  }
  const auth = await fetch(`${base}/v1/oauth2/token`, {
    method: "POST",
    headers: {
      Authorization: `Basic ${btoa(`${env.PAYPAL_CLIENT_ID}:${env.PAYPAL_CLIENT_SECRET}`)}`,
      "Content-Type": "application/x-www-form-urlencoded"
    },
    body: "grant_type=client_credentials"
  });
  const authData = await auth.json().catch(() => ({}));
  if (!auth.ok || !authData.access_token) throw new Error("Could not authenticate with PayPal.");
  const response = await fetch(`${base}${endpoint}`, {
    ...options,
    headers: {
      Authorization: `Bearer ${authData.access_token}`,
      "Content-Type": "application/json",
      ...(options.headers || {})
    }
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.message || data.details?.[0]?.description || "PayPal request failed.");
  return data;
}

async function verifyPayPalWebhook(req, env, event) {
  const h = req.headers;
  const required = {
    auth_algo: h.get("paypal-auth-algo"),
    cert_url: h.get("paypal-cert-url"),
    transmission_id: h.get("paypal-transmission-id"),
    transmission_sig: h.get("paypal-transmission-sig"),
    transmission_time: h.get("paypal-transmission-time")
  };
  if (Object.values(required).some(v => !v) || isPlaceholder(env.PAYPAL_WEBHOOK_ID)) return false;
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
    const url = new URL(req.url);

    if (configuredOrigin && requestOrigin && requestOrigin !== configuredOrigin && url.pathname !== "/api/webhook") {
      return new Response("Origin not allowed", { status: 403 });
    }
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors(origin) });

    if (url.pathname === "/api/health" && req.method === "GET") {
      const base = getBase(env);
      const mode = base === "https://api-m.paypal.com" ? "live" : "sandbox";
      const configured = !isPlaceholder(env.PAYPAL_CLIENT_ID) && !isPlaceholder(env.PAYPAL_CLIENT_SECRET)
        && !isPlaceholder(env.PAYPAL_MONTHLY_PLAN_ID) && !isPlaceholder(env.PAYPAL_YEARLY_PLAN_ID);
      return json({
        ok: true,
        service: "Swift Invoice Pro API",
        payment: mode === "live" ? "PayPal Live" : "PayPal Sandbox",
        paypalMode: mode,
        paypalConfigured: configured
      }, 200, origin);
    }

    if (url.pathname === "/api/subscribe" && req.method === "POST") {
      let body;
      try { body = await req.json(); } catch { return json({ error: "Invalid JSON." }, 400, origin); }
      const planKey = String(body.plan || "").toLowerCase();
      const plan = PLANS[planKey];
      const email = String(body.email || "").trim().toLowerCase();
      const rawLocale = String(body.locale || "en").toLowerCase();
      const checkoutLocale = PAYPAL_LOCALES[rawLocale] || PAYPAL_LOCALES[rawLocale.slice(0, 2)] || "en-US";
      const paypalPlanId = planKey === "monthly" ? env.PAYPAL_MONTHLY_PLAN_ID : env.PAYPAL_YEARLY_PLAN_ID;

      if (!plan || !EMAIL_RE.test(email) || email.length > 254) {
        return json({ error: "Choose a valid plan and email address." }, 400, origin);
      }
      if (isPlaceholder(paypalPlanId) || isPlaceholder(env.PAYPAL_CLIENT_ID) || isPlaceholder(env.PAYPAL_CLIENT_SECRET)) {
        return json({ error: "PayPal subscription credentials or plan IDs are not configured." }, 503, origin);
      }
      if (!env.DB) return json({ error: "Subscription database is not configured yet." }, 503, origin);
      if (!configuredOrigin || !/^https:\/\//.test(configuredOrigin)) {
        return json({ error: "Set FRONTEND_URL to your HTTPS frontend origin." }, 503, origin);
      }

      const active = await env.DB.prepare(
        "SELECT current_period_end FROM subscriptions WHERE lower(customer_email)=? AND status='ACTIVE' ORDER BY current_period_end DESC LIMIT 1"
      ).bind(email).first();
      if (active?.current_period_end && Date.parse(active.current_period_end) > Date.now()) {
        return json({ error: "This email already has an active Premium subscription." }, 409, origin);
      }

      const cutoff = new Date(Date.now() - 2 * 60 * 1000).toISOString();
      const recent = await env.DB.prepare(
        "SELECT reference_id FROM subscriptions WHERE lower(customer_email)=? AND plan=? AND status='PENDING' AND created_at>? LIMIT 1"
      ).bind(email, planKey, cutoff).first();
      if (recent) {
        return json({ error: "A checkout was just started for this plan. Please complete it or wait 2 minutes.", reference: recent.reference_id }, 409, origin);
      }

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
              return_url: `${configuredOrigin}/payment-status.html?subscription=success&reference=${encodeURIComponent(reference)}`,
              cancel_url: `${configuredOrigin}/payment-status.html?subscription=cancelled&reference=${encodeURIComponent(reference)}`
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
        return json({ error: error.message || "Could not create PayPal checkout." }, 502, origin);
      }
    }

    if (url.pathname === "/api/webhook" && req.method === "POST") {
      let event;
      try { event = await req.json(); } catch { return json({ error: "Invalid webhook JSON." }, 400, origin); }
      if (!env.DB) return json({ error: "Database unavailable." }, 503, origin);
      if (isPlaceholder(env.PAYPAL_WEBHOOK_ID)) return json({ error: "Webhook ID is not configured." }, 503, origin);
      try {
        if (!await verifyPayPalWebhook(req, env, event)) {
          return json({ error: "PayPal webhook signature verification failed." }, 401, origin);
        }
      } catch {
        return json({ error: "Could not verify PayPal webhook." }, 502, origin);
      }

      const eventType = String(event.event_type || "");
      const resource = event.resource || {};
      const subscriptionId = String(resource.billing_agreement_id || resource.supplementary_data?.related_ids?.subscription_id || resource.id || "");
      const customRef = String(resource.custom_id || resource.custom || "");
      if (!subscriptionId && !customRef) return json({ received: true, ignored: true }, 200, origin);

      const eventId = String(event.id || `${eventType}:${subscriptionId || customRef}:${event.create_time || ""}`);
      const inserted = await env.DB.prepare(
        "INSERT OR IGNORE INTO webhook_events (event_id, event_type, received_at, processed) VALUES (?, ?, ?, 0)"
      ).bind(eventId, eventType, new Date().toISOString()).run();
      if (!inserted.meta?.changes) return json({ received: true, duplicate: true }, 200, origin);

      let row = subscriptionId
        ? await env.DB.prepare("SELECT * FROM subscriptions WHERE paypal_subscription_id=?").bind(subscriptionId).first()
        : null;
      if (!row && customRef) {
        row = await env.DB.prepare("SELECT * FROM subscriptions WHERE reference_id=?").bind(customRef).first();
      }
      if (!row) {
        await env.DB.prepare("UPDATE webhook_events SET processed=1, outcome='ignored_unknown_sub' WHERE event_id=?").bind(eventId).run();
        return json({ received: true, ignored: true }, 200, origin);
      }

      const now = new Date();
      const nowStr = now.toISOString();
      const interval = PLANS[row.plan]?.interval_count || 0;
      const billedTotal = String(resource.amount?.total || resource.amount?.value || resource.billing_info?.last_payment?.amount?.value || "");
      const billedCurrency = String(resource.amount?.currency || resource.amount?.currency_code || resource.billing_info?.last_payment?.amount?.currency_code || "");
      let txStatus = null;

      if (eventType === "BILLING.SUBSCRIPTION.ACTIVATED") {
        const nextBilling = resource.billing_info?.next_billing_time;
        const nextEnd = nextBilling && Number.isFinite(Date.parse(nextBilling))
          ? new Date(nextBilling).toISOString()
          : (row.current_period_end && Date.parse(row.current_period_end) > now.getTime()
            ? row.current_period_end
            : (interval ? addMonths(now, interval).toISOString() : null));
        await env.DB.prepare(
          "UPDATE subscriptions SET status='ACTIVE', current_period_end=COALESCE(?, current_period_end), paypal_subscription_id=COALESCE(paypal_subscription_id, ?), billed_amount=COALESCE(NULLIF(?,''), billed_amount), billed_currency=COALESCE(NULLIF(?,''), billed_currency), updated_at=? WHERE reference_id=?"
        ).bind(nextEnd, subscriptionId || null, billedTotal, billedCurrency, nowStr, row.reference_id).run();
        txStatus = "ACTIVATED";
      } else if (eventType === "PAYMENT.SALE.COMPLETED" || eventType === "PAYMENT.CAPTURE.COMPLETED") {
        const prior = row.current_period_end && Date.parse(row.current_period_end) > now.getTime() ? new Date(row.current_period_end) : now;
        const end = interval ? addMonths(prior, interval).toISOString() : row.current_period_end;
        await env.DB.prepare(
          "UPDATE subscriptions SET status='ACTIVE', current_period_end=?, billed_amount=COALESCE(NULLIF(?,''), billed_amount), billed_currency=COALESCE(NULLIF(?,''), billed_currency), updated_at=? WHERE reference_id=?"
        ).bind(end, billedTotal, billedCurrency, nowStr, row.reference_id).run();
        txStatus = "COMPLETED";
      } else if (eventType === "PAYMENT.SALE.DENIED" || eventType === "BILLING.SUBSCRIPTION.PAYMENT.FAILED" || eventType === "BILLING.SUBSCRIPTION.SUSPENDED") {
        await env.DB.prepare("UPDATE subscriptions SET status='PAST_DUE', updated_at=? WHERE reference_id=?").bind(nowStr, row.reference_id).run();
        txStatus = eventType === "BILLING.SUBSCRIPTION.SUSPENDED" ? "SUSPENDED" : "DENIED";
      } else if (eventType === "PAYMENT.SALE.REFUNDED" || eventType === "PAYMENT.SALE.REVERSED") {
        await env.DB.prepare("UPDATE subscriptions SET status='REFUNDED', current_period_end=?, updated_at=? WHERE reference_id=?").bind(nowStr, nowStr, row.reference_id).run();
        txStatus = eventType === "PAYMENT.SALE.REFUNDED" ? "REFUNDED" : "REVERSED";
      } else if (eventType === "BILLING.SUBSCRIPTION.CANCELLED") {
        await env.DB.prepare("UPDATE subscriptions SET status='CANCELLED', updated_at=? WHERE reference_id=?").bind(nowStr, row.reference_id).run();
        txStatus = "CANCELLED";
      } else if (eventType === "BILLING.SUBSCRIPTION.EXPIRED") {
        await env.DB.prepare("UPDATE subscriptions SET status='EXPIRED', current_period_end=?, updated_at=? WHERE reference_id=?").bind(nowStr, nowStr, row.reference_id).run();
        txStatus = "CANCELLED";
      }

      if (txStatus) {
        await env.DB.prepare(`INSERT OR IGNORE INTO transactions
          (id, reference_id, user_id, customer_email, paypal_transaction_id, paypal_subscription_id, event_type, plan, amount, currency, status, raw_summary, created_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
          .bind(
            crypto.randomUUID(), row.reference_id, row.user_id || null, row.customer_email,
            String(resource.id || eventId), row.paypal_subscription_id || subscriptionId,
            eventType, row.plan, billedTotal || String(row.amount), billedCurrency || "IDR",
            txStatus, JSON.stringify({ eventId, eventType }), nowStr
          ).run();
      }
      await env.DB.prepare("UPDATE webhook_events SET processed=1, outcome='processed' WHERE event_id=?").bind(eventId).run();
      return json({ received: true, processed: true }, 200, origin);
    }

    if (url.pathname === "/api/status" && req.method === "GET") {
      const reference = String(url.searchParams.get("reference") || "");
      if (!reference || reference.length > 80 || !env.DB) return json({ active: false }, 400, origin);
      const row = await env.DB.prepare(
        "SELECT status, current_period_end, plan, billed_amount, billed_currency FROM subscriptions WHERE reference_id=?"
      ).bind(reference).first();
      const expires = row?.current_period_end ? Date.parse(row.current_period_end) : 0;
      const active = !!row && ["ACTIVE", "PAST_DUE", "CANCELLED"].includes(row.status) && expires > Date.now();
      return json({
        active,
        status: row?.status || "NOT_FOUND",
        expiresAt: expires ? new Date(expires).toISOString() : null,
        plan: row?.plan || null,
        billedAmount: row?.billed_amount || null,
        billedCurrency: row?.billed_currency || null
      }, 200, origin);
    }

    return json({ error: "Not found." }, 404, origin);
  }
};
