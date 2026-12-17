(() => {
  const CONSENT_KEY = 'sip_cookie_consent';
  const DISMISS_ANN_KEY = 'sip_dismissed_announcements';

  const API_BASE = (() => {
    const raw = typeof window.SWIFT_INVOICE_API === 'string' ? window.SWIFT_INVOICE_API.trim() : '';
    return raw.replace(/\/+$/, '');
  })();

  let currentUser = null;
  let currentConfig = {
    paypalConfigured: false,
    paypalMode: 'sandbox',
    ads: { enabled: false, clientId: '', slotTop: '', slotBottom: '', requireConsent: true },
    disabledTemplates: [],
    announcements: [],
    plans: null,
  };
  let readyPromise = null;
  const listeners = new Set();

  let toastWrapEl = null;
  let navEl = null;
  let authSlotEl = null;
  let drawerBackdropEl = null;
  let drawerEl = null;
  let authBackdropEl = null;
  let authMode = 'login';
  let resetTokenFromUrl = '';
  let adsScriptInjected = false;

  const NAV_ITEMS = [
    { href: 'index.html', label: 'Generator', match: ['/', '/index.html'] },
    { href: 'features.html', label: 'Features', match: ['/features.html'] },
    { href: 'pricing.html', label: 'Pricing', match: ['/pricing.html'] },
    { href: 'guides.html', label: 'Guides', match: ['/guides.html'] },
    { href: 'dashboard.html', label: 'Dashboard', match: ['/dashboard.html'] },
  ];

  function esc(value) {
    return String(value ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function safeHref(raw) {
    const val = String(raw || '').trim();
    if (!val) return '';
    if (val.startsWith('/') && !val.startsWith('//')) return val;
    if (/^[a-z0-9][a-z0-9._/-]*(?:\?[^\s#]*)?(?:#[^\s]*)?$/i.test(val) && !val.includes(':')) return val;
    try {
      const u = new URL(val);
      if (u.protocol === 'https:' || u.protocol === 'http:') return u.href;
    } catch {
      return '';
    }
    return '';
  }

  function formatDate(iso) {
    if (!iso) return '—';
    const ts = Date.parse(iso);
    if (!Number.isFinite(ts)) return String(iso);
    try {
      return new Intl.DateTimeFormat('id-ID', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
      }).format(new Date(ts));
    } catch {
      return new Date(ts).toISOString().slice(0, 10);
    }
  }

  function formatMoney(amount, currency = 'USD') {
    const num = Number(amount || 0);
    const code = String(currency || 'USD').toUpperCase().replace(/[^A-Z]/g, '').slice(0, 3) || 'USD';
    try {
      return new Intl.NumberFormat(code === 'IDR' ? 'id-ID' : 'en-US', {
        style: 'currency',
        currency: code,
        maximumFractionDigits: code === 'IDR' || code === 'JPY' || code === 'KRW' ? 0 : 2,
      }).format(Number.isFinite(num) ? num : 0);
    } catch {
      return `${code} ${(Number.isFinite(num) ? num : 0).toFixed(2)}`;
    }
  }

  function ensureToastWrap() {
    if (!toastWrapEl || !document.body.contains(toastWrapEl)) {
      toastWrapEl = document.createElement('div');
      toastWrapEl.className = 'saas-toast-wrap';
      toastWrapEl.setAttribute('aria-live', 'polite');
      toastWrapEl.setAttribute('aria-atomic', 'false');
      document.body.appendChild(toastWrapEl);
    }
    return toastWrapEl;
  }

  function toast(message, type = 'info', duration = 3600) {
    if (!message || !document.body) return;
    const wrap = ensureToastWrap();
    const el = document.createElement('div');
    const safeType = ['success', 'error', 'warning', 'info'].includes(type) ? type : 'info';
    el.className = `saas-toast ${safeType}`;
    el.setAttribute('role', safeType === 'error' ? 'alert' : 'status');
    el.textContent = String(message);
    wrap.appendChild(el);
    window.setTimeout(() => {
      el.style.opacity = '0';
      el.style.transition = 'opacity 0.2s ease';
      window.setTimeout(() => el.remove(), 220);
    }, Math.max(1200, Number(duration) || 3600));
  }

  function confirmDialog(message, confirmLabel = 'Lanjutkan', danger = false) {
    return new Promise((resolve) => {
      const backdrop = document.createElement('div');
      backdrop.className = 'saas-modal-backdrop open';
      backdrop.innerHTML = `
        <div class="saas-modal" role="alertdialog" aria-modal="true" style="max-width:390px">
          <div class="saas-modal-head">
            <h2>Konfirmasi</h2>
            <button type="button" class="saas-modal-close" aria-label="Tutup">×</button>
          </div>
          <div class="saas-modal-body">
            <p class="saas-confirm-msg" style="margin:0 0 20px;font-size:14px;color:#334155;line-height:1.5"></p>
            <div style="display:flex;justify-content:flex-end;gap:8px">
              <button type="button" class="saas-btn saas-btn-outline saas-confirm-cancel">Batal</button>
              <button type="button" class="saas-btn ${danger ? 'saas-btn-danger' : 'saas-btn-primary'} saas-confirm-ok"></button>
            </div>
          </div>
        </div>`;
      backdrop.querySelector('.saas-confirm-msg').textContent = String(message || 'Lanjutkan tindakan ini?');
      backdrop.querySelector('.saas-confirm-ok').textContent = String(confirmLabel || 'Lanjutkan');

      const close = (result) => {
        document.removeEventListener('keydown', onKey);
        backdrop.remove();
        resolve(result);
      };
      const onKey = (e) => {
        if (e.key === 'Escape') close(false);
      };
      backdrop.addEventListener('click', (e) => {
        if (e.target === backdrop) close(false);
      });
      backdrop.querySelector('.saas-modal-close').addEventListener('click', () => close(false));
      backdrop.querySelector('.saas-confirm-cancel').addEventListener('click', () => close(false));
      backdrop.querySelector('.saas-confirm-ok').addEventListener('click', () => close(true));
      document.addEventListener('keydown', onKey);
      document.body.appendChild(backdrop);
      backdrop.querySelector('.saas-confirm-ok').focus();
    });
  }

  async function apiRequest(endpoint, options = {}) {
    const url = /^https?:\/\//i.test(endpoint)
      ? endpoint
      : `${API_BASE}${endpoint.startsWith('/') ? endpoint : `/${endpoint}`}`;
    const method = String(options.method || 'GET').toUpperCase();
    const headers = {
      'X-Requested-With': 'SwiftInvoicePro',
      ...(options.headers || {}),
    };
    let body = options.body;
    if (body !== undefined && body !== null && typeof body === 'object' && !(body instanceof FormData)) {
      headers['Content-Type'] = headers['Content-Type'] || 'application/json';
      body = JSON.stringify(body);
    }

    const res = await fetch(url, {
      method,
      headers,
      body,
      credentials: 'include',
    });

    const contentType = res.headers.get('content-type') || '';
    let data = null;
    if (contentType.includes('application/json')) {
      try {
        data = await res.json();
      } catch {
        data = null;
      }
    } else {
      const text = await res.text().catch(() => '');
      data = text ? { message: text } : null;
    }

    if (!res.ok) {
      const err = new Error(data?.error || data?.message || `Permintaan gagal (HTTP ${res.status}).`);
      err.status = res.status;
      err.code = data?.code || null;
      err.data = data;
      throw err;
    }
    return data ?? {};
  }

  function isPathActive(matches) {
    const p = (window.location.pathname || '/').toLowerCase();
    return matches.some((m) => p === m || p.endsWith(m));
  }

  function getConsent() {
    try {
      const v = localStorage.getItem(CONSENT_KEY);
      return v === 'all' || v === 'essential' ? v : '';
    } catch {
      return '';
    }
  }

  function setConsent(value) {
    try {
      localStorage.setItem(CONSENT_KEY, value);
    } catch {
      // Ignore storage errors in restricted environments
    }
  }

  function getDismissedAnnouncements() {
    try {
      const arr = JSON.parse(sessionStorage.getItem(DISMISS_ANN_KEY) || '[]');
      return new Set(Array.isArray(arr) ? arr : []);
    } catch {
      return new Set();
    }
  }

  function dismissAnnouncement(id) {
    const set = getDismissedAnnouncements();
    set.add(String(id));
    try {
      sessionStorage.setItem(DISMISS_ANN_KEY, JSON.stringify([...set]));
    } catch {
      // Ignore storage errors
    }
  }

  function applyDisabledTemplates(disabledList) {
    const disabled = new Set(Array.isArray(disabledList) ? disabledList.map(String) : []);
    document.querySelectorAll('.template[data-tier="premium"][data-template]').forEach((btn) => {
      const id = btn.dataset.template;
      btn.classList.toggle('is-admin-disabled', disabled.has(id));
    });
  }

  function renderAnnouncements(list) {
    document.querySelectorAll('.saas-announce-wrap').forEach((el) => el.remove());
    if (!Array.isArray(list) || !list.length || !document.body) return;
    const dismissed = getDismissedAnnouncements();
    const visible = list.filter((a) => a && a.id && !dismissed.has(String(a.id)));
    if (!visible.length) return;

    const first = visible[0];
    const wrap = document.createElement('div');
    wrap.className = `saas-announce-wrap saas-announce-${first.type === 'warning' ? 'warning' : (first.type === 'success' ? 'success' : 'info')}`;
    const inner = document.createElement('div');
    inner.className = 'saas-announce';

    const text = document.createElement('div');
    text.className = 'saas-announce-text';
    if (first.title) {
      const strong = document.createElement('strong');
      strong.textContent = `${first.title}: `;
      text.appendChild(strong);
    }
    text.appendChild(document.createTextNode(String(first.message || '')));
    const link = safeHref(first.link_url);
    if (link) {
      text.appendChild(document.createTextNode(' '));
      const a = document.createElement('a');
      a.href = link;
      a.textContent = String(first.link_label || 'Selengkapnya');
      if (/^https?:\/\//i.test(link)) {
        a.target = '_blank';
        a.rel = 'noopener noreferrer';
      }
      text.appendChild(a);
    }

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'saas-announce-close';
    closeBtn.setAttribute('aria-label', 'Tutup pengumuman');
    closeBtn.textContent = '×';
    closeBtn.addEventListener('click', () => {
      dismissAnnouncement(first.id);
      wrap.remove();
    });

    inner.append(text, closeBtn);
    wrap.appendChild(inner);
    document.body.insertBefore(wrap, document.body.firstChild);
  }

  function mountAdSlot(el, clientId, slotId) {
    if (!el || !clientId || !slotId || el.dataset.adsMounted === '1') return;
    el.dataset.adsMounted = '1';
    el.innerHTML = '';
    const ins = document.createElement('ins');
    ins.className = 'adsbygoogle';
    ins.style.display = 'block';
    ins.setAttribute('data-ad-client', clientId);
    ins.setAttribute('data-ad-slot', slotId);
    ins.setAttribute('data-ad-format', 'auto');
    ins.setAttribute('data-full-width-responsive', 'true');
    el.appendChild(ins);
    try {
      (window.adsbygoogle = window.adsbygoogle || []).push({});
    } catch {
      // AdSense script will process once loaded
    }
  }

  function syncAdsAndConsent(user, cfg) {
    const isPrem = Boolean(user?.entitlement?.active);
    document.body.classList.toggle('is-premium', isPrem);

    const ads = cfg?.ads || {};
    if (isPrem) {
      document.querySelector('.saas-consent')?.remove();
      return;
    }

    const consent = getConsent();
    const shouldShowBanner = !consent && (ads?.requireConsent !== false);
    if (shouldShowBanner && !document.querySelector('.saas-consent')) {
      const banner = document.createElement('div');
      banner.className = 'saas-consent';
      banner.setAttribute('role', 'region');
      banner.setAttribute('aria-label', 'Cookie and advertising consent');
      banner.innerHTML = `
        <p>Kami menggunakan cookie esensial untuk sesi akun dan, jika Anda menyetujui, cookie untuk menampilkan iklan resmi Google AdSense bagi pengguna paket Gratis. <a href="privacy.html">Kebijakan Privasi</a>.</p>
        <div class="saas-consent-actions">
          <button type="button" class="saas-btn saas-btn-outline saas-btn-sm" data-consent="essential">Esensial saja</button>
          <button type="button" class="saas-btn saas-btn-primary saas-btn-sm" data-consent="all">Terima semua</button>
        </div>`;
      banner.querySelectorAll('[data-consent]').forEach((btn) => {
        btn.addEventListener('click', () => {
          setConsent(btn.dataset.consent);
          banner.remove();
          syncAdsAndConsent(currentUser, currentConfig);
        });
      });
      document.body.appendChild(banner);
    }

    if (ads?.enabled && ads.clientId && (!ads.requireConsent || consent === 'all')) {
      if (!adsScriptInjected) {
        adsScriptInjected = true;
        const s = document.createElement('script');
        s.async = true;
        s.crossOrigin = 'anonymous';
        s.src = `https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${encodeURIComponent(ads.clientId)}`;
        document.head.appendChild(s);
      }
      mountAdSlot(document.getElementById('adTop'), ads.clientId, ads.slotTop);
      mountAdSlot(document.getElementById('adBottom'), ads.clientId, ads.slotBottom);
    } else {
      document.querySelectorAll('.ad-slot').forEach((el) => {
        if (el.dataset.adsMounted === '1') return;
        const small = el.querySelector('small');
        if (small && !small.dataset.saasKeep) {
          small.textContent = 'Ad space — enable after your AdSense site is approved';
        }
      });
    }
  }

  function openDrawer() {
    if (!drawerEl || !drawerBackdropEl) return;
    drawerBackdropEl.classList.add('open');
    drawerEl.classList.add('open');
  }

  function closeDrawer() {
    if (!drawerEl || !drawerBackdropEl) return;
    drawerBackdropEl.classList.remove('open');
    drawerEl.classList.remove('open');
  }

  function renderDrawer() {
    if (!drawerEl) return;
    drawerEl.innerHTML = '';
    const head = document.createElement('div');
    head.className = 'saas-drawer-head';
    const title = document.createElement('strong');
    title.textContent = 'Swift Invoice Pro';
    title.style.color = '#172554';
    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'saas-modal-close';
    closeBtn.setAttribute('aria-label', 'Tutup menu');
    closeBtn.textContent = '×';
    closeBtn.addEventListener('click', closeDrawer);
    head.append(title, closeBtn);
    drawerEl.appendChild(head);

    NAV_ITEMS.forEach((item) => {
      const a = document.createElement('a');
      a.href = item.href;
      a.textContent = item.label;
      if (isPathActive(item.match)) a.classList.add('is-active');
      a.addEventListener('click', closeDrawer);
      drawerEl.appendChild(a);
    });

    if (currentUser?.role === 'admin') {
      const a = document.createElement('a');
      a.href = 'admin.html';
      a.textContent = 'Admin Panel';
      if (isPathActive(['/admin.html'])) a.classList.add('is-active');
      a.addEventListener('click', closeDrawer);
      drawerEl.appendChild(a);
    }

    if (document.getElementById('exportBtn')) {
      const divider = document.createElement('hr');
      divider.style.cssText = 'border:0;border-top:1px solid #e2e8f0;margin:8px 0';
      drawerEl.appendChild(divider);
      const expBtn = document.createElement('button');
      expBtn.type = 'button';
      expBtn.className = 'saas-btn saas-btn-outline saas-btn-full';
      expBtn.textContent = 'Export data (JSON)';
      expBtn.addEventListener('click', () => {
        closeDrawer();
        document.getElementById('exportBtn')?.click();
      });
      const impBtn = document.createElement('button');
      impBtn.type = 'button';
      impBtn.className = 'saas-btn saas-btn-outline saas-btn-full';
      impBtn.textContent = 'Import data (JSON)';
      impBtn.addEventListener('click', () => {
        closeDrawer();
        document.getElementById('importFile')?.click();
      });
      drawerEl.append(expBtn, impBtn);
    }
  }

  function renderNav() {
    if (!navEl) return;
    navEl.innerHTML = '';
    NAV_ITEMS.forEach((item) => {
      const a = document.createElement('a');
      a.href = item.href;
      a.textContent = item.label;
      if (isPathActive(item.match)) a.classList.add('is-active');
      navEl.appendChild(a);
    });
    if (currentUser?.role === 'admin') {
      const a = document.createElement('a');
      a.href = 'admin.html';
      a.textContent = 'Admin';
      a.className = 'saas-admin-link';
      if (isPathActive(['/admin.html'])) a.classList.add('is-active');
      navEl.appendChild(a);
    }
  }

  function renderAuthSlot() {
    if (!authSlotEl) return;
    authSlotEl.innerHTML = '';

    if (!currentUser) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'saas-btn saas-btn-primary saas-btn-sm';
      btn.id = 'saasLoginBtn';
      btn.textContent = 'Masuk';
      btn.addEventListener('click', () => openModal('login'));
      authSlotEl.appendChild(btn);
      return;
    }

    const trigger = document.createElement('button');
    trigger.type = 'button';
    trigger.className = 'saas-btn saas-btn-outline saas-btn-sm';
    trigger.setAttribute('aria-haspopup', 'menu');
    trigger.setAttribute('aria-expanded', 'false');

    const initials = String(currentUser.displayName || currentUser.email || 'U').trim().charAt(0).toUpperCase() || 'U';
    const avatar = document.createElement('span');
    avatar.className = 'saas-avatar';
    avatar.textContent = initials;
    const lbl = document.createElement('span');
    lbl.className = 'saas-btn-label';
    lbl.textContent = currentUser.displayName || currentUser.email.split('@')[0];
    trigger.append(avatar, lbl);

    const menu = document.createElement('div');
    menu.className = 'saas-user-menu';
    menu.setAttribute('role', 'menu');
    const isPrem = Boolean(currentUser.entitlement?.active);
    menu.innerHTML = `
      <div class="saas-user-menu-head">
        <strong></strong>
        <small></small>
        <div style="margin-top:6px"><span class="saas-tag ${isPrem ? 'saas-tag-pro' : 'saas-tag-free'}">${isPrem ? 'PRO ACTIVE' : 'FREE PLAN'}</span></div>
      </div>
      <a href="dashboard.html">Dashboard &amp; Invoice</a>
      <a href="dashboard.html#profile">Profil &amp; Pengaturan</a>
      <a href="pricing.html">${isPrem ? 'Status Langganan' : 'Upgrade ke Pro'}</a>
      ${currentUser.role === 'admin' ? '<a href="admin.html">Admin Panel</a>' : ''}
      <button type="button" class="danger saas-logout-btn">Keluar</button>`;
    menu.querySelector('.saas-user-menu-head strong').textContent = currentUser.displayName || 'Akun Saya';
    menu.querySelector('.saas-user-menu-head small').textContent = currentUser.email;
    menu.querySelector('.saas-logout-btn').addEventListener('click', async () => {
      menu.classList.remove('open');
      await logout();
    });

    trigger.addEventListener('click', (e) => {
      e.stopPropagation();
      const willOpen = !menu.classList.contains('open');
      menu.classList.toggle('open', willOpen);
      trigger.setAttribute('aria-expanded', willOpen ? 'true' : 'false');
    });

    document.addEventListener('click', (e) => {
      if (!authSlotEl.contains(e.target)) {
        menu.classList.remove('open');
        trigger.setAttribute('aria-expanded', 'false');
      }
    });

    authSlotEl.append(trigger, menu);
  }

  function enhanceTopbar() {
    const header = document.querySelector('header.topbar');
    if (!header || header.classList.contains('saas-topbar-enhanced')) return;
    header.classList.add('saas-topbar-enhanced');

    navEl = document.createElement('nav');
    navEl.className = 'saas-nav';
    navEl.setAttribute('aria-label', 'Navigasi utama');

    let controls = header.querySelector('.top-controls');
    if (!controls) {
      controls = document.createElement('div');
      controls.className = 'top-controls';
      header.appendChild(controls);
    }

    header.insertBefore(navEl, controls);

    authSlotEl = document.createElement('div');
    authSlotEl.className = 'saas-auth-slot';
    controls.appendChild(authSlotEl);

    const toggle = document.createElement('button');
    toggle.type = 'button';
    toggle.className = 'saas-menu-toggle';
    toggle.setAttribute('aria-label', 'Buka menu navigasi');
    toggle.textContent = '☰';
    toggle.addEventListener('click', openDrawer);
    controls.appendChild(toggle);

    drawerBackdropEl = document.createElement('div');
    drawerBackdropEl.className = 'saas-drawer-backdrop';
    drawerBackdropEl.addEventListener('click', closeDrawer);
    drawerEl = document.createElement('aside');
    drawerEl.className = 'saas-drawer';
    drawerEl.setAttribute('aria-label', 'Menu navigasi seluler');
    document.body.append(drawerBackdropEl, drawerEl);

    renderNav();
    renderAuthSlot();
    renderDrawer();
  }

  function setAuthAlert(message = '', type = 'error') {
    const box = authBackdropEl?.querySelector('#saasAuthAlert');
    if (!box) return;
    if (!message) {
      box.className = 'saas-alert';
      box.textContent = '';
      return;
    }
    box.className = `saas-alert show saas-alert-${type}`;
    box.textContent = String(message);
  }

  function switchAuthMode(mode) {
    authMode = ['login', 'register', 'forgot', 'reset'].includes(mode) ? mode : 'login';
    if (!authBackdropEl) return;
    setAuthAlert('');
    const titleEl = authBackdropEl.querySelector('#saasAuthTitle');
    const tabsEl = authBackdropEl.querySelector('.saas-tabs');
    const isMain = authMode === 'login' || authMode === 'register';
    tabsEl.style.display = isMain ? 'flex' : 'none';

    authBackdropEl.querySelectorAll('.saas-tab').forEach((t) => {
      t.classList.toggle('active', t.dataset.mode === authMode);
    });

    authBackdropEl.querySelectorAll('[data-auth-form]').forEach((f) => {
      f.style.display = f.dataset.authForm === authMode ? 'block' : 'none';
    });

    if (authMode === 'login') titleEl.textContent = 'Masuk ke Akun';
    else if (authMode === 'register') titleEl.textContent = 'Buat Akun Baru';
    else if (authMode === 'forgot') titleEl.textContent = 'Lupa Password';
    else if (authMode === 'reset') titleEl.textContent = 'Atur Password Baru';

    if (authMode === 'reset' && resetTokenFromUrl) {
      const tokInput = authBackdropEl.querySelector('#saasResetToken');
      if (tokInput) tokInput.value = resetTokenFromUrl;
    }
  }

  function ensureAuthModal() {
    if (authBackdropEl && document.body.contains(authBackdropEl)) return;
    authBackdropEl = document.createElement('div');
    authBackdropEl.className = 'saas-modal-backdrop';
    authBackdropEl.id = 'saasAuthBackdrop';
    authBackdropEl.innerHTML = `
      <div class="saas-modal" role="dialog" aria-modal="true" aria-labelledby="saasAuthTitle">
        <div class="saas-modal-head">
          <h2 id="saasAuthTitle">Masuk ke Akun</h2>
          <button type="button" class="saas-modal-close" aria-label="Tutup">×</button>
        </div>
        <div class="saas-modal-body">
          <div class="saas-tabs">
            <button type="button" class="saas-tab active" data-mode="login">Masuk</button>
            <button type="button" class="saas-tab" data-mode="register">Daftar</button>
          </div>
          <div class="saas-alert" id="saasAuthAlert" role="alert"></div>

          <form data-auth-form="login" id="saasLoginForm">
            <div class="saas-field">
              <label for="saasLoginEmail">Email</label>
              <input id="saasLoginEmail" type="email" required maxlength="254" autocomplete="email" placeholder="nama@bisnis.com">
            </div>
            <div class="saas-field">
              <label for="saasLoginPass">Password</label>
              <input id="saasLoginPass" type="password" required maxlength="128" autocomplete="current-password" placeholder="Masukkan password">
            </div>
            <button type="submit" class="saas-btn saas-btn-primary saas-btn-full">Masuk</button>
            <div class="saas-modal-foot">
              <button type="button" class="saas-link-btn" data-switch="forgot">Lupa password?</button>
              <button type="button" class="saas-link-btn" data-switch="register">Belum punya akun?</button>
            </div>
          </form>

          <form data-auth-form="register" id="saasRegisterForm" style="display:none">
            <div class="saas-field">
              <label for="saasRegName">Nama Lengkap / Bisnis</label>
              <input id="saasRegName" type="text" required maxlength="120" autocomplete="name" placeholder="Nama Anda atau usaha">
            </div>
            <div class="saas-field">
              <label for="saasRegEmail">Email</label>
              <input id="saasRegEmail" type="email" required maxlength="254" autocomplete="email" placeholder="nama@bisnis.com">
            </div>
            <div class="saas-field">
              <label for="saasRegPass">Password (min. 8 karakter)</label>
              <input id="saasRegPass" type="password" required minlength="8" maxlength="128" autocomplete="new-password" placeholder="Minimal 8 karakter">
            </div>
            <button type="submit" class="saas-btn saas-btn-primary saas-btn-full">Buat Akun Gratis</button>
            <div class="saas-modal-foot">
              <span>Termasuk 10 invoice cloud gratis.</span>
              <button type="button" class="saas-link-btn" data-switch="login">Sudah punya akun?</button>
            </div>
          </form>

          <form data-auth-form="forgot" id="saasForgotForm" style="display:none">
            <p style="margin:0 0 14px;font-size:13px;color:#475569;line-height:1.5">Masukkan email akun Anda. Jika terdaftar dan email server (SMTP) aktif, kami akan mengirimkan tautan reset password.</p>
            <div class="saas-field">
              <label for="saasForgotEmail">Email</label>
              <input id="saasForgotEmail" type="email" required maxlength="254" autocomplete="email" placeholder="nama@bisnis.com">
            </div>
            <button type="submit" class="saas-btn saas-btn-primary saas-btn-full">Kirim Tautan Reset</button>
            <div class="saas-modal-foot">
              <button type="button" class="saas-link-btn" data-switch="login">← Kembali masuk</button>
              <button type="button" class="saas-link-btn" data-switch="reset">Sudah punya token?</button>
            </div>
          </form>

          <form data-auth-form="reset" id="saasResetForm" style="display:none">
            <div class="saas-field">
              <label for="saasResetToken">Token Reset</label>
              <input id="saasResetToken" type="text" required maxlength="200" placeholder="Tempel token dari email">
            </div>
            <div class="saas-field">
              <label for="saasResetPass">Password Baru (min. 8 karakter)</label>
              <input id="saasResetPass" type="password" required minlength="8" maxlength="128" autocomplete="new-password" placeholder="Password baru">
            </div>
            <button type="submit" class="saas-btn saas-btn-primary saas-btn-full">Simpan Password Baru</button>
            <div class="saas-modal-foot">
              <button type="button" class="saas-link-btn" data-switch="login">← Kembali masuk</button>
            </div>
          </form>
        </div>
      </div>`;

    authBackdropEl.addEventListener('click', (e) => {
      if (e.target === authBackdropEl) closeModal();
    });
    authBackdropEl.querySelector('.saas-modal-close').addEventListener('click', closeModal);
    authBackdropEl.querySelectorAll('.saas-tab').forEach((btn) => {
      btn.addEventListener('click', () => switchAuthMode(btn.dataset.mode));
    });
    authBackdropEl.querySelectorAll('[data-switch]').forEach((btn) => {
      btn.addEventListener('click', () => switchAuthMode(btn.dataset.switch));
    });

    authBackdropEl.querySelector('#saasLoginForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      setAuthAlert('');
      const submitBtn = e.target.querySelector('button[type="submit"]');
      submitBtn.disabled = true;
      try {
        await apiRequest('/api/auth/login', {
          method: 'POST',
          body: {
            email: authBackdropEl.querySelector('#saasLoginEmail').value.trim(),
            password: authBackdropEl.querySelector('#saasLoginPass').value,
          },
        });
        await refresh();
        closeModal();
        toast('Berhasil masuk ke akun.', 'success');
      } catch (err) {
        setAuthAlert(err.message || 'Gagal masuk.', 'error');
      } finally {
        submitBtn.disabled = false;
      }
    });

    authBackdropEl.querySelector('#saasRegisterForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      setAuthAlert('');
      const submitBtn = e.target.querySelector('button[type="submit"]');
      submitBtn.disabled = true;
      try {
        await apiRequest('/api/auth/register', {
          method: 'POST',
          body: {
            displayName: authBackdropEl.querySelector('#saasRegName').value.trim(),
            email: authBackdropEl.querySelector('#saasRegEmail').value.trim(),
            password: authBackdropEl.querySelector('#saasRegPass').value,
          },
        });
        await refresh();
        closeModal();
        toast('Akun berhasil dibuat. Sinkronisasi cloud aktif.', 'success');
      } catch (err) {
        setAuthAlert(err.message || 'Gagal mendaftar.', 'error');
      } finally {
        submitBtn.disabled = false;
      }
    });

    authBackdropEl.querySelector('#saasForgotForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      setAuthAlert('');
      const submitBtn = e.target.querySelector('button[type="submit"]');
      submitBtn.disabled = true;
      try {
        const res = await apiRequest('/api/auth/forgot-password', {
          method: 'POST',
          body: { email: authBackdropEl.querySelector('#saasForgotEmail').value.trim() },
        });
        setAuthAlert(res.message || 'Permintaan reset password diproses.', 'info');
      } catch (err) {
        setAuthAlert(err.message || 'Gagal memproses permintaan.', 'error');
      } finally {
        submitBtn.disabled = false;
      }
    });

    authBackdropEl.querySelector('#saasResetForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      setAuthAlert('');
      const submitBtn = e.target.querySelector('button[type="submit"]');
      submitBtn.disabled = true;
      try {
        const res = await apiRequest('/api/auth/reset-password', {
          method: 'POST',
          body: {
            token: authBackdropEl.querySelector('#saasResetToken').value.trim(),
            newPassword: authBackdropEl.querySelector('#saasResetPass').value,
          },
        });
        switchAuthMode('login');
        setAuthAlert(res.message || 'Password berhasil diperbarui.', 'success');
        if (resetTokenFromUrl) {
          resetTokenFromUrl = '';
          window.history.replaceState({}, '', window.location.pathname);
        }
      } catch (err) {
        setAuthAlert(err.message || 'Gagal memperbarui password.', 'error');
      } finally {
        submitBtn.disabled = false;
      }
    });

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && authBackdropEl?.classList.contains('open')) {
        closeModal();
      }
    });

    document.body.appendChild(authBackdropEl);
  }

  function openModal(mode = 'login') {
    ensureAuthModal();
    switchAuthMode(mode);
    authBackdropEl.classList.add('open');
    window.setTimeout(() => {
      const firstInput = authBackdropEl.querySelector(`[data-auth-form="${authMode}"] input`);
      firstInput?.focus();
    }, 30);
  }

  function closeModal() {
    authBackdropEl?.classList.remove('open');
    setAuthAlert('');
  }

  function notifyListeners() {
    listeners.forEach((fn) => {
      try {
        fn(currentUser, currentConfig);
      } catch {
        // Isolate subscriber errors
      }
    });
  }

  async function refresh() {
    try {
      const data = await apiRequest('/api/public-config');
      currentConfig = {
        paypalConfigured: Boolean(data.paypalConfigured),
        paypalMode: data.paypalMode || 'sandbox',
        ads: data.ads || currentConfig.ads,
        disabledTemplates: Array.isArray(data.disabledTemplates) ? data.disabledTemplates : [],
        announcements: Array.isArray(data.announcements) ? data.announcements : [],
        plans: data.plans || null,
      };
      currentUser = data.user || null;
    } catch {
      // Keep previous safe defaults if backend is unreachable (e.g., static hosting)
    }

    if (document.body) {
      applyDisabledTemplates(currentConfig.disabledTemplates);
      renderAnnouncements(currentConfig.announcements);
      syncAdsAndConsent(currentUser, currentConfig);
      renderNav();
      renderAuthSlot();
      renderDrawer();
    }
    notifyListeners();
    return { user: currentUser, config: currentConfig };
  }

  async function logout() {
    try {
      await apiRequest('/api/auth/logout', { method: 'POST' });
    } catch {
      // Proceed to clear client state even if session was already gone
    }
    await refresh();
    toast('Anda telah keluar.', 'info');
  }

  function ready() {
    if (!readyPromise) {
      readyPromise = refresh();
    }
    return readyPromise;
  }

  function onChange(fn) {
    if (typeof fn !== 'function') return () => {};
    listeners.add(fn);
    return () => listeners.delete(fn);
  }

  window.SwiftAPI = { request: apiRequest };
  window.SwiftUI = { esc, toast, confirm: confirmDialog, formatDate, formatMoney, safeHref };
  window.SwiftAuth = {
    ready,
    refresh,
    getUser: () => currentUser,
    getConfig: () => currentConfig,
    onChange,
    openModal,
    closeModal,
    logout,
  };

  function boot() {
    document.querySelectorAll('#year').forEach((el) => {
      el.textContent = String(new Date().getFullYear());
    });
    enhanceTopbar();
    ready().then(() => {
      const params = new URLSearchParams(window.location.search);
      const tok = params.get('reset_token') || params.get('resetToken');
      if (tok) {
        resetTokenFromUrl = tok.trim().slice(0, 200);
        openModal('reset');
      } else if (params.get('auth') === 'login' && !currentUser) {
        openModal('login');
      } else if (params.get('auth') === 'register' && !currentUser) {
        openModal('register');
      }
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
