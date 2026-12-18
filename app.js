'use strict';

/* =============================================================
   مكتبة الأنمي — app.js
   موقع ثابت بالكامل: يقرأ catalogue.json ويعرض الحلقات من درايف.
   لا يحتاج أي تعديل في الكود عند إضافة أنمي أو حلقات جديدة.
   ============================================================= */

const CATALOGUE_URL = 'catalogue.json';

/* ---------- روابط درايف ---------- */
const drivePreview  = id => 'https://drive.google.com/file/d/' + encodeURIComponent(id) + '/preview';
const driveView     = id => 'https://drive.google.com/file/d/' + encodeURIComponent(id) + '/view';
const driveDownload = id => 'https://drive.google.com/uc?export=download&id=' + encodeURIComponent(id);
const driveThumb    = id => 'https://drive.google.com/thumbnail?id=' + encodeURIComponent(id) + '&sz=w800';

/* صيغ يفتحها مشغّل درايف في المتصفح عادةً */
const PLAYABLE_EXT = new Set(['mp4', 'm4v', 'webm', 'mov', 'ogv', 'ogg', '3gp', 'f4v']);
/* صيغ معروفة بأن مشغّل درايف يرفضها (MKV الأشهر عندنا) */
const UNPLAYABLE_EXT = new Set(['mkv', 'avi', 'wmv', 'flv', 'ts', 'm2ts', 'mpg', 'mpeg', 'rmvb', 'rm', 'vob', 'divx', 'asf']);

const KEY_PROGRESS = 'anime-library:progress:v1';
const KEY_QUALITY  = 'anime-library:quality:v1';

/* ---------- أدوات صغيرة ---------- */
const $ = sel => document.querySelector(sel);

const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => (
  { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
));

const store = {
  get(key, fallback) {
    try { const raw = localStorage.getItem(key); return raw ? JSON.parse(raw) : fallback; }
    catch (e) { return fallback; }
  },
  set(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) { /* الوضع الخاص */ }
  }
};

function extOf(name) {
  const m = String(name || '').toLowerCase().match(/\.([a-z0-9]{1,5})$/);
  return m ? m[1] : '';
}

function fmtSize(bytes) {
  const n = Number(bytes) || 0;
  if (!n) return '';
  const units = ['بايت', 'ك.ب', 'م.ب', 'ج.ب', 'ت.ب'];
  let i = 0, v = n;
  while (v >= 1024 && i < units.length - 1) { v /= 1024; i++; }
  return (v >= 10 ? Math.round(v) : v.toFixed(1).replace(/\.0$/, '')) + ' ' + units[i];
}

/* جمع عربي سليم: حلقة واحدة / حلقتان / ٣ حلقات / ١١ حلقة */
function epLabel(n) {
  if (n === 1) return 'حلقة واحدة';
  if (n === 2) return 'حلقتان';
  if (n >= 3 && n <= 10) return n + ' حلقات';
  return n + ' حلقة';
}
function titleLabel(n) {
  if (n === 1) return 'عنوان واحد';
  if (n === 2) return 'عنوانان';
  if (n >= 3 && n <= 10) return n + ' عناوين';
  return n + ' عنوان';
}
function seasonLabel(n) {
  if (n === 1) return 'موسم واحد';
  if (n === 2) return 'موسمان';
  if (n >= 3 && n <= 10) return n + ' مواسم';
  return n + ' موسم';
}

const MONTHS = ['يناير','فبراير','مارس','أبريل','مايو','يونيو','يوليو','أغسطس','سبتمبر','أكتوبر','نوفمبر','ديسمبر'];
function fmtDate(iso) {
  const m = String(iso || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return String(iso || '');
  const mi = Number(m[2]) - 1;
  return Number(m[3]) + ' ' + (MONTHS[mi] || m[2]) + ' ' + m[1];
}

/* بحث عربي: تجاهل التشكيل واختلاف الألف/الياء/التاء المربوطة و"ال" التعريف */
function norm(s) {
  return String(s || '')
    .toLowerCase()
    .replace(/[\u064B-\u0652\u0670\u0640]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/[ؤئ]/g, 'ء')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/(^|\s)ال/g, '$1');
}

/* ---------- حالة الموقع ---------- */
const state = {
  catalogue: null,
  loadError: null,
  query: '',
  route: { name: 'grid' },
  fileIdx: 0,
  playing: false,
  forcePlay: false,
  progress: store.get(KEY_PROGRESS, {}),
  qualityPref: store.get(KEY_QUALITY, null)
};

/* ---------- تطبيع الكتالوج ---------- */
function looksLikeUrl(value) {
  return /^(https?:\/\/|data:|\/|\.\/|\.\.\/)/i.test(String(value || '').trim());
}
function posterUrl(value) {
  const v = String(value || '').trim();
  if (!v) return '';
  return looksLikeUrl(v) ? v : driveThumb(v);
}
function slug(title) {
  return norm(title).replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '') || 'anime';
}

function normalizeCatalogue(raw) {
  const anime = (Array.isArray(raw && raw.anime) ? raw.anime : []).map((a, index) => {
    const seasons = (Array.isArray(a.seasons) ? a.seasons : []).map((s, si) => {
      const episodes = (Array.isArray(s.episodes) ? s.episodes : []).map(e => {
        const files = (Array.isArray(e.files) ? e.files : [])
          .filter(f => f && typeof f === 'object')
          .map(f => {
            const name = String(f.name || '');
            const ext = extOf(name);
            const quality = String(f.quality || '').trim();
            const driveId = String(f.drive_id || '').trim();
            return {
              quality,
              drive_id: driveId,
              name,
              size: Number(f.size) || 0,
              ext,
              rank: parseInt(quality, 10) || (Number(f.size) || 0) / 1e9,
              blocked: UNPLAYABLE_EXT.has(ext)
            };
          })
          .sort((x, y) => y.rank - x.rank);
        return { number: Number(e.number) || 0, files };
      }).sort((x, y) => x.number - y.number);

      return {
        name: String(s.name || ('الموسم ' + (si + 1))),
        episodes,
        index: si
      };
    });

    const totalEpisodes = seasons.reduce((sum, s) => sum + s.episodes.length, 0);
    const availableEpisodes = seasons.reduce(
      (sum, s) => sum + s.episodes.filter(e => e.files.some(f => f.drive_id)).length, 0);

    return {
      index,
      title: String(a.title || ('أنمي ' + (index + 1))),
      alt: Array.isArray(a.alt) ? a.alt.map(String) : (a.alt ? [String(a.alt)] : []),
      poster: posterUrl(a.poster),
      seasons,
      totalEpisodes,
      availableEpisodes,
      key: slug(a.title)
    };
  });

  return { updated: raw && raw.updated ? String(raw.updated) : '', anime };
}

/* ---------- اختيار أفضل جودة ---------- */
function bestFileIndex(files) {
  const available = files.map((f, i) => ({ f, i })).filter(x => x.f.drive_id);
  if (!available.length) return -1;
  if (state.qualityPref) {
    const match = available.find(x => x.f.quality === state.qualityPref);
    if (match) return match.i;
  }
  available.sort((a, b) => b.f.rank - a.f.rank);
  return available[0].i;
}

/* ---------- قراءة الرابط ---------- */
function parseHash() {
  const parts = location.hash.replace(/^#\/?/, '').split('/').filter(Boolean);
  const route = { name: 'grid', animeIdx: null, seasonIdx: 0, epNumber: null };
  if (parts[0] === 'a' && parts[1] != null && !isNaN(Number(parts[1]))) {
    route.name = 'anime';
    route.animeIdx = Number(parts[1]);
    if (parts[2] === 's' && parts[3] != null && !isNaN(Number(parts[3]))) route.seasonIdx = Number(parts[3]);
    if (parts[4] === 'e' && parts[5] != null && !isNaN(Number(parts[5]))) route.epNumber = Number(parts[5]);
  }
  return route;
}

function go(hash) {
  if (location.hash === hash) render();
  else location.hash = hash;
}

/* ---------- الشبكة ---------- */
function filteredAnime() {
  const q = norm(state.query);
  const list = state.catalogue.anime;
  if (!q) return list;
  return list.filter(a =>
    norm(a.title).includes(q) || a.alt.some(t => norm(t).includes(q))
  );
}

function cardHTML(a) {
  const initial = (a.title.trim()[0] || '؟');
  const progress = state.progress[a.key];
  const resumeBadge = progress
    ? `<span class="resume">وصلت ${esc(String(progress.episode))}</span>` : '';
  const poster = a.poster
    ? `<img src="${esc(a.poster)}" alt="" loading="lazy" decoding="async"
         onerror="this.parentNode.classList.add('noimg')">`
    : '';
  return `
    <button class="card" type="button" data-i="${a.index}" aria-label="${esc(a.title)}">
      <span class="poster${a.poster ? '' : ' noimg'}" data-letter="${esc(initial)}">
        ${poster}
        <span class="badge">${esc(epLabel(a.totalEpisodes))}</span>
        ${resumeBadge}
      </span>
      <span class="card-title">${esc(a.title)}</span>
    </button>`;
}

function renderGrid() {
  const grid = $('#grid');
  const list = filteredAnime();
  grid.innerHTML = list.map(cardHTML).join('');
  $('#gridEmpty').hidden = list.length > 0;
  $('#resultCount').textContent = list.length === state.catalogue.anime.length
    ? titleLabel(state.catalogue.anime.length)
    : list.length + ' نتيجة';
}

/* ---------- صفحة الأنمي ---------- */
function renderAnime(a, route) {
  const seasonIdx = Math.min(Math.max(route.seasonIdx || 0, 0), a.seasons.length - 1);
  const season = a.seasons[seasonIdx];
  const multi = a.seasons.length > 1;
  const progress = state.progress[a.key];
  const available = season.episodes.filter(e => e.files.some(f => f.drive_id)).length;

  const seasonsHTML = multi ? `
    <div class="picker-label">المواسم</div>
    <div class="seasons" role="tablist" aria-label="المواسم">
      ${a.seasons.map(s => `
        <button class="season${s.index === seasonIdx ? ' is-active' : ''}" type="button"
                role="tab" aria-selected="${s.index === seasonIdx}" data-season="${s.index}">
          ${esc(s.name)} <em>${s.episodes.length}</em>
        </button>`).join('')}
    </div>` : '';

  const episodesHTML = season.episodes.map(e => {
    const hasSource = e.files.some(f => f.drive_id);
    const current = route.epNumber != null && e.number === route.epNumber;
    const seen = progress && progress.season === seasonIdx && progress.episode === e.number;
    const classes = ['ep', current ? 'is-current' : '', hasSource ? '' : 'soon']
      .filter(Boolean).join(' ');
    return `<button class="${classes}" type="button" data-ep="${e.number}"
              ${hasSource ? '' : 'disabled'}
              aria-label="الحلقة ${esc(String(e.number))}${hasSource ? '' : ' — غير متوفرة بعد'}">
              ${esc(String(e.number))}${seen && !current ? '<span class="seen-dot"></span>' : ''}
            </button>`;
  }).join('');

  const resumeHTML = progress ? `
    <div class="resume-row">
      <span>آخر حلقة شاهدتها: <strong>${esc(String(progress.episode))}</strong> — ${esc(a.seasons[progress.season] ? a.seasons[progress.season].name : '')}</span>
      <button class="btn btn-primary" type="button" data-resume="1">كمّل من هنا</button>
    </div>` : '';

  $('#viewAnime').innerHTML = `
    <button class="back" type="button" data-back="1">
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg>
      كل الأنمي
    </button>

    <div class="anime-head">
      <span class="poster${a.poster ? '' : ' noimg'}" data-letter="${esc(a.title.trim()[0] || '؟')}">
        ${a.poster ? `<img src="${esc(a.poster)}" alt="" onerror="this.parentNode.classList.add('noimg')">` : ''}
      </span>
      <div>
        <h2 class="anime-title">${esc(a.title)}</h2>
        ${a.alt.length ? `<div class="anime-alt">${esc(a.alt[0])}</div>` : ''}
        <div class="meta">
          <span>${esc(seasonLabel(a.seasons.length))}</span>
          <span>${esc(epLabel(a.totalEpisodes))}</span>
          ${a.availableEpisodes !== a.totalEpisodes
            ? `<span>${a.availableEpisodes} متاح للمشاهدة</span>` : ''}
        </div>
        ${resumeHTML}
      </div>
    </div>

    <div class="picker">
      ${seasonsHTML}
      <div class="episodes-wrap">
        <div class="episodes-head">
          <h3>${esc(season.name)}</h3>
          <span>${available} من ${season.episodes.length} متاح</span>
        </div>
        <div class="episodes">${episodesHTML}</div>
      </div>
    </div>`;
}

/* ---------- المشغل ---------- */
function currentContext() {
  const route = state.route;
  if (route.name !== 'anime' || !state.catalogue) return null;
  const anime = state.catalogue.anime[route.animeIdx];
  if (!anime) return null;
  const seasonIdx = Math.min(Math.max(route.seasonIdx || 0, 0), anime.seasons.length - 1);
  const season = anime.seasons[seasonIdx];
  const epIndex = season.episodes.findIndex(e => e.number === route.epNumber);
  if (epIndex < 0) return null;
  return { anime, season, seasonIdx, episode: season.episodes[epIndex], epIndex };
}

function openPlayer() {
  const ctx = currentContext();
  if (!ctx) return;
  const chosen = bestFileIndex(ctx.episode.files);
  state.fileIdx = chosen >= 0 ? chosen : 0;
  state.playing = false;
  state.forcePlay = false;
  renderPlayer();
  $('#player').hidden = false;
  document.body.style.overflow = 'hidden';
}

function closePlayer() {
  $('#player').hidden = true;
  document.body.style.overflow = '';
  state.playing = false;
  state.forcePlay = false;
}

function renderPlayer() {
  const ctx = currentContext();
  if (!ctx) { closePlayer(); return; }
  const { anime, season, seasonIdx, episode, epIndex } = ctx;

  const files = episode.files;
  const file = files[state.fileIdx] || null;
  const hasSource = files.some(f => f.drive_id);

  $('#playerTitle').textContent = anime.title;
  $('#playerSub').textContent = season.name + ' · الحلقة ' + episode.number +
    (file && file.name ? ' · ' + file.name : '');

  /* --- المسرح --- */
  const stage = $('#stage');

  if (!hasSource || !file) {
    stage.innerHTML = `
      <div class="stage-warn">
        <div class="warn-inner">
          <span class="warn-icon">!</span>
          <h3>الحلقة غير متوفرة بعد</h3>
          <p>لم يُرفع ملف هذه الحلقة إلى المكتبة. ستظهر هنا تلقائيًا بمجرد إضافتها في <code>catalogue.json</code>.</p>
        </div>
      </div>`;
  } else if (file.blocked && !state.forcePlay) {
    const downloads = files.filter(f => f.drive_id).map(f => `
      <a class="btn${f === file ? ' btn-primary' : ''}" href="${esc(driveDownload(f.drive_id))}"
         target="_blank" rel="noopener">
        تحميل ${esc(f.quality || 'الملف')}${f.size ? ' · ' + esc(fmtSize(f.size)) : ''}
      </a>`).join('');
    stage.innerHTML = `
      <div class="stage-warn">
        <div class="warn-inner">
          <span class="warn-icon">!</span>
          <h3>مشغّل درايف لا يشغّل ملفات ${esc(file.ext.toUpperCase())}</h3>
          <p>هذه الحلقة بصيغة <strong>${esc(file.ext.toUpperCase())}</strong>، وجوجل درايف لا يعرضها داخل المتصفح.
             نزّل الملف وشغّله على جهازك، أو جرّب التشغيل على أي حال.</p>
          <div class="warn-actions">
            ${downloads}
            <button class="btn" type="button" data-force="1">جرّب التشغيل</button>
          </div>
        </div>
      </div>`;
  } else if (state.playing || state.forcePlay) {
    stage.innerHTML = `
      <iframe src="${esc(drivePreview(file.drive_id))}"
              allow="autoplay; encrypted-media; fullscreen; picture-in-picture"
              allowfullscreen referrerpolicy="no-referrer"
              title="${esc(anime.title + ' — الحلقة ' + episode.number)}"></iframe>`;
  } else {
    const bg = anime.poster ? `style="background-image:url('${esc(anime.poster)}')"` : '';
    stage.innerHTML = `
      <div class="stage-idle">
        <div class="bg" ${bg}></div>
        <div class="veil"></div>
        <div class="stage-inner">
          <button class="play-btn" type="button" data-play="1" aria-label="تشغيل الحلقة">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5.5v13l11-6.5z"/></svg>
          </button>
          <div class="stage-caption">تشغيل الحلقة ${esc(String(episode.number))} من جوجل درايف${file.quality ? ' · ' + esc(file.quality) : ''}</div>
        </div>
      </div>`;
  }

  /* --- الجودات --- */
  $('#qualities').innerHTML = files.length
    ? files.map((f, i) => `
        <button class="q${i === state.fileIdx ? ' is-active' : ''}" type="button" data-file="${i}"
                ${f.drive_id ? '' : 'disabled'}>
          ${esc(f.quality || 'ملف')}${f.size ? ` <small>${esc(fmtSize(f.size))}</small>` : ''}
          ${f.drive_id ? '' : ' <small>غير متوفر</small>'}
        </button>`).join('')
    : '';

  /* --- أزرار التحميل والتنقل --- */
  const dl = $('#dlBtn');
  if (file && file.drive_id) {
    dl.href = driveDownload(file.drive_id);
    dl.textContent = 'تحميل ' + (file.quality || 'الملف');
    dl.hidden = false;
  } else {
    dl.hidden = true;
  }

  const prev = season.episodes[epIndex - 1];
  const next = season.episodes[epIndex + 1];
  $('#prevEp').disabled = !prev;
  $('#nextEp').disabled = !next;
  $('#prevEp').dataset.ep = prev ? prev.number : '';
  $('#nextEp').dataset.ep = next ? next.number : '';
}

/* ---------- التنقل ---------- */
function episodeHash(animeIdx, seasonIdx, epNumber) {
  return '#/a/' + animeIdx + '/s/' + seasonIdx + '/e/' + epNumber;
}

function rememberProgress(anime, seasonIdx, epNumber) {
  state.progress[anime.key] = { season: seasonIdx, episode: epNumber, at: Date.now() };
  store.set(KEY_PROGRESS, state.progress);
}

/* ---------- الرسم الكامل ---------- */
function render() {
  if (!state.catalogue) return;

  const route = parseHash();
  if (route.name === 'anime' && !state.catalogue.anime[route.animeIdx]) {
    location.replace('#/');
    return;
  }

  const wasAnime = state.route.name === 'anime';
  state.route = route;

  const viewGrid = $('#viewGrid');
  const viewAnime = $('#viewAnime');

  if (route.name === 'grid') {
    viewGrid.hidden = false;
    viewAnime.hidden = true;
    renderGrid();
    document.title = 'مكتبة الأنمي';
    closePlayer();
    window.scrollTo(0, 0);
    return;
  }

  const anime = state.catalogue.anime[route.animeIdx];
  viewGrid.hidden = true;
  viewAnime.hidden = false;
  renderAnime(anime, route);
  document.title = anime.title + ' — مكتبة الأنمي';
  if (!wasAnime) window.scrollTo(0, 0);

  if (route.epNumber != null) {
    const ctx = currentContext();
    if (ctx) {
      const sameEpisode = !$('#player').hidden && state.lastKey === anime.key + ':' + route.seasonIdx + ':' + route.epNumber;
      state.lastKey = anime.key + ':' + route.seasonIdx + ':' + route.epNumber;
      if (sameEpisode) { renderPlayer(); }
      else {
        openPlayer();
        rememberProgress(anime, ctx.seasonIdx, route.epNumber);
        renderAnime(anime, route);
      }
    } else {
      closePlayer();
    }
  } else {
    closePlayer();
  }
}

/* ---------- الأحداث ---------- */
function wireEvents() {
  /* بحث */
  const search = $('#search');
  search.addEventListener('input', () => {
    state.query = search.value;
    $('#searchClear').hidden = !search.value;
    renderGrid();
  });
  $('#searchClear').addEventListener('click', () => {
    search.value = ''; state.query = ''; $('#searchClear').hidden = true;
    renderGrid(); search.focus();
  });

  /* ضغط على كارت */
  $('#grid').addEventListener('click', e => {
    const card = e.target.closest('.card');
    if (!card) return;
    go('#/a/' + card.dataset.i);
  });

  /* صفحة الأنمي */
  $('#viewAnime').addEventListener('click', e => {
    const route = state.route;

    if (e.target.closest('[data-back]')) { go('#/'); return; }

    const seasonBtn = e.target.closest('.season');
    if (seasonBtn) { go('#/a/' + route.animeIdx + '/s/' + seasonBtn.dataset.season); return; }

    const epBtn = e.target.closest('.ep');
    if (epBtn && !epBtn.disabled) {
      go(episodeHash(route.animeIdx, route.seasonIdx || 0, epBtn.dataset.ep));
      return;
    }

    const resumeBtn = e.target.closest('[data-resume]');
    if (resumeBtn) {
      const anime = state.catalogue.anime[route.animeIdx];
      const p = state.progress[anime.key];
      if (p) go(episodeHash(route.animeIdx, p.season, p.episode));
    }
  });

  /* المشغل */
  $('#player').addEventListener('click', e => {
    if (e.target.closest('[data-close]') || e.target.closest('#playerClose')) { closePlayer(); return; }

    if (e.target.closest('[data-play]')) {
      state.playing = true; state.forcePlay = false; renderPlayer(); return;
    }
    if (e.target.closest('[data-force]')) {
      state.forcePlay = true; renderPlayer(); return;
    }
    const q = e.target.closest('.q');
    if (q && !q.disabled) {
      state.fileIdx = Number(q.dataset.file);
      const file = currentContext().episode.files[state.fileIdx];
      state.qualityPref = file && file.quality ? file.quality : state.qualityPref;
      store.set(KEY_QUALITY, state.qualityPref);
      state.playing = false; state.forcePlay = false;
      renderPlayer();
      return;
    }
    const nav = e.target.closest('#prevEp, #nextEp');
    if (nav && !nav.disabled && nav.dataset.ep) {
      const route = state.route;
      go(episodeHash(route.animeIdx, route.seasonIdx || 0, nav.dataset.ep));
      return;
    }
  });

  /* نسخ رابط الحلقة */
  $('#copyLink').addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(location.href);
      toast('تم نسخ رابط الحلقة');
    } catch (err) {
      toast('انسخ الرابط من شريط العنوان');
    }
  });

  /* مفاتيح */
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && !$('#player').hidden) {
      const route = state.route;
      if (route.name === 'anime') go('#/a/' + route.animeIdx + '/s/' + (route.seasonIdx || 0));
      else closePlayer();
    }
  });

  window.addEventListener('hashchange', render);
}

let toastTimer = null;
function toast(message) {
  const el = $('#toast');
  el.textContent = message;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.hidden = true; }, 2200);
}

/* ---------- تحميل الكتالوج ---------- */
async function load() {
  try {
    const res = await fetch(CATALOGUE_URL, { cache: 'no-store' });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const raw = await res.json();
    state.catalogue = normalizeCatalogue(raw);

    const a = state.catalogue.anime;
    const total = a.reduce((s, x) => s + x.totalEpisodes, 0);
    $('#brandMeta').textContent = titleLabel(a.length) + ' · ' + epLabel(total);
    $('#footUpdated').textContent = state.catalogue.updated
      ? 'آخر تحديث: ' + fmtDate(state.catalogue.updated) : '';

    render();
  } catch (err) {
    state.loadError = err;
    $('#brandMeta').textContent = 'تعذّر تحميل الكتالوج';
    $('#grid').innerHTML = `
      <div class="empty" style="grid-column:1/-1">
        <strong>تعذّر قراءة catalogue.json</strong>
        <p>الموقع يقرأ ملف الكتالوج عبر <code>fetch</code>، وكروم يمنع ذلك عند فتح الملف مباشرة من الجهاز (file://).</p>
        <p>شغّل الموقع من خادم محلي (<code>python3 -m http.server</code>) أو من GitHub Pages.</p>
      </div>`;
  }
}

wireEvents();
load();
