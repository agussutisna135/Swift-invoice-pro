/* Swift Invoice Pro Premium client. Server verification is authoritative. */
(() => {
  "use strict";
  const API_BASE = String(window.SWIFT_INVOICE_API || "").replace(/\/$/, "");
  const REF_KEY = "swiftInvoiceProSubscriptionReference";
  const status = document.getElementById("premiumStatus");
  let premiumActive = false;
  const message = text => { if (status) status.textContent = text; };
  const hasAccess = () => premiumActive;
  window.SwiftPremium = { hasAccess };
  function paint() {
    document.querySelectorAll("[data-template]").forEach((button, index) => {
      const locked = index >= 5 && !premiumActive;
      button.classList.toggle("is-locked", locked);
      button.setAttribute("aria-label", locked ? `${button.textContent} — Premium locked` : button.textContent);
      button.setAttribute("aria-disabled", locked ? "true" : "false");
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
        message("Premium is active. All 20 Premium templates are unlocked.");
      } else if (result.status === "PENDING") {
        message("Your subscription is awaiting Xendit confirmation. This page will not unlock Premium until confirmation arrives.");
      } else if (result.status === "PAST_DUE") {
        message("Your renewal payment needs attention. Premium remains available until the current paid period ends.");
      } else if (result.status === "INACTIVE" || result.status === "NOT_FOUND") {
        message("No active Premium subscription was found for this reference.");
      }
      return premiumActive;
    } catch { return false; }
  }
  async function subscribe(plan) {
    if (!API_BASE) { message("Premium checkout is not configured. The Cloudflare Worker URL must be set in config.js first."); return; }
    const email = window.prompt("Enter your email for your Premium subscription:");
    if (email === null) return;
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) { message("Please enter a valid email address."); return; }
    const button = document.querySelector(`.premium-buy[data-plan="${plan}"]`);
    if (button) button.disabled = true;
    message("Connecting securely to Xendit…");
    try {
      const response = await fetch(`${API_BASE}/api/subscribe`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ plan, email: email.trim() })
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Unable to start checkout.");
      if (!result.checkout_url || !result.reference) throw new Error("Xendit did not return a valid checkout session.");
      try { localStorage.setItem(REF_KEY, result.reference); } catch {}
      window.location.assign(result.checkout_url);
    } catch (error) {
      message(error.message || "Checkout could not be started. Please try again.");
      if (button) button.disabled = false;
    }
  }
  document.querySelectorAll(".premium-buy").forEach(button => button.addEventListener("click", () => subscribe(button.dataset.plan)));
  document.addEventListener("DOMContentLoaded", async () => {
    const params = new URLSearchParams(location.search);
    const returnedReference = params.get("reference");
    let savedReference = "";
    try { savedReference = localStorage.getItem(REF_KEY) || ""; } catch {}
    if (params.get("subscription") === "success" && returnedReference) {
      message("Checkout completed. Waiting for Xendit to confirm your subscription…");
      await verify(returnedReference);
      // Webhook delivery is asynchronous; recheck briefly without trusting the return URL.
      if (!premiumActive) {
        for (let i = 0; i < 5 && !premiumActive; i++) {
          await new Promise(resolve => setTimeout(resolve, 2500));
          await verify(returnedReference);
        }
      }
      history.replaceState({}, "", location.pathname);
    } else if (params.get("subscription") === "cancelled") {
      message("Checkout was cancelled. No Premium access has been granted.");
      history.replaceState({}, "", location.pathname);
    } else if (savedReference) {
      await verify(savedReference);
    }
    paint();
  });
  paint();
})();
