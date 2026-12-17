/* Swift Invoice Pro Premium client. Subscription state is verified strictly by the server. */
(() => {
  "use strict";
  const API_BASE = String(window.SWIFT_INVOICE_API || "").replace(/\/$/, "");
  const REF_KEY = "swiftInvoiceProSubscriptionReference";
  const statusEl = document.getElementById("premiumStatus");
  let premiumActive = false;
  let lastMessageKey = "";

  const msg = (key) =>
    window.SwiftI18n?.t(key === "locked" ? "premiumLocked" : `premiumStatus${key[0].toUpperCase()}${key.slice(1)}`) ||
    ({
      config: "Pembayaran PayPal belum dikonfigurasi oleh pengelola server.",
      invalid: "Masukkan alamat email yang valid.",
      connecting: "Menghubungkan ke halaman pembayaran PayPal…",
      failed: "Checkout tidak dapat dimulai. Silakan coba lagi.",
      active: "Premium aktif. Seluruh 20 template Premium telah terbuka.",
      pending: "Langganan menunggu konfirmasi pembayaran dari PayPal.",
      past: "Pembayaran perpanjangan perlu diperiksa.",
      inactive: "Tidak ditemukan langganan Premium aktif.",
      awaiting: "Checkout selesai. Menunggu konfirmasi webhook PayPal…",
      cancelled: "Pembayaran dibatalkan. Akses Premium belum diberikan.",
      locked: "Template Premium — perlu berlangganan",
    }[key] || key);

  const setStatusText = (text) => {
    if (statusEl) statusEl.textContent = text || "";
  };

  const message = (key) => {
    lastMessageKey = key;
    setStatusText(msg(key));
  };

  const hasAccess = () => premiumActive;

  function setPremiumState(active) {
    const next = Boolean(active);
    const changed = next !== premiumActive;
    premiumActive = next;
    document.body.classList.toggle("is-premium", premiumActive);
    paint();
    if (changed) {
      window.SwiftApp?.rerender?.();
    }
  }

  function paint() {
    document.querySelectorAll('[data-template][data-tier="premium"]').forEach((button) => {
      const locked = !premiumActive;
      button.classList.toggle("is-locked", locked);
      button.setAttribute("aria-disabled", locked ? "true" : "false");
      const title = (button.childNodes[0]?.textContent || button.textContent || "").trim();
      button.setAttribute("aria-label", locked ? `${title} — ${msg("locked")}` : title);
    });
    document.body.classList.toggle("is-premium", premiumActive);
  }

  async function verify(reference) {
    const ref = String(reference || "").trim();
    if (!ref) return false;
    try {
      const response = await fetch(`${API_BASE}/api/status?reference=${encodeURIComponent(ref)}`, {
        cache: "no-store",
        credentials: "include",
      });
      if (!response.ok) return false;
      const result = await response.json();
      setPremiumState(result.active === true);
      if (premiumActive) {
        try { localStorage.setItem(REF_KEY, ref); } catch {}
        message("active");
      } else if (result.status === "PENDING") message("pending");
      else if (result.status === "PAST_DUE") message("past");
      else if (result.status === "INACTIVE" || result.status === "NOT_FOUND") message("inactive");
      return premiumActive;
    } catch {
      return false;
    }
  }

  function applyPublicPlans(cfg) {
    const plans = cfg?.plans;
    if (!plans) return;
    const m = document.getElementById("priceMonthly");
    const y = document.getElementById("priceYearly");
    if (m && plans.monthly?.priceLabel) {
      m.innerHTML = "";
      m.append(document.createTextNode(`${plans.monthly.priceLabel} `));
      const sm = document.createElement("small");
      sm.textContent = plans.monthly.intervalLabel || "/ bulan";
      m.append(sm);
    }
    if (y && plans.yearly?.priceLabel) {
      y.innerHTML = "";
      y.append(document.createTextNode(`${plans.yearly.priceLabel} `));
      const sm = document.createElement("small");
      sm.textContent = plans.yearly.intervalLabel || "/ tahun";
      y.append(sm);
    }
  }

  async function subscribe(plan) {
    const emailInput = document.getElementById("premiumEmail");
    const signedInEmail = window.SwiftAuth?.getUser?.()?.email || "";
    const email = String(emailInput?.value || signedInEmail || "").trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) {
      message("invalid");
      emailInput?.focus();
      return;
    }
    const button = document.querySelector(`.premium-buy[data-plan="${plan}"]`);
    if (button) button.disabled = true;
    message("connecting");
    try {
      const locale = window.SwiftI18n?.lang?.() || document.documentElement.lang || "en";
      const response = await fetch(`${API_BASE}/api/subscribe`, {
        method: "POST",
        credentials: "include",
        headers: {
          "Content-Type": "application/json",
          "X-Requested-With": "SwiftInvoicePro",
        },
        body: JSON.stringify({ plan, email, locale }),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) {
        const err = new Error(result.error || "checkout");
        err.code = result.code || "";
        err.status = response.status;
        throw err;
      }
      if (!result.checkout_url || !result.reference) throw new Error("Tautan checkout PayPal tidak tersedia.");
      try { localStorage.setItem(REF_KEY, result.reference); } catch {}
      window.location.assign(result.checkout_url);
    } catch (error) {
      if (error.code === "PAYPAL_NOT_CONFIGURED" || error.status === 503) {
        lastMessageKey = "config";
        setStatusText(error.message || msg("config"));
        window.SwiftUI?.toast?.(error.message || msg("config"), "warning", 5000);
      } else if (error.message && error.message !== "checkout") {
        lastMessageKey = "";
        setStatusText(error.message);
        window.SwiftUI?.toast?.(error.message, "error", 4500);
      } else {
        message("failed");
      }
      if (button) button.disabled = false;
    }
  }

  window.SwiftPremium = { hasAccess, verify, subscribe, paint };

  document.querySelectorAll(".premium-buy").forEach((button) => {
    button.addEventListener("click", () => subscribe(button.dataset.plan));
  });

  document.getElementById("language")?.addEventListener("change", () => {
    paint();
    if (lastMessageKey) message(lastMessageKey);
  });

  function syncFromAuth(user, cfg) {
    applyPublicPlans(cfg);
    const emailInput = document.getElementById("premiumEmail");
    if (user?.email && emailInput && !emailInput.value) {
      emailInput.value = user.email;
    }
    if (user?.entitlement?.active) {
      setPremiumState(true);
    } else if (user) {
      // Signed-in user has no active server entitlement; only unlock if verified ref matches
      setPremiumState(false);
    }
  }

  document.addEventListener("DOMContentLoaded", async () => {
    window.SwiftAuth?.onChange?.(syncFromAuth);
    if (window.SwiftAuth?.ready) {
      const { user, config } = await window.SwiftAuth.ready();
      syncFromAuth(user, config);
    }

    const params = new URLSearchParams(location.search);
    const returnedReference = params.get("reference");
    let savedReference = "";
    try { savedReference = localStorage.getItem(REF_KEY) || ""; } catch {}

    if (params.get("subscription") === "success" && returnedReference) {
      message("awaiting");
      await verify(returnedReference);
      if (!premiumActive) {
        for (let i = 0; i < 5 && !premiumActive; i++) {
          await new Promise((resolve) => setTimeout(resolve, 2500));
          await verify(returnedReference);
        }
      }
      history.replaceState({}, "", location.pathname);
    } else if (params.get("subscription") === "cancelled") {
      message("cancelled");
      history.replaceState({}, "", location.pathname);
    } else if (savedReference && !premiumActive && !window.SwiftAuth?.getUser?.()) {
      await verify(savedReference);
    }
    paint();
  });

  paint();
})();
