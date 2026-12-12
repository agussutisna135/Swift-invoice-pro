/* Swift Invoice Pro Premium client. Server verification is authoritative. */
(() => {
  "use strict";
  const API_BASE = String(window.SWIFT_INVOICE_API || "").replace(/\/$/, "");
  const REF_KEY = "swiftInvoiceProSubscriptionReference";
  const premiumLocale = () => (document.getElementById("language")?.value || "en");
  const premiumMessages = {
    id: {active:"Premium aktif. Semua 20 template Premium telah terbuka.",pending:"Langganan Anda sedang menunggu konfirmasi Xendit. Akses Premium belum dibuka sampai konfirmasi diterima.",past:"Pembayaran perpanjangan perlu diperiksa. Premium tetap tersedia hingga masa berbayar saat ini berakhir.",inactive:"Tidak ditemukan langganan Premium yang aktif untuk referensi ini.",config:"Pembayaran Premium belum dikonfigurasi. URL Cloudflare Worker harus diatur terlebih dahulu di config.js.",email:"Masukkan email untuk langganan Premium:",invalid:"Masukkan alamat email yang valid.",connecting:"Menghubungkan ke Xendit dengan aman…",failed:"Pembayaran tidak dapat dimulai. Silakan coba lagi.",awaiting:"Pembayaran selesai. Menunggu konfirmasi langganan dari Xendit…",cancelled:"Pembayaran dibatalkan. Akses Premium tidak diberikan."},
    en: {active:msg("active"),pending:"Your subscription is awaiting Xendit confirmation. Premium will remain locked until confirmation arrives.",past:msg("past"),inactive:msg("inactive"),config:"Premium checkout is not configured. Set the Cloudflare Worker URL in config.js first.",email:msg("email"),invalid:msg("invalid"),connecting:msg("connecting"),failed:msg("failed"),awaiting:msg("awaiting"),cancelled:msg("cancelled")}
  };
  const msg = key => (premiumMessages[premiumLocale()] || premiumMessages.en)[key] || premiumMessages.en[key];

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
        message(msg("active"));
      } else if (result.status === "PENDING") {
        message(msg("pending"));
      } else if (result.status === "PAST_DUE") {
        message(msg("past"));
      } else if (result.status === "INACTIVE" || result.status === "NOT_FOUND") {
        message(msg("inactive"));
      }
      return premiumActive;
    } catch { return false; }
  }
  async function subscribe(plan) {
    if (!API_BASE) { message(msg("config")); return; }
    const email = window.prompt(msg("email"));
    if (email === null) return;
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) { message(msg("invalid")); return; }
    const button = document.querySelector(`.premium-buy[data-plan="${plan}"]`);
    if (button) button.disabled = true;
    message(msg("connecting"));
    try {
      const response = await fetch(`${API_BASE}/api/subscribe`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ plan, email: email.trim() })
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || msg("failed"));
      if (!result.checkout_url || !result.reference) throw new Error("Xendit did not return a valid checkout session.");
      try { localStorage.setItem(REF_KEY, result.reference); } catch {}
      window.location.assign(result.checkout_url);
    } catch (error) {
      message(error.message || msg("failed"));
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
      message(msg("awaiting"));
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
      message(msg("cancelled"));
      history.replaceState({}, "", location.pathname);
    } else if (savedReference) {
      await verify(savedReference);
    }
    paint();
  });
  paint();
})();
