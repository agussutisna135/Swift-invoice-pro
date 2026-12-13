/* Swift Invoice Pro Premium client. Subscription state is verified by the server. */
(() => {
  "use strict";
  const API_BASE = String(window.SWIFT_INVOICE_API || "").replace(/\/$/, "");
  const REF_KEY = "swiftInvoiceProSubscriptionReference";
  const status = document.getElementById("premiumStatus");
  let premiumActive = false;
  let lastMessageKey = "";
  const msg = key => window.SwiftI18n?.t(key === "locked" ? "premiumLocked" : `premiumStatus${key[0].toUpperCase()}${key.slice(1)}`) || key;
  const message = key => { lastMessageKey = key; if (status) status.textContent = msg(key); };
  const hasAccess = () => premiumActive;
  window.SwiftPremium = { hasAccess };

  function paint() {
    const isIndonesian = (window.SwiftI18n?.lang?.() || document.documentElement.lang || "en").startsWith("id");
    document.querySelectorAll(".template-card[data-template]").forEach(button => {
      const premium = button.dataset.tier === "premium";
      const locked = premium && !premiumActive;
      button.classList.toggle("is-locked", locked);
      button.classList.toggle("is-unlocked", premium && premiumActive);
      let badge = button.querySelector(":scope > .template-tier-badge");
      if (!badge) {
        badge = document.createElement("span");
        badge.className = "template-tier-badge";
        button.appendChild(badge);
      }
      badge.className = `template-tier-badge ${premium ? "tier-premium" : "tier-free"}`;
      badge.textContent = premium ? (isIndonesian ? "✦ PREMIUM" : "✦ PREMIUM") : (isIndonesian ? "✓ GRATIS" : "✓ FREE");
      let lock = button.querySelector(":scope > .template-lock-mark");
      if (premium && !lock) {
        lock = document.createElement("span");
        lock.className = "template-lock-mark";
        lock.setAttribute("aria-hidden", "true");
        lock.innerHTML = '<span class="lock-icon">🔒</span><span class="lock-text">PREMIUM</span>';
        button.appendChild(lock);
      }
      if (lock) lock.hidden = !locked;
      button.setAttribute("aria-disabled", locked ? "true" : "false");
      button.setAttribute("aria-label", locked ? `${button.textContent} — ${msg("locked")}` : button.textContent);
    });
  }

  async function verify(reference) {
    if (!API_BASE || !reference) return false;
    try {
      const response = await fetch(`${API_BASE}/api/status?reference=${encodeURIComponent(reference)}`, { cache: "no-store" });
      if (!response.ok) return false;
      const result = await response.json();
      premiumActive = result.active === true;
      paint();
      if (premiumActive) {
        try { localStorage.setItem(REF_KEY, reference); } catch {}
        message("active");
      } else if (result.status === "PENDING") message("pending");
      else if (result.status === "PAST_DUE") message("past");
      else if (result.status === "INACTIVE" || result.status === "NOT_FOUND") message("inactive");
      return premiumActive;
    } catch { return false; }
  }

  async function subscribe(plan) {
    if (!API_BASE) { message("config"); return; }
    const emailInput = document.getElementById("premiumEmail");
    const email = String(emailInput?.value || "").trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 50) {
      message("invalid"); emailInput?.focus(); return;
    }
    const button = document.querySelector(`.premium-buy[data-plan="${plan}"]`);
    if (button) button.disabled = true;
    message("connecting");
    try {
      const locale = window.SwiftI18n?.lang?.() || document.documentElement.lang || "en";
      const response = await fetch(`${API_BASE}/api/subscribe`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ plan, email, locale })
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "checkout");
      if (!result.checkout_url || !result.reference) throw new Error("checkout");
      try { localStorage.setItem(REF_KEY, result.reference); } catch {}
      window.location.assign(result.checkout_url);
    } catch (error) {
      console.error("Swift Invoice Pro checkout error:", error);
      message("failed");
      if (button) button.disabled = false;
    }
  }

  document.querySelectorAll(".premium-buy").forEach(button => button.addEventListener("click", () => subscribe(button.dataset.plan)));
  document.getElementById("language")?.addEventListener("change", () => {
    paint();
    if (lastMessageKey) message(lastMessageKey);
  });

  document.addEventListener("DOMContentLoaded", async () => {
    const params = new URLSearchParams(location.search);
    const returnedReference = params.get("reference");
    let savedReference = "";
    try { savedReference = localStorage.getItem(REF_KEY) || ""; } catch {}
    if (params.get("subscription") === "success" && returnedReference) {
      message("awaiting");
      await verify(returnedReference);
      // The return URL never grants access; only a verified webhook-backed status does.
      if (!premiumActive) {
        for (let i = 0; i < 5 && !premiumActive; i++) {
          await new Promise(resolve => setTimeout(resolve, 2500));
          await verify(returnedReference);
        }
      }
      history.replaceState({}, "", location.pathname);
    } else if (params.get("subscription") === "cancelled") {
      message("cancelled");
      history.replaceState({}, "", location.pathname);
    } else if (savedReference) {
      await verify(savedReference);
    }
    paint();
  });
  paint();
})();
