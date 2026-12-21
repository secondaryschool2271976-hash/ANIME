'use strict';

/* =============================================================
   مكتبة الأنمي — app.js
   موقع ثابت بالكامل: يقرأ catalogue.json ويعرض الحلقات من درايف.
   لا يحتاج أي تعديل في الكود عند إضافة أنمي أو حلقات جديدة.
   ============================================================= */

const CATALOGUE_URL = 'catalogue.json';
/* الكتالوج الحيّ في درايف: بيتحدّث من غير أي نشر للموقع */
const CATALOGUE_DRIVE_ID = '1HrCafkSa8hxloNTqvAkFtl5HJhEEvpcI';
const KEY_CATALOGUE = 'anime-library:catalogue:v1';
const REMOTE_TIMEOUT_MS = 12000;

/* ---------- روابط درايف ---------- */
const drivePreview  = id => 'https://drive.google.com/file/d/' + encodeURIComponent(id) + '/preview';
const DRIVE_PROXY  = 'https://anime-stream.abdulrahman-anime.workers.dev/';
const proxied = id => DRIVE_PROXY + '?id=' + encodeURIComponent(id);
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

const ICON = {
  layers: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3.5l8 4-8 4-8-4 8-4z"></path><path d="M4 12.5l8 4 8-4"></path><path d="M4 17l8 4 8-4"></path></svg>',
  play: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5.5v13l11-6.5z"></path></svg>',
  warn: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 8v5"></path><circle cx="12" cy="16.6" r=".9" fill="currentColor" stroke="none"></circle></svg>',
  playSolid: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5.5v13l11-6.5z"></path></svg>'
};

/* ---------- حالة الموقع ---------- */
const state = {
  catalogue: null,
  query: '',
  route: { name: 'grid' },
  trackIdx: 0,
  partIdx: 0,
  playing: false,
  forcePlay: false,
  lastKey: null,
  progress: store.get(KEY_PROGRESS, {}),
  qualityPref: store.get(KEY_QUALITY, null),
  catalogueSig: null,
  pendingCatalogue: null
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

/* الملفات تُجمَّع حسب الجودة: كل جودة مسار (track)، وتكرار الجودة نفسها = أجزاء */
function buildTracks(files) {
  const order = [];
  const map = new Map();
  files.forEach(f => {
    const key = f.quality || 'الملف';
    if (!map.has(key)) { map.set(key, []); order.push(key); }
    map.get(key).push(f);
  });
  return order.map(quality => {
    const parts = map.get(quality);
    parts.forEach((f, i) => { f.part = i + 1; f.parts = parts.length; });
    const playable = parts.filter(f => f.drive_id);
    return {
      quality,
      files: parts,
      parts: parts.length,
      size: parts.reduce((s, f) => s + (f.size || 0), 0),
      rank: Math.max.apply(null, parts.map(f => f.rank || 0)),
      available: playable.length
    };
  });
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
        const tracks = buildTracks(files);
        return {
          number: Number(e.number) || 0,
          files,
          tracks,
          hasSource: files.some(f => f.drive_id)
        };
      }).sort((x, y) => x.number - y.number);

      return { name: String(s.name || ('الموسم ' + (si + 1))), episodes, index: si };
    });

    const totalEpisodes = seasons.reduce((sum, s) => sum + s.episodes.length, 0);
    const availableEpisodes = seasons.reduce(
      (sum, s) => sum + s.episodes.filter(e => e.hasSource).length, 0);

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

/* ---------- كتالوج المكتبة الحيّ (شكل درايف) ---------- */
function partsOfEpisode(ep) {
  const out = [];
  const q = ep && ep.qualities;
  if (!q || typeof q !== 'object') return out;
  Object.keys(q).forEach(quality => {
    const block = q[quality];
    const parts = block && Array.isArray(block.parts) ? block.parts : [];
    parts.forEach(p => {
      if (!p || !p.drive_file_id) return;
      out.push({
        quality: String(quality),
        drive_id: String(p.drive_file_id),
        name: String(p.file_name || ''),
        size: Number(p.byte_size) || 0
      });
    });
  });
  return out;
}

function mapRemoteCatalogue(raw) {
  const titles = raw && Array.isArray(raw.titles) ? raw.titles : null;
  if (!titles || !titles.length) return null;

  const anime = titles.map(t => {
    const poster = t.poster && t.poster.uploaded && t.poster.drive_file_id
      ? String(t.poster.drive_file_id)
      : String(t.poster_url || '');
    const seasons = (Array.isArray(t.seasons) ? t.seasons : []).map((s, si) => ({
      name: String(s.name || ('الموسم ' + (si + 1))),
      episodes: (Array.isArray(s.episodes) ? s.episodes : []).map(e => ({
        number: Number(e.number) || 0,
        files: partsOfEpisode(e)
      }))
    }));
    return {
      title: String(t.title || ''),
      alt: t.slug ? [String(t.slug).replace(/-+/g, ' ')] : [],
      poster: poster,
      seasons: seasons
    };
  }).filter(a => a.title);

  if (!anime.length) return null;
  /* fmtDate بيقرأ YYYY-MM-DD، فبناخد التاريخ من غير الوقت */
  const stamp = raw.generated_at ? String(raw.generated_at).slice(0, 10) : '';
  return { updated: stamp, anime: anime };
}

/* ---------- اختيار أفضل جودة ---------- */
function bestTrackIndex(tracks) {
  const open = tracks.map((t, i) => ({ t, i })).filter(x => x.t.available > 0);
  if (!open.length) return -1;
  if (state.qualityPref) {
    const match = open.find(x => x.t.quality === state.qualityPref);
    if (match) return match.i;
  }
  open.sort((a, b) => b.t.rank - a.t.rank);
  return open[0].i;
}

/* ---------- قراءة الرابط ---------- */
function parseHash() {
  const parts = location.hash.replace(/^#\/?/, '').split('/').filter(Boolean);
  const route = { name: 'grid', animeIdx: null, seasonIdx: 0, epNumber: null, view: 'anime' };
  if (parts[0] === 'a' && parts[1] != null && !isNaN(Number(parts[1]))) {
    route.name = 'anime';
    route.animeIdx = Number(parts[1]);
    if (parts[2] === 's' && parts[3] != null && !isNaN(Number(parts[3]))) route.seasonIdx = Number(parts[3]);
    if (parts[4] === 'download') route.view = 'download';
    else if (parts[4] === 'e' && parts[5] != null && !isNaN(Number(parts[5]))) route.epNumber = Number(parts[5]);
  }
  return route;
}

function go(hash) {
  if (location.hash === hash) render();
  else location.hash = hash;
}

function episodeHash(animeIdx, seasonIdx, epNumber) {
  return '#/a/' + animeIdx + '/s/' + seasonIdx + '/e/' + epNumber;
}

/* ---------- الشبكة ---------- */
function filteredAnime() {
  const q = norm(state.query);
  const list = state.catalogue.anime;
  if (!q) return list;
  return list.filter(a => norm(a.title).includes(q) || a.alt.some(t => norm(t).includes(q)));
}

function progressOf(a) {
  const p = state.progress[a.key];
  if (!p) return null;
  const season = a.seasons[p.season];
  if (!season) return null;
  const ep = season.episodes.find(e => e.number === p.episode);
  if (!ep) return null;
  const flat = a.seasons.flatMap(s => s.episodes);
  const idx = flat.findIndex(e => e === ep);
  return { ...p, seasonName: season.name, ratio: Math.min(1, (idx + 1) / Math.max(1, flat.length)) };
}

function cardHTML(a) {
  const initial = (a.title.trim()[0] || '؟');
  const p = progressOf(a);
  const poster = a.poster
    ? `<img src="${esc(a.poster)}" alt="" loading="lazy" decoding="async"
         onerror="this.parentNode.classList.add('noimg')">`
    : '';
  return `
    <button class="card" type="button" data-i="${a.index}" aria-label="${esc(a.title)} — ${esc(epLabel(a.totalEpisodes))}">
      <span class="poster${a.poster ? '' : ' noimg'}" data-letter="${esc(initial)}">
        ${poster}
        <span class="badge">${ICON.layers}${esc(epLabel(a.totalEpisodes))}</span>
        ${p ? `<span class="card-progress"><i style="width:${Math.round(p.ratio * 100)}%"></i></span>` : ''}
      </span>
      <span class="card-title">${esc(a.title)}</span>
      ${a.seasons.length > 1 ? `<span class="card-sub">${esc(seasonLabel(a.seasons.length))}</span>` : ''}
    </button>`;
}

function renderGrid() {
  const grid = $('#grid');
  const list = filteredAnime();
  grid.innerHTML = list.map(cardHTML).join('');
  $('#gridEmpty').hidden = list.length > 0;
  $('#libraryTitle').textContent = state.query ? 'نتائج البحث' : 'كل الأنمي';
  $('#resultCount').textContent = list.length === state.catalogue.anime.length
    ? titleLabel(state.catalogue.anime.length)
    : list.length + ' نتيجة';
  renderContinue();
}

function renderContinue() {
  const wrap = $('#continueSection');
  const row = $('#continueRow');
  const items = state.catalogue.anime
    .map(a => ({ a, p: progressOf(a) }))
    .filter(x => x.p)
    .sort((x, y) => (y.p.at || 0) - (x.p.at || 0))
    .slice(0, 8);

  if (state.query || !items.length) { wrap.hidden = true; row.innerHTML = ''; return; }
  wrap.hidden = false;
  row.innerHTML = items.map(({ a, p }) => `
    <button class="continue-card" type="button" data-i="${a.index}" data-s="${p.season}" data-e="${p.episode}"
            aria-label="أكمل ${esc(a.title)} من الحلقة ${esc(String(p.episode))}">
      <span class="continue-thumb">
        ${a.poster ? `<img src="${esc(a.poster)}" alt="" loading="lazy" decoding="async">` : ''}
      </span>
      <span class="continue-body">
        <strong>${esc(a.title)}</strong>
        <span>${esc(p.seasonName)} · الحلقة ${esc(String(p.episode))}</span>
        <span class="continue-bar"><i style="width:${Math.round(p.ratio * 100)}%"></i></span>
      </span>
      <span class="continue-play">${ICON.play}</span>
    </button>`).join('');
}

/* ---------- صفحة الأنمي ---------- */
function renderAnime(a, route) {
  const seasonIdx = Math.min(Math.max(route.seasonIdx || 0, 0), Math.max(0, a.seasons.length - 1));
  const season = a.seasons[seasonIdx];
  if (!season) return;
  const multi = a.seasons.length > 1;
  const p = progressOf(a);
  const available = season.episodes.filter(e => e.hasSource).length;

  const seasonsHTML = multi ? `
    <div class="picker-label">الموسم</div>
    <div class="segmented seasons" role="tablist" aria-label="المواسم">
      ${a.seasons.map(s => `
        <button class="seg${s.index === seasonIdx ? ' is-active' : ''}" type="button"
                role="tab" aria-selected="${s.index === seasonIdx}" data-season="${s.index}">
          ${esc(s.name)} <em>${s.episodes.length}</em>
        </button>`).join('')}
    </div>` : '';

  const episodesHTML = season.episodes.map(e => {
    const current = route.epNumber != null && e.number === route.epNumber;
    const seen = p && p.season === seasonIdx && p.episode === e.number;
    const classes = ['ep', current ? 'is-current' : ''].filter(Boolean).join(' ');
    return `<button class="${classes}" type="button" data-ep="${e.number}"
              ${e.hasSource ? '' : 'disabled'}
              aria-label="الحلقة ${esc(String(e.number))}${e.hasSource ? '' : ' — غير متوفرة بعد'}${current ? ' — تُعرض الآن' : ''}">
              ${esc(String(e.number))}${seen && !current ? '<span class="seen-dot"></span>' : ''}
            </button>`;
  }).join('');

  const resumeHTML = p ? `
    <div class="resume-row">
      <span class="resume-text">
        <strong>أكمل من حيث توقفت</strong>
        <span>${esc(p.seasonName)} · الحلقة ${esc(String(p.episode))}</span>
      </span>
      <button class="btn btn-primary" type="button" data-resume="1">${ICON.play}أكمل المشاهدة</button>
    </div>` : '';

  $('#viewAnime').innerHTML = `
    <button class="back" type="button" data-back="1">
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6l6 6-6 6"></path></svg>
      كل الأنمي
    </button>

    <div class="anime-hero">
      ${a.poster ? `<div class="hero-bg" style="background-image:url('${esc(a.poster)}')" aria-hidden="true"></div>
      <div class="hero-veil" aria-hidden="true"></div>` : ''}
      <div class="anime-head">
        <span class="poster${a.poster ? '' : ' noimg'}" data-letter="${esc(a.title.trim()[0] || '؟')}">
          ${a.poster ? `<img src="${esc(a.poster)}" alt="" onerror="this.parentNode.classList.add('noimg')">` : ''}
        </span>
        <div>
          <h1 class="anime-title">${esc(a.title)}</h1>
          ${a.alt.length ? `<div class="anime-alt" dir="ltr">${esc(a.alt[0])}</div>` : ''}
          <div class="meta">
            <span>${esc(seasonLabel(a.seasons.length))}</span>
            <span>${esc(epLabel(a.totalEpisodes))}</span>
            ${a.availableEpisodes !== a.totalEpisodes
              ? `<span class="meta-accent">${a.availableEpisodes} متاح للمشاهدة</span>` : ''}
          </div>
          ${resumeHTML}
        </div>
      </div>
    </div>

    <div class="picker">
      ${seasonsHTML}
      <div class="episodes-wrap">
        <div class="episodes-head">
          <h3>${esc(season.name)}</h3>
          <span class="episodes-meta">
            <span>${available} من ${season.episodes.length} متاح</span>
            <button class="btn btn-join sm" type="button" id="dlSeasonFull"
                    aria-label="تحميل الموسم كامل — ملف واحد لكل حلقة"
                    ${available ? '' : 'disabled'}>تحميل الموسم كامل</button>
            <a class="btn btn-ghost" href="#/a/${a.index}/s/${seasonIdx}/download">
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4v10"></path><path d="M8 11l4 4 4-4"></path><path d="M5 19h14"></path></svg>
              تحميل
            </a>
          </span>
        </div>
        <div class="episodes">${episodesHTML}</div>

        <div class="season-run" id="seasonRun" hidden>
          <div class="join-head">
            <span class="join-text" id="seasonText">…</span>
            <button class="btn btn-ghost sm" id="seasonCancel" type="button">إلغاء</button>
          </div>
          <div class="join-bar" id="seasonBarWrap" role="progressbar" aria-label="نسبة تحميل الموسم"
               aria-valuemin="0" aria-valuemax="100" aria-valuenow="0"><i id="seasonBar"></i></div>
          <ul class="season-list" id="seasonList" hidden></ul>
        </div>
      </div>
    </div>`;

  paintSeasonRun(true);
}

/* ---------- المشغل ---------- */
function currentContext() {
  const route = state.route;
  if (route.name !== 'anime' || !state.catalogue) return null;
  const anime = state.catalogue.anime[route.animeIdx];
  if (!anime) return null;
  const seasonIdx = Math.min(Math.max(route.seasonIdx || 0, 0), Math.max(0, anime.seasons.length - 1));
  const season = anime.seasons[seasonIdx];
  if (!season) return null;
  const epIndex = season.episodes.findIndex(e => e.number === route.epNumber);
  if (epIndex < 0) return null;
  const episode = season.episodes[epIndex];
  const track = episode.tracks[state.trackIdx] || episode.tracks[0] || null;
  const file = track ? (track.files[state.partIdx] || track.files[0] || null) : null;
  return { anime, season, seasonIdx, episode, epIndex, track, file };
}

function openPlayer() {
  const ctx = currentContext();
  if (!ctx) return;
  const chosen = bestTrackIndex(ctx.episode.tracks);
  state.trackIdx = chosen >= 0 ? chosen : 0;
  state.partIdx = 0;
  state.playing = false;
  state.forcePlay = false;
  renderPlayer();
  $('#player').hidden = false;
  document.body.style.overflow = 'hidden';
  const shell = $('.player-shell');
  if (shell) shell.focus({ preventScroll: true });
}

function closePlayer() {
  const el = $('#player');
  if (el.hidden) return;
  el.hidden = true;
  document.body.style.overflow = '';
  state.playing = false;
  state.forcePlay = false;
  if (joinRun) joinRun.abort();
  if (state.pendingCatalogue) {
    setTimeout(() => {
      if (!$('#player').hidden || !state.pendingCatalogue) return;
      const y = window.scrollY;
      if (applyPendingCatalogue()) { render(); window.scrollTo(0, y); }
    }, 0);
  }
}

function renderPlayer() {
  const ctx = currentContext();
  if (!ctx) { closePlayer(); return; }
  const { anime, season, episode, track, file } = ctx;

  $('#playerTitle').textContent = anime.title;
  $('#playerSub').textContent = season.name + ' · الحلقة ' + episode.number +
    (track && track.parts > 1 ? ' · الجزء ' + (state.partIdx + 1) : '');

  /* --- المسرح --- */
  const stage = $('#stage');
  if (!episode.hasSource || !file || !file.drive_id) {
    stage.innerHTML = `
      <div class="stage-warn">
        <div class="warn-inner">
          <span class="warn-icon">${ICON.warn}</span>
          <h3>الحلقة غير متوفرة بعد</h3>
          <p>لم يُرفع ملف هذه الحلقة إلى المكتبة. ستظهر هنا تلقائيًا بمجرد إضافتها.</p>
        </div>
      </div>`;
  } else if (file.blocked && !state.forcePlay) {
    const downloads = track.files.filter(f => f.drive_id).map(f => `
      <a class="btn${f === file ? ' btn-primary' : ''}" href="${esc(driveDownload(f.drive_id))}"
         target="_blank" rel="noopener">تحميل ${esc(track.quality || 'الملف')}${track.parts > 1 ? ' · الجزء ' + f.part : ''}</a>`).join('');
    stage.innerHTML = `
      <div class="stage-warn">
        <div class="warn-inner">
          <span class="warn-icon">${ICON.warn}</span>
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
      <video id="stageVideo" controls autoplay playsinline preload="metadata"
             style="width:100%;height:100%;display:block;background:#000"
             src="${esc(proxied(file.drive_id))}"
             title="${esc(anime.title + ' — الحلقة ' + episode.number)}"></video>`;
    const stageVideo = stage.querySelector('#stageVideo');
    if (stageVideo) {
      stageVideo.addEventListener('ended', () => {
        if (!track || state.partIdx >= track.parts - 1) return;
        const next = track.files[state.partIdx + 1];
        if (!next || !next.drive_id) { return; }
        state.partIdx += 1;
        state.playing = true;
        state.forcePlay = false;
        /* نفس العنصر يكمل للجزء التالي، فلا يحتاج المستخدم نقرة */
        stageVideo.src = proxied(next.drive_id);
        const pr = stageVideo.play();
        if (pr && pr.catch) pr.catch(() => {});
        const sub = $('#playerSub');
        if (sub) sub.textContent = season.name + ' · الحلقة ' + episode.number +
          (track.parts > 1 ? ' · الجزء ' + (state.partIdx + 1) : '');
        const lab = $('#partLabel');
        if (lab) lab.textContent = 'الجزء ' + (state.partIdx + 1) + ' من ' + track.parts;
        const prevB = $('#partPrev'), nextB = $('#partNext');
        if (prevB) prevB.disabled = state.partIdx <= 0;
        if (nextB) nextB.disabled = state.partIdx >= track.parts - 1;
      });
      stageVideo.addEventListener('error', () => {
        stage.innerHTML = `
          <iframe src="${esc(drivePreview(file.drive_id))}"
                  allow="autoplay; encrypted-media; fullscreen; picture-in-picture"
                  allowfullscreen referrerpolicy="no-referrer"
                  title="${esc(anime.title + ' — الحلقة ' + episode.number)}"></iframe>`;
      });
    }
  } else {
    const bg = anime.poster ? `style="background-image:url('${esc(anime.poster)}')"` : '';
    stage.innerHTML = `
      <div class="stage-idle">
        <div class="bg" ${bg}></div>
        <div class="veil"></div>
        <div class="stage-inner">
          <button class="play-btn" type="button" data-play="1" aria-label="تشغيل الحلقة">
            ${ICON.playSolid}
          </button>
          <div class="stage-caption">الحلقة ${esc(String(episode.number))}${track ? ' · ' + esc(track.quality) : ''}${track && track.parts > 1 ? ' · الجزء ' + (state.partIdx + 1) + ' من ' + track.parts : ''}</div>
        </div>
      </div>`;
  }

  /* --- الجودات --- */
  $('#qualities').innerHTML = episode.tracks.length
    ? episode.tracks.map((t, i) => `
        <button class="seg${i === state.trackIdx ? ' is-active' : ''}" type="button" data-track="${i}"
                ${t.available ? '' : 'disabled'}
                aria-pressed="${i === state.trackIdx}">
          ${esc(t.quality || 'ملف')}${t.size ? ` <small>${esc(fmtSize(t.size))}</small>` : ''}${t.available ? '' : ' <small>غير متوفر</small>'}
        </button>`).join('')
    : '';

  /* --- الأجزاء --- */
  const partBox = $('#partControl');
  if (track && track.parts > 1) {
    partBox.hidden = false;
    $('#partLabel').textContent = 'الجزء ' + (state.partIdx + 1) + ' من ' + track.parts;
    $('#partPrev').disabled = state.partIdx <= 0;
    $('#partNext').disabled = state.partIdx >= track.parts - 1;
  } else {
    partBox.hidden = true;
  }

  /* --- تحميل الحلقة كاملة (ضم الأجزاء) --- */
  const full = $('#dlFull');
  if (full) {
    const joinable = !!(track && track.files && track.files.length > 1 &&
      track.files.every(f => f && f.drive_id));
    full.hidden = !joinable;
    full.disabled = !joinable;
  }

  /* --- تحميل وتنقل --- */
  const dl = $('#dlBtn');
  if (file && file.drive_id) {
    dl.href = driveDownload(file.drive_id);
    dl.textContent = 'تحميل';
    dl.hidden = false;
  } else {
    dl.hidden = true;
  }

  const prev = season.episodes[ctx.epIndex - 1];
  const next = season.episodes[ctx.epIndex + 1];
  const prevBtn = $('#prevEp'), nextBtn = $('#nextEp');
  prevBtn.disabled = !prev;
  prevBtn.dataset.ep = prev ? prev.number : '';
  nextBtn.disabled = !next;
  nextBtn.dataset.ep = next ? next.number : '';
  $('#dlPageBtn').href = seasonHash(anime.index, ctx.seasonIdx, '/download');
  $('#nextEpLabel').textContent = next ? 'الحلقة ' + next.number : 'النهاية';
  nextBtn.setAttribute('aria-label', next ? 'الحلقة التالية: ' + next.number : 'لا توجد حلقة تالية');
}

/* ---------- تحميل الحلقة كاملة ---------- */
let joinRun = null;

function episodeFileName(anime, season, episode, quality) {
  const clean = v => String(v == null ? '' : v).replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim();
  const seasonNum = (String((season && season.name) || '').match(/\d+/) || [String(((season && season.index) || 0) + 1)])[0];
  const epNum = String((episode && episode.number) || 1).padStart(2, '0');
  return clean(anime.title) + ' - S' + seasonNum + 'E' + epNum + ' - ' + clean(quality || 'video') + '.mp4';
}

function startFullDownload() {
  const ctx = currentContext();
  if (!ctx || !ctx.track || joinRun) return;
  const { anime, season, episode, track } = ctx;
  const files = track.files.filter(f => f && f.drive_id);
  if (files.length < 2) return;
  if (!(window.AnimeJoin && window.AnimeJoin.supported())) {
    toast('ضم الأجزاء مش مدعوم في المتصفح ده');
    return;
  }

  const panel = $('#joinPanel');
  const text = $('#joinText');
  const bar = $('#joinBar');
  const wrap = $('#joinBarWrap');
  const cancel = $('#joinCancel');
  const ctrl = new AbortController();
  joinRun = ctrl;

  const paint = (msg, pct) => {
    if (text) text.textContent = msg;
    const p = Math.max(0, Math.min(100, Math.round(pct || 0)));
    if (bar) bar.style.width = p + '%';
    if (wrap) wrap.setAttribute('aria-valuenow', String(p));
  };

  panel.hidden = false;
  cancel.hidden = false;
  paint('بنحضّر مشغّل الضم…', 0);

  window.AnimeJoin.join({
    parts: files.map(f => ({ url: proxied(f.drive_id), size: f.size || 0 })),
    filename: episodeFileName(anime, season, episode, track.quality),
    signal: ctrl.signal,
    report: (phase, info) => {
      if (phase === 'engine') paint('بنحمّل مشغّل الضم (بيتحمّل مرة واحدة بس)…', 2);
      else if (phase === 'engine-core') paint('بنحمّل مشغّل الضم… أول مرة بس، بعدها بيبقى جاهز', 6);
      else if (phase === 'fetch' && info) {
        const done = info.percent || 0;
        paint('بننزّل الجزء ' + (info.index + 1) + ' من ' + info.count + ' · ' + done + '%',
          6 + done * 0.84);
      } else if (phase === 'join') paint('بنضم الأجزاء في ملف واحد…', 94);
      else if (phase === 'read') paint('بنجهّز الملف…', 98);
    }
  }).then(res => {
    paint('خلص — ملف واحد ' + fmtSize(res.bytes) + '، بينزل دلوقتي', 100);
    cancel.hidden = true;
    toast('الحلقة كاملة جاهزة: ' + fmtSize(res.bytes));
    setTimeout(() => { if (panel && !joinRun) panel.hidden = true; }, 15000);
  }).catch(err => {
    cancel.hidden = true;
    if (err && err.name === 'AbortError') {
      paint('اتلغى. مفيش حاجة اتحملت.', 0);
    } else {
      paint('مقدرتش أضم الأجزاء (' + ((err && err.message) || 'خطأ') + '). جرّب تحميل الأجزاء واحدة واحدة.', 0);
    }
    setTimeout(() => { if (panel && !joinRun) panel.hidden = true; }, 15000);
  }).then(() => { joinRun = null; });
}

/* ---------- تحميل الموسم كامل: ملف واحد لكل حلقة ----------
   نفس ضم الحلقة الواحدة، بس حلقة ورا حلقة: كل حلقة تتحفظ لوحدها
   وبعدين المشغّل بيتقفل عشان ذاكرته تتحرر قبل اللي بعدها. */
let seasonRun = null;
let seasonPaintAt = 0;

function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

function fmtClock(seconds) {
  const total = Math.max(0, Math.round(Number(seconds) || 0));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = String(total % 60).padStart(2, '0');
  return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + s;
}

/* مدة الملف من البلوب نفسه — ميتاداتا بس، من غير تشغيل */
function probeDuration(blob) {
  return new Promise(resolve => {
    if (!blob || !blob.size) return resolve(0);
    const url = URL.createObjectURL(blob);
    const video = document.createElement('video');
    let done = false;
    const finish = value => {
      if (done) return;
      done = true;
      URL.revokeObjectURL(url);
      video.removeAttribute('src');
      resolve(Number(value) || 0);
    };
    video.preload = 'metadata';
    video.muted = true;
    video.onloadedmetadata = () => finish(isFinite(video.duration) ? video.duration : 0);
    video.onerror = () => finish(0);
    setTimeout(() => finish(0), 10000);
    video.src = url;
  });
}

function seasonContext() {
  const route = state.route;
  if (route.name !== 'anime' || !state.catalogue) return null;
  const anime = state.catalogue.anime[route.animeIdx];
  if (!anime) return null;
  const seasonIdx = Math.min(Math.max(route.seasonIdx || 0, 0), Math.max(0, anime.seasons.length - 1));
  const season = anime.seasons[seasonIdx];
  if (!season) return null;
  return { anime, season, seasonIdx, key: anime.key + ':' + seasonIdx };
}

/* الحلقات اللي ليها أجزاء، بالجودة المختارة (أو أعلى جودة متاحة للحلقة) */
function seasonPlan(season) {
  const plan = [];
  season.episodes.forEach(ep => {
    const best = bestTrackIndex(ep.tracks);
    const track = best >= 0 ? ep.tracks[best] : null;
    const files = track ? track.files.filter(f => f && f.drive_id) : [];
    if (!track || !files.length) return;
    plan.push({ episode: ep, track, files, bytes: files.reduce((s, f) => s + (f.size || 0), 0) });
  });
  return plan;
}

function paintSeasonRun(force) {
  const panel = $('#seasonRun');
  if (!panel) return;
  const run = seasonRun;
  if (!run || !state.catalogue || !state.catalogue.anime[state.route.animeIdx] ||
      seasonContext() === null || seasonContext().key !== run.key) {
    panel.hidden = true;
    return;
  }
  panel.hidden = false;
  const now = Date.now();
  if (!force && now - seasonPaintAt < 180) return;
  seasonPaintAt = now;

  const text = $('#seasonText');
  const bar = $('#seasonBar');
  const wrap = $('#seasonBarWrap');
  const cancel = $('#seasonCancel');
  const list = $('#seasonList');
  const btn = $('#dlSeasonFull');
  if (btn) {
    btn.disabled = !run.finished;
    btn.textContent = run.finished ? 'تحميل الموسم كامل' : 'بيتحمّل…';
  }

  const cur = run.current;
  const label = 'الحلقة ' + Math.min(run.done + 1, run.total) + ' من ' + run.total;
  let message = label;
  let percent = 0;

  if (run.stage === 'engine') {
    message = label + ' · بنحضّر مشغّل الضم…';
    percent = ((run.done + 0.02) / run.total) * 100;
  } else if (run.stage === 'fetch' && cur) {
    message = label + ' · بننزّل الجزء ' + (cur.partIndex + 1) + ' من ' + cur.parts +
      ' · ' + (cur.percent || 0) + '%';
    percent = ((run.done + 0.02 + (cur.percent || 0) / 100 * 0.86) / run.total) * 100;
  } else if (run.stage === 'join' && cur) {
    message = label + ' · بنضم ' + cur.parts + ' أجزاء في ملف واحد…';
    percent = ((run.done + 0.9) / run.total) * 100;
  } else if (run.stage === 'read') {
    message = label + ' · بنجهّز الملف…';
    percent = ((run.done + 0.96) / run.total) * 100;
  } else if (run.stage === 'between') {
    message = 'خلصت الحلقة ' + run.done + ' من ' + run.total + ' · بنكمّل…';
    percent = (run.done / run.total) * 100;
  } else if (run.stage === 'done') {
    const bytes = run.items.reduce((s, x) => s + (x.bytes || 0), 0);
    const mins = Math.max(1, Math.round((run.endedAt - run.startedAt) / 60000));
    message = 'خلص الموسم كامل · ' + run.items.length + ' ملف · ' + fmtSize(bytes) +
      ' · ' + mins + ' دقيقة' +
      (run.skipped ? ' · ' + run.skipped + ' حلقة من غير أجزاء اتخطّت' : '') +
      (run.failed.length ? ' · ' + run.failed.length + ' حلقة فشلت' : '');
    percent = 100;
  } else if (run.stage === 'cancelled') {
    message = 'اتلغى بعد ' + run.items.length + ' من ' + run.total +
      ' · الملفات اللي خلصت اتحفظت';
    percent = (run.done / run.total) * 100;
  }

  if (text) text.textContent = message;
  const p = Math.max(0, Math.min(100, Math.round(percent)));
  if (bar) bar.style.width = p + '%';
  if (wrap) wrap.setAttribute('aria-valuenow', String(p));
  if (cancel) cancel.hidden = run.finished;

  if (list) {
    const rows = run.items.map(x =>
      '<li><span class="sl-name">' + esc(x.name) + '</span><span class="sl-meta">' +
      (x.seconds ? fmtClock(x.seconds) + ' · ' : '') + esc(fmtSize(x.bytes)) + '</span></li>')
      .concat(run.failed.map(x =>
        '<li class="is-fail"><span class="sl-name">' + esc(x.name) + '</span>' +
        '<span class="sl-meta">فشلت</span></li>'));
    list.innerHTML = rows.join('');
    list.hidden = !rows.length;
  }
}

function finishSeasonRun(stage) {
  const run = seasonRun;
  if (!run || run.finished) return;
  run.finished = true;
  run.endedAt = Date.now();
  run.stage = stage;
  window.AnimeJoin && window.AnimeJoin.reset();
  paintSeasonRun(true);
  if (stage === 'done') {
    const bytes = run.items.reduce((s, x) => s + (x.bytes || 0), 0);
    toast('الموسم خلص: ' + run.items.length + ' ملف · ' + fmtSize(bytes));
  }
}

function cancelSeasonDownload() {
  const run = seasonRun;
  if (!run || run.finished) return;
  run.cancelled = true;
  try { run.ctrl.abort(); } catch (e) { /* مش مشكلة */ }
  finishSeasonRun('cancelled');
}

/* حلقة واحدة من الموسم: نفس الضم، وبعدها قياس المدة */
function joinSeasonEpisode(run, item, name) {
  const parts = item.files.map(f => ({ url: proxied(f.drive_id), size: f.size || 0 }));
  const once = left => window.AnimeJoin.join({
    parts: parts,
    filename: name,
    signal: run.ctrl.signal,
    revokeAfterMs: 20000,
    report: (phase, info) => {
      const cur = run.current;
      if (!cur) return;
      if (phase === 'engine' || phase === 'engine-core') { run.stage = 'engine'; }
      else if (phase === 'fetch' && info) {
        run.stage = 'fetch';
        cur.partIndex = info.index || 0;
        cur.percent = info.percent || 0;
      } else if (phase === 'join') run.stage = 'join';
      else if (phase === 'read') run.stage = 'read';
      paintSeasonRun();
    }
  }).then(res => probeDuration(res.blob).then(seconds => ({
    bytes: res.bytes, seconds: seconds, ms: res.ms
  }))).catch(err => {
    if (err && err.name === 'AbortError') throw err;
    if (run.cancelled) throw err;
    /* محاولة تانية للحلقة قبل ما نعتبرها فاشلة — الموسم مايقفش عشان حلقة */
    if (left > 0) return sleep(800).then(() => once(left - 1));
    throw err;
  });
  return once(1);
}

function startSeasonDownload() {
  const ctx = seasonContext();
  if (!ctx || (seasonRun && !seasonRun.finished)) return;
  if (!(window.AnimeJoin && window.AnimeJoin.supported())) {
    toast('ضم الأجزاء مش مدعوم في المتصفح ده');
    return;
  }
  const plan = seasonPlan(ctx.season);
  if (!plan.length) { toast('مفيش حلقات متاحة في الموسم ده'); return; }

  const ctrl = new AbortController();
  const run = {
    key: ctx.key,
    anime: ctx.anime,
    season: ctx.season,
    seasonIdx: ctx.seasonIdx,
    total: plan.length,
    skipped: ctx.season.episodes.length - plan.length,
    done: 0,
    items: [],
    failed: [],
    current: null,
    stage: 'engine',
    ctrl: ctrl,
    cancelled: false,
    finished: false,
    startedAt: Date.now(),
    endedAt: 0,
    peakHeap: 0
  };
  seasonRun = run;

  /* أول ما يبدأ، نوصّل اللوحة للشاشة عشان يشوف التقدم والإلغاء */
  setTimeout(() => {
    const panel = $('#seasonRun');
    if (panel && !panel.hidden && panel.scrollIntoView) {
      panel.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }
  }, 60);

  /* قياس بسيط للذاكرة: أعلى قيمة heap أثناء التشغيل */
  const memTimer = setInterval(() => {
    if (window.performance && performance.memory) {
      run.peakHeap = Math.max(run.peakHeap, performance.memory.usedJSHeapSize || 0);
    }
    if (run.finished) clearInterval(memTimer);
  }, 700);

  paintSeasonRun(true);

  const step = () => {
    if (run.finished) return;
    if (run.cancelled) return finishSeasonRun('cancelled');
    if (run.done >= plan.length) return finishSeasonRun('done');

    const item = plan[run.done];
    const name = episodeFileName(ctx.anime, ctx.season, item.episode, item.track.quality);
    run.current = { index: run.done, name: name, parts: item.files.length, partIndex: 0, percent: 0 };
    run.stage = 'engine';
    paintSeasonRun(true);

    joinSeasonEpisode(run, item, name).then(res => {
      run.items.push({ name: name, bytes: res.bytes, seconds: res.seconds, parts: item.files.length });
      run.done += 1;
      run.current = null;
      run.stage = 'between';
      paintSeasonRun(true);
    }).catch(err => {
      if (run.cancelled || (err && err.name === 'AbortError')) return finishSeasonRun('cancelled');
      run.failed.push({ name: name, message: (err && err.message) || 'خطأ' });
      run.done += 1;
      run.current = null;
      run.stage = 'between';
      paintSeasonRun(true);
    }).then(() => {
      if (run.finished) return;
      if (run.cancelled) return finishSeasonRun('cancelled');
      /* نقفل مشغّل الضم بعد كل حلقة: الذاكرة اللي شالها تتحرر قبل اللي بعدها */
      window.AnimeJoin.reset();
      setTimeout(step, 400);
    });
  };
  step();
}

window.AnimeSeason = {
  start: startSeasonDownload,
  cancel: cancelSeasonDownload,
  run: () => seasonRun
};

/* ---------- الحفظ في المتصفح ---------- */
function rememberProgress(anime, seasonIdx, epNumber) {
  state.progress[anime.key] = { season: seasonIdx, episode: epNumber, at: Date.now() };
  store.set(KEY_PROGRESS, state.progress);
}


/* ---------- صفحة التحميل ---------- */
function seasonHash(animeIdx, seasonIdx, suffix) {
  return '#/a/' + animeIdx + '/s/' + seasonIdx + (suffix || '');
}

/* ينزّل عدة ملفات بالترتيب، بينها فاصل صغير حتى لا يمنعها المتصفح كلها */
function downloadFiles(files) {
  const list = (files || []).filter(f => f && f.drive_id);
  list.forEach((f, i) => {
    setTimeout(() => {
      const a = document.createElement('a');
      a.href = driveDownload(f.drive_id);
      a.rel = 'noopener';
      a.target = '_blank';
      if (f.name) a.download = f.name;
      document.body.appendChild(a);
      a.click();
      a.remove();
    }, i * 160);
  });
  return list.length;
}

function trackFiles(track) { return track ? track.files.filter(f => f.drive_id) : []; }

function renderDownload(a, route) {
  const seasonIdx = Math.min(Math.max(route.seasonIdx || 0, 0), Math.max(0, a.seasons.length - 1));
  const season = a.seasons[seasonIdx];
  if (!season) return;
  const multi = a.seasons.length > 1;
  const available = season.episodes.filter(e => e.hasSource).length;

  const seasonsHTML = multi ? `
    <div class="picker-label">الموسم</div>
    <div class="segmented seasons" role="tablist" aria-label="المواسم">
      ${a.seasons.map(s => `
        <button class="seg${s.index === seasonIdx ? ' is-active' : ''}" type="button"
                role="tab" aria-selected="${s.index === seasonIdx}" data-season-dl="${s.index}">
          ${esc(s.name)} <em>${s.episodes.length}</em>
        </button>`).join('')}
    </div>` : '';

  const rows = season.episodes.map(e => {
    const best = bestTrackIndex(e.tracks);
    const track = best >= 0 ? e.tracks[best] : null;
    const chips = track
      ? e.tracks.filter(t => t.available).map(t => `
          <button class="chip" type="button" data-dl-track="${t === track ? best : e.tracks.indexOf(t)}" data-ep="${e.number}"
                  title="تنزيل ${esc(t.quality)}${t.parts > 1 ? ' — ' + t.parts + ' أجزاء' : ''}">
            ${esc(t.quality || 'الملف')}
            ${t.parts > 1 ? `<span class="mult">×${t.parts}</span>` : ''}
            ${t.size ? `<small>${esc(fmtSize(t.size))}</small>` : ''}
          </button>`).join('')
      : '<span class="dl-muted">غير متوفر بعد</span>';

    return `
      <tr>
        <td class="dl-check-cell">
          <label class="check">
            <input type="checkbox" class="dl-check" data-ep="${e.number}" ${e.hasSource ? '' : 'disabled'}
                   aria-label="اختر الحلقة ${esc(String(e.number))}">
          </label>
        </td>
        <td class="dl-num">${esc(String(e.number))}</td>
        <td><div class="dl-chips">${chips}</div></td>
        <td class="dl-act">
          <button class="btn${e.hasSource ? ' btn-primary' : ''}" type="button" data-dl-ep="${e.number}"
                  ${e.hasSource ? '' : 'disabled'}>
            ${e.hasSource ? 'تحميل' : '—'}
          </button>
        </td>
      </tr>`;
  }).join('');

  /* روابط مباشرة لكل جزء: يلتقطها مدير التنزيل كلها مرة واحدة */
  const linkRows = season.episodes.map(e => {
    const items = [];
    e.tracks.forEach(t => {
      t.files.forEach(f => {
        if (!f.drive_id) return;
        const label = t.parts > 1
          ? `${t.quality || 'ملف'} · جزء ${f.part}`
          : (t.quality || 'ملف');
        items.push(`<a class="dl-link" href="${esc(driveDownload(f.drive_id))}" target="_blank" rel="noopener">${esc(label)}${t.parts === 1 && f.size ? ` <small>${esc(fmtSize(f.size))}</small>` : ''}</a>`);
      });
    });
    return `<div class="dl-link-row">
      <span class="dl-link-ep">${esc(String(e.number))}</span>
      <div class="dl-link-items">${items.length ? items.join('') : '<span class="dl-muted">غير متوفر بعد</span>'}</div>
    </div>`;
  }).join('');

  $('#viewDownload').innerHTML = `
    <a class="back" href="#/a/${a.index}/s/${seasonIdx}">
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6l6 6-6 6"></path></svg>
      ${esc(a.title)}
    </a>

    <div class="dl-head">
      <div>
        <h1 class="dl-title">تحميل الحلقات</h1>
        <p class="dl-sub"><strong>${esc(a.title)}</strong> · ${esc(season.name)} · ${esc(epLabel(season.episodes.length))}</p>
      </div>
    </div>

    <p class="dl-tip">
      ${ICON.warn}
      <span>للتنزيل دفعة واحدة على أندرويد: افتح الصفحة في متصفح فيه مدير تنزيل (<strong>1DM</strong> أو <strong>ADM</strong>) واستخدم «التقاط كل الروابط» — كل جزء في الصفحة رابط مباشر.</span>
    </p>

    ${seasonsHTML}

    <div class="dl-bar">
      <label class="check">
        <input type="checkbox" id="dlAll" aria-label="تحديد كل الحلقات المتاحة">
        تحديد الكل
      </label>
      <button class="btn btn-primary" id="dlBulk" type="button" data-mode="season">تحميل الموسم كامل</button>
      <span class="dl-sel" id="dlSel">${esc(epLabel(available))} متاحة</span>
    </div>

    <table class="dl-table">
      <thead>
        <tr>
          <th class="dl-check-cell"></th>
          <th>الحلقة</th>
          <th>الجودات</th>
          <th class="dl-act">إجراء</th>
        </tr>
      </thead>
      <tbody>${rows}</tbody>
    </table>

    <section class="dl-links" aria-labelledby="dlLinksTitle">
      <div class="dl-links-head">
        <h2 id="dlLinksTitle">روابط مباشرة لكل الأجزاء</h2>
        <p>كل رابط هنا ملف واحد على درايف — التقطها كلها بمدير التنزيل ونزّلها مرة واحدة.</p>
      </div>
      <div class="dl-links-body">${linkRows}</div>
    </section>

    <div class="dl-note">
      ${ICON.warn}
      <div>
        الحلقة المقسّمة تنزل <strong>أجزاء منفصلة</strong>، مش ملف واحد.
        بعد التنزيل حط ملف <code>join-parts.bat</code> (ويندوز) أو <code>join-parts.sh</code> (ماك ولينكس)
        من مجلد <code>tools</code> في نفس مجلد الأجزاء وشغّله، وهو يلزقهم في ملف واحد بالترتيب.
        لو المتصفح منع تنزيل أكثر من ملف، اسمح بذلك من أيقونة التنزيل في شريط العنوان.
      </div>
    </div>`;

  updateBulk();
}

/* نص الزر الأساسي وحالته على حسب المحدد */
function updateBulk() {
  const btn = $('#dlBulk');
  if (!btn) return;
  const boxes = Array.from(document.querySelectorAll('.dl-check')).filter(b => !b.disabled);
  const picked = boxes.filter(b => b.checked);
  const all = boxes.length && picked.length === boxes.length;
  const allBox = $('#dlAll');
  if (allBox) {
    allBox.checked = !!all;
    allBox.indeterminate = picked.length > 0 && !all;
    allBox.disabled = !boxes.length;
  }
  btn.textContent = picked.length ? 'تحميل المحدد (' + picked.length + ')' : 'تحميل الموسم كامل';
  btn.dataset.mode = picked.length ? 'picked' : 'season';
  btn.disabled = !boxes.length;
  const sel = $('#dlSel');
  if (sel) sel.textContent = picked.length
    ? picked.length + ' من ' + boxes.length + ' محدد'
    : epLabel(boxes.length) + ' متاحة';
}

/* كل ملفات الحلقات المطلوبة، بترتيب الحلقة ثم الجزء */
function collectFiles(anime, season, episodeNumbers) {
  const out = [];
  const wanted = episodeNumbers ? new Set(episodeNumbers.map(Number)) : null;
  season.episodes.forEach(e => {
    if (wanted && !wanted.has(e.number)) return;
    const best = bestTrackIndex(e.tracks);
    if (best < 0) return;
    out.push.apply(out, trackFiles(e.tracks[best]));
  });
  return out;
}

/* ---------- الرسم الكامل ---------- */
function render() {
  if (state.pendingCatalogue && $('#player').hidden) applyPendingCatalogue();
  if (!state.catalogue) return;

  const route = parseHash();
  if (route.name === 'anime' && !state.catalogue.anime[route.animeIdx]) {
    location.replace('#/');
    return;
  }

  const wasAnime = state.route.name === 'anime';
  const wasAnimeIdx = state.route.animeIdx;
  state.route = route;

  const viewGrid = $('#viewGrid');
  const viewAnime = $('#viewAnime');

  if (route.name === 'grid') {
    viewGrid.hidden = false;
    viewAnime.hidden = true;
    viewAnime.innerHTML = '';
    $('#viewDownload').hidden = true;
    renderGrid();
    document.title = 'مكتبة الأنمي';
    closePlayer();
    if (wasAnime) window.scrollTo({ top: 0, behavior: 'auto' });
    return;
  }

  const anime = state.catalogue.anime[route.animeIdx];
  viewGrid.hidden = true;

  if (route.view === 'download') {
    viewAnime.hidden = true;
    viewAnime.innerHTML = '';
    $('#viewDownload').hidden = false;
    renderDownload(anime, route);
    document.title = 'تحميل ' + anime.title + ' — مكتبة الأنمي';
    state.lastKey = null;
    closePlayer();
    if (!wasAnime || wasAnimeIdx !== route.animeIdx) window.scrollTo({ top: 0, behavior: 'auto' });
    return;
  }

  viewAnime.hidden = false;
  $('#viewDownload').hidden = true;
  renderAnime(anime, route);
  document.title = anime.title + ' — مكتبة الأنمي';
  if (!wasAnime || wasAnimeIdx !== route.animeIdx) window.scrollTo({ top: 0, behavior: 'auto' });

  if (route.epNumber != null) {
    const key = anime.key + ':' + route.seasonIdx + ':' + route.epNumber;
    const sameEpisode = !$('#player').hidden && state.lastKey === key;
    state.lastKey = key;
    if (sameEpisode) renderPlayer();
    else {
      openPlayer();
      rememberProgress(anime, route.seasonIdx || 0, route.epNumber);
      renderAnime(anime, parseHash());
      renderContinue();
    }
  } else {
    state.lastKey = null;
    closePlayer();
  }
}

/* ---------- الأحداث ---------- */
function wireEvents() {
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
  $('#emptyReset').addEventListener('click', () => {
    search.value = ''; state.query = ''; $('#searchClear').hidden = true;
    renderGrid(); search.focus();
  });

  $('#grid').addEventListener('click', e => {
    const card = e.target.closest('.card');
    if (card) go('#/a/' + card.dataset.i);
  });

  $('#continueRow').addEventListener('click', e => {
    const card = e.target.closest('.continue-card');
    if (card) go(episodeHash(card.dataset.i, card.dataset.s, card.dataset.e));
  });

  $('#viewAnime').addEventListener('click', e => {
    const route = state.route;

    if (e.target.closest('[data-back]')) { go('#/'); return; }

    if (e.target.closest('#dlSeasonFull')) { startSeasonDownload(); return; }
    if (e.target.closest('#seasonCancel')) { cancelSeasonDownload(); return; }

    const seasonBtn = e.target.closest('[data-season]');
    if (seasonBtn) { go('#/a/' + route.animeIdx + '/s/' + seasonBtn.dataset.season); return; }

    const epBtn = e.target.closest('.ep');
    if (epBtn && !epBtn.disabled) {
      go(episodeHash(route.animeIdx, route.seasonIdx || 0, epBtn.dataset.ep));
      return;
    }

    if (e.target.closest('[data-resume]')) {
      const anime = state.catalogue.anime[route.animeIdx];
      const p = progressOf(anime);
      if (p) go(episodeHash(route.animeIdx, p.season, p.episode));
    }
  });

  $('#player').addEventListener('click', e => {
    if (e.target.closest('[data-close]') || e.target.closest('#playerClose')) {
      const route = state.route;
      go(route.name === 'anime' ? '#/a/' + route.animeIdx + '/s/' + (route.seasonIdx || 0) : '#/');
      return;
    }
    if (e.target.closest('[data-play]')) { state.playing = true; state.forcePlay = false; renderPlayer(); return; }
    if (e.target.closest('[data-force]')) { state.forcePlay = true; renderPlayer(); return; }

    if (e.target.closest('#dlFull')) { startFullDownload(); return; }
    if (e.target.closest('#joinCancel')) {
      if (joinRun) joinRun.abort();
      return;
    }

    const q = e.target.closest('[data-track]');
    if (q && !q.disabled) {
      state.trackIdx = Number(q.dataset.track);
      state.partIdx = 0;
      const track = currentContext().track;
      if (track && track.quality) { state.qualityPref = track.quality; store.set(KEY_QUALITY, state.qualityPref); }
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

    if (e.target.closest('#partPrev') || e.target.closest('#partNext')) {
      const ctx = currentContext();
      if (!ctx || !ctx.track || ctx.track.parts < 2) return;
      const delta = e.target.closest('#partNext') ? 1 : -1;
      const nextPart = Math.min(Math.max(state.partIdx + delta, 0), ctx.track.parts - 1);
      if (nextPart === state.partIdx) return;
      state.partIdx = nextPart;
      state.playing = false; state.forcePlay = false;
      renderPlayer();
    }
  });

  /* صفحة التحميل */
  $('#viewDownload').addEventListener('click', e => {
    const route = state.route;
    const anime = state.catalogue && state.catalogue.anime[route.animeIdx];
    if (!anime) return;
    const season = anime.seasons[Math.min(Math.max(route.seasonIdx || 0, 0), anime.seasons.length - 1)];

    const seasonBtn = e.target.closest('[data-season-dl]');
    if (seasonBtn) { go(seasonHash(anime.index, seasonBtn.dataset.seasonDl, '/download')); return; }

    const chip = e.target.closest('[data-dl-track]');
    if (chip) {
      const ep = season.episodes.find(x => x.number === Number(chip.dataset.ep));
      const track = ep && ep.tracks[Number(chip.dataset.dlTrack)];
      const n = downloadFiles(trackFiles(track));
      if (n) toast('بدأ تنزيل ' + n + ' ملفًا');
      return;
    }

    const rowBtn = e.target.closest('[data-dl-ep]');
    if (rowBtn && !rowBtn.disabled) {
      const files = collectFiles(anime, season, [rowBtn.dataset.dlEp]);
      const n = downloadFiles(files);
      toast(n > 1 ? 'بدأ تنزيل ' + n + ' أجزاء' : 'بدأ التنزيل');
      return;
    }

    const bulk = e.target.closest('#dlBulk');
    if (bulk && !bulk.disabled) {
      const picked = Array.from(document.querySelectorAll('.dl-check'))
        .filter(b => b.checked && !b.disabled).map(b => b.dataset.ep);
      const files = bulk.dataset.mode === 'picked'
        ? collectFiles(anime, season, picked)
        : collectFiles(anime, season, null);
      const n = downloadFiles(files);
      toast('بدأ تنزيل ' + n + ' ملفًا — لو المتصفح منع بعضها اسمح بالتنزيلات المتعددة');
    }
  });

  $('#viewDownload').addEventListener('change', e => {
    if (e.target.id === 'dlAll') {
      document.querySelectorAll('.dl-check').forEach(b => { if (!b.disabled) b.checked = e.target.checked; });
      updateBulk();
      return;
    }
    if (e.target.classList.contains('dl-check')) updateBulk();
  });

  $('#copyLink').addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(location.href);
      toast('تم نسخ رابط الحلقة');
    } catch (err) {
      toast('انسخ الرابط من شريط العنوان');
    }
  });

  document.addEventListener('keydown', e => {
    const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement && document.activeElement.tagName);
    if (e.key === 'Escape' && !$('#player').hidden) {
      const route = state.route;
      go(route.name === 'anime' ? '#/a/' + route.animeIdx + '/s/' + (route.seasonIdx || 0) : '#/');
      return;
    }
    if (e.key === '/' && !typing && $('#player').hidden) { e.preventDefault(); search.focus(); return; }
    if (!$('#player').hidden && !typing && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
      const ctx = currentContext();
      if (!ctx) return;
      e.preventDefault();
      if (ctx.track && ctx.track.parts > 1) {
        const delta = e.key === 'ArrowLeft' ? 1 : -1;
        const nextPart = Math.min(Math.max(state.partIdx + delta, 0), ctx.track.parts - 1);
        if (nextPart !== state.partIdx) { state.partIdx = nextPart; state.playing = false; state.forcePlay = false; renderPlayer(); }
        return;
      }
      const target = e.key === 'ArrowLeft' ? ctx.season.episodes[ctx.epIndex + 1] : ctx.season.episodes[ctx.epIndex - 1];
      if (target) go(episodeHash(state.route.animeIdx, ctx.seasonIdx, target.number));
    }
  });

  window.addEventListener('hashchange', () => {
    if ($('#player').hidden) applyPendingCatalogue();
    render();
  });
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
function errorState(title, lines) {
  $('#grid').innerHTML = `
    <div class="state" style="grid-column:1/-1">
      <span class="state-icon">${ICON.warn}</span>
      <h3>${esc(title)}</h3>
      ${lines.map(l => `<p>${l}</p>`).join('')}
    </div>`;
}

function applyCatalogue(raw) {
  state.catalogue = normalizeCatalogue(raw);
  const a = state.catalogue.anime;
  const total = a.reduce((s, x) => s + x.totalEpisodes, 0);
  $('#brandMeta').textContent = titleLabel(a.length) + ' · ' + epLabel(total);
  $('#footUpdated').textContent = state.catalogue.updated
    ? 'آخر تحديث: ' + fmtDate(state.catalogue.updated) : '';
}

/* بنجيب النسخة الحيّة من درايف عبر الوسيط. أي فشل = null، ومن غير أي رسالة للمستخدم */
async function fetchRemoteCatalogue() {
  if (!CATALOGUE_DRIVE_ID) return null;
  const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = ctrl ? setTimeout(() => ctrl.abort(), REMOTE_TIMEOUT_MS) : null;
  try {
    const res = await fetch(proxied(CATALOGUE_DRIVE_ID), {
      cache: 'no-store',
      signal: ctrl ? ctrl.signal : undefined
    });
    if (!res.ok) return null;
    return mapRemoteCatalogue(await res.json());
  } catch (e) {
    return null;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

let refreshing = null;
function refreshCatalogue() {
  if (refreshing) return refreshing;
  refreshing = (async () => {
    const mapped = await fetchRemoteCatalogue();
    if (!mapped) return false;
    const sig = JSON.stringify(mapped);
    if (sig === state.catalogueSig) return false;
    store.set(KEY_CATALOGUE, mapped);
    state.catalogueSig = sig;
    state.pendingCatalogue = mapped;
    /* لو المستخدم بيتفرج، التحديث يستنى لحد ما يقفل المشغل */
    if ($('#player').hidden) {
      const y = window.scrollY;
      if (applyPendingCatalogue()) { render(); window.scrollTo(0, y); }
    }
    return true;
  })();
  const done = () => { refreshing = null; };
  refreshing.then(done, done);
  return refreshing;
}

function applyPendingCatalogue() {
  if (!state.pendingCatalogue) return false;
  const next = state.pendingCatalogue;
  state.pendingCatalogue = null;
  applyCatalogue(next);
  return true;
}

async function load() {
  /* 1) أول رسم فورًا: آخر نسخة حيّة محفوظة، وإلا الملف المدمج مع الموقع */
  const cached = store.get(KEY_CATALOGUE, null);
  if (cached && Array.isArray(cached.anime) && cached.anime.length) {
    state.catalogueSig = JSON.stringify(cached);
    applyCatalogue(cached);
    render();
    refreshCatalogue();
    return;
  }

  try {
    const res = await fetch(CATALOGUE_URL, { cache: 'no-store' });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    applyCatalogue(await res.json());
    render();
  } catch (err) {
    /* الملف المدمج مش متاح (فتح مباشر من الجهاز مثلًا) — بنجرّب النسخة الحيّة قبل ما نعلن خطأ */
    const mapped = await fetchRemoteCatalogue();
    if (mapped) {
      state.catalogueSig = JSON.stringify(mapped);
      store.set(KEY_CATALOGUE, mapped);
      applyCatalogue(mapped);
      render();
      return;
    }
    $('#brandMeta').textContent = 'تعذّر تحميل الكتالوج';
    errorState('تعذّر قراءة catalogue.json', [
      'الموقع يقرأ ملف الكتالوج عبر <code>fetch</code>، وكروم يمنع ذلك عند فتح الملف مباشرة من الجهاز.',
      'شغّل الموقع من خادم محلي (<code>python3 -m http.server</code>) أو من GitHub Pages.'
    ]);
    return;
  }

  /* 2) بعد الرسم: تحديث صامت من درايف */
  refreshCatalogue();
}

wireEvents();
load();

/* ---------- تثبيت الموقع على الجوال (PWA) ---------- */
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('sw.js').catch(() => { /* بدون كاش، الموقع يشتغل عادي */ });
  });
}
