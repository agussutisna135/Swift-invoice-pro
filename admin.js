(() => {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const PREMIUM_TPL_LIST = [
    ['corporate', '1. Modern Business'], ['copper', '2. Elegant Corporate'], ['mono', '3. Minimalist Clean'],
    ['rose', '4. Creative Design'], ['cobalt', '5. Professional Blue'], ['elegant', '6. Luxury Gold'],
    ['sidebar', '7. Modern Sidebar'], ['editorial', '8. Gradient Style'], ['letterhead', '9. Classic Elegant'],
    ['asymmetric', '10. Corporate Modern'], ['midnight', '11. Stylish Dark'], ['emerald', '12. Fresh Green'],
    ['violet', '13. Bold Design'], ['sand', '14. Geometric Style'], ['banner', '15. Business Executive'],
    ['centered', '16. Soft Pastel'], ['columns', '17. Simple Modern'], ['stacked', '18. Two Column'],
    ['bottom', '19. Magazine Style'], ['compact', '20. Creative Minimal'],
  ];

  function showAlert(id, msg, type = 'error') {
    const el = $(id);
    if (!msg) { el.className = 'saas-alert'; el.textContent = ''; return; }
    el.className = `saas-alert show saas-alert-${type}`;
    el.textContent = msg;
  }

  function switchTab(name) {
    document.querySelectorAll('.saas-subnav button[data-tab]').forEach((b) => b.classList.toggle('active', b.dataset.tab === name));
    ['overview', 'users', 'transactions', 'plans', 'templates', 'ads', 'announcements', 'messages'].forEach((t) => {
      const el = $(`tab-${t}`);
      if (el) el.style.display = t === name ? 'block' : 'none';
    });
    if (name === 'overview') loadOverview();
    else if (name === 'users') loadUsers();
    else if (name === 'transactions') loadTransactions();
    else if (['plans', 'templates', 'ads', 'announcements'].includes(name)) loadSettings();
    else if (name === 'messages') loadMessagesAndAudit();
  }

  async function checkGate() {
    $('adminSetupBox').style.display = 'none';
    $('adminLoginBox').style.display = 'none';
    $('adminApp').style.display = 'none';
    try {
      const st = await window.SwiftAPI.request('/api/admin/setup-status');
      if (st.isAdmin) {
        const u = window.SwiftAuth.getUser();
        $('adminWho').textContent = `Masuk sebagai ${u?.email || 'admin'} • Akses penuh RBAC`;
        $('adminApp').style.display = 'block';
        await loadOverview();
        return;
      }
      if (st.needsSetup) {
        $('setupEmail').value = st.adminEmailHint || '';
        $('adminSetupBox').style.display = 'block';
        return;
      }
      const u = window.SwiftAuth.getUser();
      if (u && u.role !== 'admin') {
        showAlert('adminLoginAlert', `Akses ditolak: akun ${u.email} tidak memiliki peran admin. Silakan masuk dengan akun admin.`);
      } else {
        showAlert('adminLoginAlert', '');
      }
      $('adminLoginBox').style.display = 'block';
    } catch (err) {
      showAlert('adminLoginAlert', err.message || 'Gagal memeriksa status admin.');
      $('adminLoginBox').style.display = 'block';
    }
  }

  async function loadOverview() {
    try {
      const r = await window.SwiftAPI.request('/api/admin/overview');
      const s = r.stats;
      $('akUsers').textContent = String(s.totalUsers);
      $('akUsersSub').textContent = `${s.suspendedUsers} disuspend • ${s.unreadMessages} pesan baru`;
      $('akPrem').textContent = String(s.premiumUsers);
      $('akFreeSub').textContent = `${s.freeUsers} pengguna gratis`;
      $('akInv').textContent = String(s.totalInvoices);
      $('akTx').textContent = String(s.completedTransactions);
      $('akRevSub').textContent = s.revenueByCurrency?.length
        ? s.revenueByCurrency.map((x) => `${x.currency} ${x.total}`).join(' • ')
        : 'Belum ada pembayaran selesai';

      const meta = $('integrationMeta');
      meta.innerHTML = '';
      const i = r.integrations;
      const items = [
        ['Mode PayPal', i.paypalMode === 'live' ? 'LIVE (Produksi)' : 'SANDBOX (Uji coba)'],
        ['Kredensial PayPal', i.paypalConfigured ? 'Terkonfigurasi' : 'Belum diisi'],
        ['Webhook PayPal', i.webhookConfigured ? 'Terkonfigurasi' : 'Belum diisi'],
        ['Google AdSense', i.adsConfigured ? 'Publisher ID terisi' : 'Belum diisi'],
        ['SMTP Email Reset', i.smtpConfigured ? 'Terkonfigurasi' : 'Belum diisi'],
      ];
      for (const [k, v] of items) {
        const row = document.createElement('div');
        row.className = 'saas-meta-row';
        const sk = document.createElement('span'); sk.textContent = k;
        const sv = document.createElement('strong'); sv.textContent = v;
        row.append(sk, sv);
        meta.appendChild(row);
      }

      const tbody = $('recentUsersBody');
      tbody.innerHTML = '';
      for (const u of r.recentUsers || []) {
        const tr = document.createElement('tr');
        const td1 = document.createElement('td'); td1.textContent = u.email;
        const td2 = document.createElement('td'); td2.textContent = u.role.toUpperCase();
        const td3 = document.createElement('td');
        const tag = document.createElement('span');
        tag.className = `saas-tag saas-tag-${u.status}`;
        tag.textContent = u.status;
        td3.appendChild(tag);
        tr.append(td1, td2, td3);
        tbody.appendChild(tr);
      }
    } catch (err) { window.SwiftUI.toast(err.message, 'error'); }
  }

  async function loadUsers() {
    const qs = new URLSearchParams();
    if ($('usrSearch').value.trim()) qs.set('q', $('usrSearch').value.trim());
    if ($('usrFilter').value) qs.set('filter', $('usrFilter').value);
    try {
      const r = await window.SwiftAPI.request(`/api/admin/users?${qs.toString()}`);
      const tbody = $('usersBody');
      tbody.innerHTML = '';
      const me = window.SwiftAuth.getUser();
      for (const u of r.users || []) {
        const tr = document.createElement('tr');
        const tdU = document.createElement('td');
        const b = document.createElement('strong'); b.textContent = u.display_name || '—';
        const br = document.createElement('br');
        const sm = document.createElement('small'); sm.style.color = '#64748b'; sm.textContent = u.email;
        tdU.append(b, br, sm);

        const tdRole = document.createElement('td'); tdRole.textContent = u.role.toUpperCase();
        const tdPlan = document.createElement('td');
        const pTag = document.createElement('span');
        pTag.className = `saas-tag ${u.active_plan ? 'saas-tag-pro' : 'saas-tag-free'}`;
        pTag.textContent = u.active_plan ? `PRO (${u.active_plan})` : 'FREE';
        tdPlan.appendChild(pTag);

        const tdInv = document.createElement('td'); tdInv.className = 'num'; tdInv.textContent = String(u.invoice_count || 0);
        const tdSt = document.createElement('td');
        const sTag = document.createElement('span'); sTag.className = `saas-tag saas-tag-${u.status}`; sTag.textContent = u.status;
        tdSt.appendChild(sTag);

        const tdAct = document.createElement('td');
        const wrap = document.createElement('div'); wrap.className = 'actions';
        if (u.id !== me?.id) {
          const btn = document.createElement('button');
          btn.type = 'button';
          const isSusp = u.status === 'suspended';
          btn.className = `saas-btn saas-btn-sm ${isSusp ? 'saas-btn-outline' : 'saas-btn-danger'}`;
          btn.textContent = isSusp ? 'Aktifkan' : 'Suspend';
          btn.addEventListener('click', async () => {
            const ok = await window.SwiftUI.confirm(`${isSusp ? 'Aktifkan kembali' : 'Suspend'} akun ${u.email}?`, isSusp ? 'Aktifkan' : 'Suspend', !isSusp);
            if (!ok) return;
            try {
              await window.SwiftAPI.request(`/api/admin/users/${encodeURIComponent(u.id)}/status`, {
                method: 'PATCH',
                body: { status: isSusp ? 'active' : 'suspended' },
              });
              window.SwiftUI.toast('Status pengguna diperbarui.', 'success');
              loadUsers();
            } catch (err) { window.SwiftUI.toast(err.message, 'error'); }
          });
          wrap.appendChild(btn);
        }
        tdAct.appendChild(wrap);
        tr.append(tdU, tdRole, tdPlan, tdInv, tdSt, tdAct);
        tbody.appendChild(tr);
      }
    } catch (err) { window.SwiftUI.toast(err.message, 'error'); }
  }

  async function loadTransactions() {
    try {
      const r = await window.SwiftAPI.request('/api/admin/transactions');
      const sb = $('subsBody'); sb.innerHTML = '';
      $('subsEmpty').style.display = r.subscriptions.length ? 'none' : 'block';
      for (const s of r.subscriptions) {
        const tr = document.createElement('tr');
        [s.reference_id, s.customer_email, s.plan, s.billed_amount ? `${s.billed_currency} ${s.billed_amount}` : `Rp${Number(s.amount).toLocaleString('id-ID')}`].forEach((v) => {
          const td = document.createElement('td'); td.textContent = v || '—'; tr.appendChild(td);
        });
        const tdSt = document.createElement('td');
        const tag = document.createElement('span'); tag.className = `saas-tag saas-tag-${String(s.status).toLowerCase()}`; tag.textContent = s.status;
        tdSt.appendChild(tag); tr.appendChild(tdSt);
        const tdEnd = document.createElement('td'); tdEnd.textContent = window.SwiftUI.formatDate(s.current_period_end); tr.appendChild(tdEnd);
        const tdAct = document.createElement('td');
        const wrap = document.createElement('div'); wrap.className = 'actions';
        if (s.paypal_subscription_id) {
          const btn = document.createElement('button');
          btn.type = 'button'; btn.className = 'saas-btn saas-btn-outline saas-btn-sm'; btn.textContent = 'Sinkron PayPal';
          btn.addEventListener('click', async () => {
            btn.disabled = true;
            try {
              const res = await window.SwiftAPI.request(`/api/admin/subscriptions/${encodeURIComponent(s.reference_id)}/sync`, { method: 'POST' });
              window.SwiftUI.toast(`Status PayPal: ${res.paypalStatus}`, 'success');
              loadTransactions();
            } catch (err) { window.SwiftUI.toast(err.message, 'error'); btn.disabled = false; }
          });
          wrap.appendChild(btn);
        }
        tdAct.appendChild(wrap); tr.appendChild(tdAct);
        sb.appendChild(tr);
      }

      const tb = $('admTxBody'); tb.innerHTML = '';
      $('admTxEmpty').style.display = r.transactions.length ? 'none' : 'block';
      for (const tx of r.transactions) {
        const tr = document.createElement('tr');
        [window.SwiftUI.formatDate(tx.created_at), tx.customer_email, tx.event_type, `${tx.currency} ${tx.amount}`].forEach((v, idx) => {
          const td = document.createElement('td'); if (idx === 3) td.className = 'num'; td.textContent = v; tr.appendChild(td);
        });
        const tdSt = document.createElement('td');
        const tag = document.createElement('span'); tag.className = `saas-tag saas-tag-${String(tx.status).toLowerCase()}`; tag.textContent = tx.status;
        tdSt.appendChild(tag); tr.appendChild(tdSt);
        tb.appendChild(tr);
      }
    } catch (err) { window.SwiftUI.toast(err.message, 'error'); }
  }

  async function loadSettings() {
    try {
      const r = await window.SwiftAPI.request('/api/admin/settings');
      // Plans
      const grid = $('plansGrid'); grid.innerHTML = '';
      ['free', 'monthly', 'yearly'].forEach((key) => {
        const p = r.plans[key] || {};
        const card = document.createElement('div');
        card.className = 'saas-card';
        card.style.padding = '16px';
        card.innerHTML = `
          <h3 style="margin:0 0 12px;font-size:15px;color:#172554">${window.SwiftUI.esc(key.toUpperCase())}</h3>
          <div class="saas-field"><label>Nama Paket</label><input data-plan="${key}" data-k="name" maxlength="60"></div>
          <div class="saas-field"><label>Harga Tampilan (IDR)</label><input type="number" data-plan="${key}" data-k="priceIdr" min="0"></div>
          <div class="saas-field"><label>Label Harga</label><input data-plan="${key}" data-k="priceLabel" maxlength="40"></div>
          <div class="saas-field"><label>Batas Invoice Cloud</label><input type="number" data-plan="${key}" data-k="cloudLimit" min="1"></div>
          <div class="saas-field"><label>Deskripsi</label><textarea rows="2" data-plan="${key}" data-k="description" maxlength="240"></textarea></div>
          ${key !== 'free' ? `<label style="display:flex;align-items:center;gap:8px;font-size:12px"><input type="checkbox" data-plan="${key}" data-k="active" style="width:auto"> Paket aktif</label>` : ''}`;
        card.querySelector('[data-k="name"]').value = p.name || '';
        card.querySelector('[data-k="priceIdr"]').value = p.priceIdr ?? 0;
        card.querySelector('[data-k="priceLabel"]').value = p.priceLabel || '';
        card.querySelector('[data-k="cloudLimit"]').value = p.cloudLimit ?? 10;
        card.querySelector('[data-k="description"]').value = p.description || '';
        const chk = card.querySelector('[data-k="active"]');
        if (chk) chk.checked = p.active !== false;
        grid.appendChild(card);
      });

      // Templates
      const disabled = new Set(r.templates?.disabled || []);
      const tg = $('tplGrid'); tg.innerHTML = '';
      const updateTplCount = () => {
        const active = tg.querySelectorAll('input[data-tpl-id]:checked').length;
        const badge = $('tplActiveCount');
        if (badge) badge.textContent = `${active} / ${PREMIUM_TPL_LIST.length} aktif`;
      };
      for (const [id, label] of PREMIUM_TPL_LIST) {
        const item = document.createElement('label');
        item.className = 'saas-tpl-item';
        const span = document.createElement('span'); span.textContent = label;
        const cb = document.createElement('input'); cb.type = 'checkbox'; cb.dataset.tplId = id; cb.checked = !disabled.has(id);
        cb.addEventListener('change', updateTplCount);
        item.append(span, cb);
        tg.appendChild(item);
      }
      updateTplCount();

      // Ads
      $('adsEnabled').checked = Boolean(r.ads?.enabled);
      $('adsClient').value = r.ads?.clientId || '';
      $('adsSlotTop').value = r.ads?.slotTop || '';
      $('adsSlotBottom').value = r.ads?.slotBottom || '';
      $('adsConsent').checked = r.ads?.requireConsent !== false;

      // Announcements
      const ab = $('annBody'); ab.innerHTML = '';
      $('annEmpty').style.display = r.announcements.length ? 'none' : 'block';
      for (const a of r.announcements) {
        const tr = document.createElement('tr');
        const td1 = document.createElement('td');
        const strong = document.createElement('strong'); strong.textContent = a.title || '(Tanpa judul)';
        const div = document.createElement('div'); div.style.cssText = 'font-size:12px;color:#475569'; div.textContent = a.message;
        td1.append(strong, div);
        const td2 = document.createElement('td'); td2.textContent = a.type;
        const td3 = document.createElement('td');
        const tag = document.createElement('span'); tag.className = `saas-tag ${a.active ? 'saas-tag-active' : 'saas-tag-draft'}`; tag.textContent = a.active ? 'AKTIF' : 'NONAKTIF';
        td3.appendChild(tag);
        const td4 = document.createElement('td');
        const wrap = document.createElement('div'); wrap.className = 'actions';
        const tog = document.createElement('button'); tog.type = 'button'; tog.className = 'saas-btn saas-btn-outline saas-btn-sm'; tog.textContent = a.active ? 'Nonaktifkan' : 'Aktifkan';
        tog.addEventListener('click', async () => {
          await window.SwiftAPI.request(`/api/admin/announcements/${encodeURIComponent(a.id)}`, { method: 'PATCH', body: { active: !a.active } });
          loadSettings();
        });
        const del = document.createElement('button'); del.type = 'button'; del.className = 'saas-btn saas-btn-danger saas-btn-sm'; del.textContent = 'Hapus';
        del.addEventListener('click', async () => {
          await window.SwiftAPI.request(`/api/admin/announcements/${encodeURIComponent(a.id)}`, { method: 'DELETE' });
          loadSettings();
        });
        wrap.append(tog, del); td4.appendChild(wrap);
        tr.append(td1, td2, td3, td4);
        ab.appendChild(tr);
      }
    } catch (err) { window.SwiftUI.toast(err.message, 'error'); }
  }

  async function loadMessagesAndAudit() {
    try {
      const [mr, ar] = await Promise.all([
        window.SwiftAPI.request('/api/admin/messages'),
        window.SwiftAPI.request('/api/admin/audit-logs'),
      ]);
      const mb = $('msgBody'); mb.innerHTML = '';
      $('msgEmpty').style.display = mr.messages.length ? 'none' : 'block';
      for (const m of mr.messages) {
        const tr = document.createElement('tr');
        const td1 = document.createElement('td'); td1.textContent = window.SwiftUI.formatDate(m.created_at);
        const td2 = document.createElement('td');
        const b = document.createElement('strong'); b.textContent = m.name;
        const sm = document.createElement('div'); sm.style.cssText = 'font-size:12px;color:#64748b'; sm.textContent = m.email;
        td2.append(b, sm);
        const td3 = document.createElement('td');
        const sbj = document.createElement('strong'); sbj.textContent = m.subject;
        const p = document.createElement('div'); p.style.cssText = 'font-size:12px;color:#475569;white-space:pre-wrap'; p.textContent = m.message;
        td3.append(sbj, p);
        const td4 = document.createElement('td');
        const sel = document.createElement('select');
        sel.style.cssText = 'width:auto;padding:4px 8px;font-size:12px;border-radius:6px;border:1px solid #cbd5e1';
        ['new', 'read', 'resolved'].forEach((st) => {
          const o = document.createElement('option'); o.value = st; o.textContent = st.toUpperCase(); if (m.status === st) o.selected = true; sel.appendChild(o);
        });
        sel.addEventListener('change', async () => {
          await window.SwiftAPI.request(`/api/admin/messages/${encodeURIComponent(m.id)}`, { method: 'PATCH', body: { status: sel.value } });
          window.SwiftUI.toast('Status pesan diperbarui.', 'success');
        });
        td4.appendChild(sel);
        tr.append(td1, td2, td3, td4);
        mb.appendChild(tr);
      }

      const lb = $('auditBody'); lb.innerHTML = '';
      for (const l of ar.logs || []) {
        const tr = document.createElement('tr');
        [new Date(l.created_at).toLocaleString(), l.actor_email || l.ip_addr || 'system', l.action, l.target_type ? `${l.target_type}:${l.target_id.slice(0, 12)}` : '—'].forEach((v) => {
          const td = document.createElement('td'); td.textContent = v; tr.appendChild(td);
        });
        lb.appendChild(tr);
      }
    } catch (err) { window.SwiftUI.toast(err.message, 'error'); }
  }

  document.addEventListener('DOMContentLoaded', async () => {
    document.querySelectorAll('.saas-subnav button[data-tab]').forEach((b) => b.addEventListener('click', () => switchTab(b.dataset.tab)));
    $('adminRefreshBtn').addEventListener('click', () => {
      const active = document.querySelector('.saas-subnav button.active')?.dataset.tab || 'overview';
      switchTab(active);
    });

    $('adminSetupForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      showAlert('adminSetupAlert', '');
      try {
        await window.SwiftAPI.request('/api/admin/setup', {
          method: 'POST',
          body: { displayName: $('setupName').value, email: $('setupEmail').value, password: $('setupPass').value },
        });
        await window.SwiftAuth.refresh();
        window.SwiftUI.toast('Akun admin berhasil dibuat.', 'success');
        await checkGate();
      } catch (err) { showAlert('adminSetupAlert', err.message); }
    });

    $('adminLoginForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      showAlert('adminLoginAlert', '');
      try {
        await window.SwiftAPI.request('/api/admin/login', {
          method: 'POST',
          body: { email: $('admEmail').value, password: $('admPass').value },
        });
        await window.SwiftAuth.refresh();
        window.SwiftUI.toast('Berhasil masuk ke Admin Panel.', 'success');
        await checkGate();
      } catch (err) { showAlert('adminLoginAlert', err.message); }
    });

    let ut;
    $('usrSearch').addEventListener('input', () => { clearTimeout(ut); ut = setTimeout(loadUsers, 220); });
    $('usrFilter').addEventListener('change', loadUsers);

    $('plansForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const payload = { free: {}, monthly: {}, yearly: {} };
      document.querySelectorAll('#plansGrid [data-plan]').forEach((el) => {
        const p = el.dataset.plan, k = el.dataset.k;
        payload[p][k] = el.type === 'checkbox' ? el.checked : (el.type === 'number' ? Number(el.value) : el.value);
      });
      try {
        await window.SwiftAPI.request('/api/admin/settings/plans', { method: 'PUT', body: payload });
        window.SwiftUI.toast('Pengaturan paket disimpan.', 'success');
      } catch (err) { window.SwiftUI.toast(err.message, 'error'); }
    });

    $('saveTplBtn').addEventListener('click', async () => {
      const disabled = [];
      document.querySelectorAll('#tplGrid input[data-tpl-id]').forEach((cb) => { if (!cb.checked) disabled.push(cb.dataset.tplId); });
      try {
        await window.SwiftAPI.request('/api/admin/settings/templates', { method: 'PUT', body: { disabled } });
        window.SwiftUI.toast('Daftar template aktif disimpan.', 'success');
      } catch (err) { window.SwiftUI.toast(err.message, 'error'); }
    });

    $('enableAllTplBtn')?.addEventListener('click', async () => {
      document.querySelectorAll('#tplGrid input[data-tpl-id]').forEach((cb) => { cb.checked = true; });
      const badge = $('tplActiveCount');
      if (badge) badge.textContent = `${PREMIUM_TPL_LIST.length} / ${PREMIUM_TPL_LIST.length} aktif`;
      try {
        await window.SwiftAPI.request('/api/admin/settings/templates', { method: 'PUT', body: { disabled: [] } });
        window.SwiftUI.toast('Seluruh 20 template Premium telah diaktifkan.', 'success');
      } catch (err) { window.SwiftUI.toast(err.message, 'error'); }
    });

    $('adsForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        await window.SwiftAPI.request('/api/admin/settings/ads', {
          method: 'PUT',
          body: {
            enabled: $('adsEnabled').checked,
            clientId: $('adsClient').value.trim(),
            slotTop: $('adsSlotTop').value.trim(),
            slotBottom: $('adsSlotBottom').value.trim(),
            requireConsent: $('adsConsent').checked,
          },
        });
        window.SwiftUI.toast('Pengaturan Google AdSense disimpan.', 'success');
      } catch (err) { window.SwiftUI.toast(err.message, 'error'); }
    });

    $('annForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        await window.SwiftAPI.request('/api/admin/announcements', {
          method: 'POST',
          body: {
            title: $('annTitle').value,
            type: $('annType').value,
            message: $('annMsg').value,
            linkUrl: $('annLink').value,
            linkLabel: $('annLinkLabel').value,
          },
        });
        $('annForm').reset();
        window.SwiftUI.toast('Pengumuman diterbitkan.', 'success');
        loadSettings();
      } catch (err) { window.SwiftUI.toast(err.message, 'error'); }
    });

    await window.SwiftAuth.ready();
    await checkGate();
  });
})();
