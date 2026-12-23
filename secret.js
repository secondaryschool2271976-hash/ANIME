/* Hidden section. The only thing committed is secret.blob.json (salt + iv + AES-GCM ciphertext).
   Nothing here contains a password, a key, or any plaintext catalogue. */
(() => {
  'use strict';
  const BLOB_URL = 'secret.blob.json';
  const TAPS_REQUIRED = 10;
  const ITER = 310000;

  // Media source is configuration, not baked into cards. Switch host by editing this one object.
  const MEDIA = {
    base: '',                                   // e.g. 'https://media.example.workers.dev' when the host is settled
    url(file) {
      if (!file) return '';
      if (file.source === 'drive' && file.drive_id) return 'https://drive.google.com/file/d/' + encodeURIComponent(file.drive_id) + '/preview';
      if (file.key) return (MEDIA.base ? MEDIA.base.replace(/\/$/, '') + '/' : '') + file.key;
      return '';
    },
    poster(item) {
      if (item && item.poster_key) return (MEDIA.base ? MEDIA.base.replace(/\/$/, '') + '/' : '') + item.poster_key;
      return (item && item.poster) || '';
    }
  };

  const b64 = s => { const bin = atob(s); const out = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i); return out; };
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  async function decrypt(blob, password) {
    const enc = new TextEncoder();
    const base = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveKey']);
    const key = await crypto.subtle.deriveKey(
      { name: 'PBKDF2', salt: b64(blob.salt), iterations: blob.iter || ITER, hash: 'SHA-256' },
      base, { name: 'AES-GCM', length: 256 }, false, ['decrypt']);
    // GCM tag is the last 16 bytes of ct; Web Crypto expects it appended, which is what we have.
    const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b64(blob.iv), tagLength: 128 }, key, b64(blob.ct));
    return JSON.parse(new TextDecoder().decode(plain));
  }

  let cachedBlob = null;
  async function loadBlob() {
    if (cachedBlob) return cachedBlob;
    const r = await fetch(BLOB_URL, { cache: 'no-store' });
    if (!r.ok) throw new Error('blob');
    cachedBlob = await r.json();
    return cachedBlob;
  }

  function buildSheet() {
    if (document.getElementById('settingsSheet')) return document.getElementById('settingsSheet');
    const wrap = document.createElement('div');
    wrap.id = 'settingsSheet';
    wrap.className = 'sheet';
    wrap.hidden = true;
    wrap.innerHTML = `
      <div class="sheet-backdrop" data-close="1"></div>
      <div class="sheet-panel" role="dialog" aria-modal="true" aria-label="الإعدادات">
        <div class="sheet-head"><strong>الإعدادات</strong>
          <button class="icon-btn" type="button" data-close="1" aria-label="إغلاق">✕</button></div>
        <div class="sheet-body">
          <a class="sheet-row" href="tools/join-parts.bat" download>أداة دمج الأجزاء</a>
          <button class="sheet-row" type="button" id="clearCache">مسح الذاكرة المؤقتة</button>
        </div>
        <div class="sheet-foot"><span id="secretTap">مكتبة الأنمي · v1</span></div>
        <div id="secretSlot"></div>
      </div>`;
    document.body.appendChild(wrap);
    wrap.addEventListener('click', e => { if (e.target.closest('[data-close]')) wrap.hidden = true; });
    wrap.querySelector('#clearCache').addEventListener('click', async () => {
      try { localStorage.clear(); if (window.caches) { const ks = await caches.keys(); await Promise.all(ks.map(k => caches.delete(k))); } } catch (e) {}
      location.reload();
    });
    return wrap;
  }

  function openSettings() {
    const sheet = buildSheet();
    sheet.hidden = false;
    armTaps(sheet);
  }

  function armTaps(sheet) {
    const target = sheet.querySelector('#secretTap');
    if (!target || target.dataset.armed) return;
    target.dataset.armed = '1';
    let taps = 0, timer = null;
    target.addEventListener('click', () => {
      taps++;
      clearTimeout(timer);
      timer = setTimeout(() => { taps = 0; }, 1500);
      if (taps >= TAPS_REQUIRED) { taps = 0; showPassword(sheet); }
    });
  }

  function showPassword(sheet) {
    const slot = sheet.querySelector('#secretSlot');
    if (!slot || slot.dataset.open) return;
    slot.dataset.open = '1';
    slot.innerHTML = `
      <div class="sheet-body secret-form">
        <label for="secretPw">كلمة المرور</label>
        <input id="secretPw" type="password" autocomplete="off" spellcheck="false" inputmode="text">
        <button class="btn btn-primary" type="button" id="secretGo">فتح</button>
        <p id="secretMsg" class="secret-msg" role="status"></p>
      </div>`;
    const input = slot.querySelector('#secretPw');
    const go = slot.querySelector('#secretGo');
    const msg = slot.querySelector('#secretMsg');
    const attempt = async () => {
      const pw = input.value;
      if (!pw) return;
      go.disabled = true; msg.textContent = '…';
      try {
        const blob = await loadBlob();
        const data = await decrypt(blob, pw);
        msg.textContent = '';
        input.value = '';
        render(data, sheet);
      } catch (err) {
        msg.textContent = 'كلمة المرور غير صحيحة';
        input.value = '';
        input.focus();
      } finally { go.disabled = false; }
    };
    go.addEventListener('click', attempt);
    input.addEventListener('keydown', e => { if (e.key === 'Enter') attempt(); });
    input.focus();
  }

  function render(data, sheet) {
    const items = Array.isArray(data && data.anime) ? data.anime : [];
    let view = document.getElementById('secretView');
    if (!view) {
      view = document.createElement('section');
      view.id = 'secretView';
      view.className = 'view secret-view';
      document.getElementById('main').appendChild(view);
    }
    view.innerHTML = `
      <div class="section-head view-head"><h2 class="section-title">المكتبة الخاصة</h2>
        <span class="section-count">${items.length}</span></div>
      <div class="grid">${items.map(a => `
        <article class="card secret-card">
          <div class="card-poster"><img src="${esc(MEDIA.poster(a))}" alt="" loading="lazy"></div>
          <div class="card-body"><strong>${esc(a.title)}</strong></div>
        </article>`).join('')}</div>`;
    sheet.hidden = true;
    document.querySelectorAll('.view').forEach(v => { if (v.id !== 'secretView') v.hidden = true; });
    view.hidden = false;
    if (location.hash !== '#/secret') history.replaceState(null, '', '#/secret');
  }

  function mount() {
    const bar = document.querySelector('.topbar-inner');
    if (!bar || document.getElementById('settingsBtn')) return;
    const btn = document.createElement('button');
    btn.id = 'settingsBtn';
    btn.className = 'icon-btn';
    btn.type = 'button';
    btn.setAttribute('aria-label', 'الإعدادات');
    btn.title = 'الإعدادات';
    btn.innerHTML = '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.7"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.9-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.9.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.9 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.9l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.9.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.9-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.9V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/></svg>';
    btn.addEventListener('click', openSettings);
    bar.appendChild(btn);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount);
  else mount();
})();
