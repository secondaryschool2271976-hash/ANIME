/* Settings sheet: a gear in the top bar with two ordinary controls. */
(() => {
  'use strict';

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
        <div class="sheet-foot"><span>مكتبة الأنمي · v1</span></div>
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
