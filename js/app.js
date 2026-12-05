import * as db from './db.js';
import { PREFECTURES, matchPrefecture, ITEMS, KINDS, TOAT_MAX } from './data.js';
import { JAPAN_VIEWBOX, INSET, PREF_PATHS, PREF_BOUNDS } from './japan-map.js';
import { editPhoto } from './editor.js';
import { mountAccordion } from './book3d.js';

/* ---------- État ---------- */
const S = {
  temples: [],
  purchases: [],
  view: 'map',
  detailId: null,
  sort: localStorage.getItem('sort') || 'recent',
  f: { q: '', pref: '', city: '', kind: '', item: '', year: '', rating: '', toat: false },
  mapKind: 'all',
  focus: null,
  focusPref: null,
  listMode: 'temples',
};

/* ---------- Petits outils ---------- */
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const yen = n => (n === '' || n == null || isNaN(n)) ? '' : '¥' + Number(n).toLocaleString('ja-JP');
const today = () => { const d = new Date(); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 10); };
const fmtDate = d => d ? new Date(d + 'T12:00:00').toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' }) : '';
const fmtShort = d => d ? new Date(d + 'T12:00:00').toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' }) : '';
const prefIndex = fr => { const i = PREFECTURES.findIndex(p => p.fr === fr); return i < 0 ? 99 : i; };
const prefJa = fr => PREFECTURES.find(p => p.fr === fr)?.ja || '';
const norm = s => (s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const hasLL = t => t.lat != null && t.lng != null && !isNaN(t.lat);
const plainCity = s => norm(s).replace(/[^a-z\u3040-\u9fff]/g, '').replace(/(shi|city|ville|市)$/, '');
const sameCity = t => t.city && t.prefecture && (plainCity(t.city) === plainCity(t.prefecture) || t.city.includes(prefJa(t.prefecture).replace(/[都府県]$/, '') + '市'));
const place = t => [sameCity(t) ? '' : t.city, t.prefecture].filter(Boolean).join(', ');
const kindMark = k => (KINDS[k] || KINDS.tera).mark;

function toast(msg) {
  const el = $('#toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toast.t);
  toast.t = setTimeout(() => el.classList.remove('show'), 2600);
}

function stars(n, action) {
  return `<span class="stars${action ? ' stars-edit' : ''}" aria-label="${n || 0} sur 4">` +
    [1, 2, 3, 4].map(i => action
      ? `<button type="button" class="star${i <= n ? ' on' : ''}" data-action="${action}" data-value="${i}" aria-label="${i} étoile${i > 1 ? 's' : ''}">★</button>`
      : `<i class="star${i <= n ? ' on' : ''}">★</i>`).join('') + '</span>';
}
const toatList = () => S.temples.filter(t => t.toat).sort((a, b) => (a.name || '').localeCompare(b.name || '', 'fr'));
// Pastilles compactes : 帳1 印2 筆3
const itemChips = ps => ['goshuincho', 'imprime', 'ecrit', 'autre'].map(k => {
  const n = ps.filter(p => p.item === k).length;
  return n ? `<span class="chip-mini" title="${ITEMS[k].label}"><i>${ITEMS[k].icon}</i>${n}</span>` : '';
}).join('');
const toatBadge = () => `<span class="toat" title="Temple of all time">✦ TOAT</span>`;

/* ---------- Yens / euros ---------- */
let eurRate = +localStorage.getItem('eurRate') || 0.00575;   // 1 ¥ en € (taux de secours)
async function refreshRate() {
  const last = +localStorage.getItem('eurRateAt') || 0;
  if (Date.now() - last < 12 * 3600e3 || !navigator.onLine) return;
  try {
    const j = await (await fetch('https://api.frankfurter.dev/v1/latest?from=JPY&to=EUR')).json();
    if (j?.rates?.EUR) {
      eurRate = j.rates.EUR;
      localStorage.setItem('eurRate', eurRate);
      localStorage.setItem('eurRateAt', Date.now());
      if (S.view === 'collection') renderCollection();
    }
  } catch {}
}
const money = n => localStorage.getItem('currency') === 'eur'
  ? (n * eurRate).toLocaleString('fr-FR', { style: 'currency', currency: 'EUR' })
  : (n ? yen(n) : '¥0');

/* ---------- Données ---------- */
async function load() {
  [S.temples, S.purchases] = await Promise.all([db.getAll('temples'), db.getAll('purchases')]);
  if (await autoAssignBooks()) S.purchases = await db.getAll('purchases');
}

function info(t) {
  const ps = S.purchases.filter(p => p.templeId === t.id)
    .sort((a, b) => (b.date || '').localeCompare(a.date || '') || (b.createdAt || 0) - (a.createdAt || 0));
  return {
    ...t,
    ps,
    total: ps.reduce((s, p) => s + (Number(p.price) || 0), 0),
    lastDate: ps[0]?.date || '',
    firstDate: ps.length ? ps[ps.length - 1].date : '',
    items: [...new Set(ps.map(p => p.item))],
    photoIds: ps.flatMap(p => p.photoIds || []),
    cover: t.photoId || ps.flatMap(p => p.photoIds || [])[0] || '',
  };
}

/* ---------- Carnets (goshuinchō) ---------- */
const BOOKABLE = ['ecrit', 'imprime'];
const booksList = () => S.purchases.filter(p => p.item === 'goshuincho')
  .sort((a, b) => (a.date || '').localeCompare(b.date || '') || (a.createdAt || 0) - (b.createdAt || 0));
const bookTemple = b => S.temples.find(t => t.id === b.templeId);
const shelfList = () => booksList().sort((a, b) => (a.shelf ?? 1e9) - (b.shelf ?? 1e9));
const bookName = b => `Carnet ${bookTemple(b)?.name || ''}`.trim();
const bookPages = id => S.purchases.filter(p => p.bookId === id && BOOKABLE.includes(p.item))
  .sort((a, b) => (a.bookPage ?? 1e9) - (b.bookPage ?? 1e9) || (a.date || '').localeCompare(b.date || '') || (a.createdAt || 0) - (b.createdAt || 0));
// Carnet le plus récent acheté au plus tard à cette date
const bookForDate = date => { const bs = booksList().filter(b => !date || !b.date || b.date <= date); return bs.at(-1)?.id || ''; };

// Les goshuins jamais rangés (ex. après un import) vont dans le dernier carnet acheté avant eux
async function autoAssignBooks() {
  if (!booksList().length) return false;
  const todo = S.purchases.filter(p => BOOKABLE.includes(p.item) && p.bookId === undefined);
  if (!todo.length) return false;
  for (const p of todo) p.bookId = bookForDate(p.date);
  for (const b of booksList()) {
    const pages = S.purchases.filter(p => p.bookId === b.id && BOOKABLE.includes(p.item));
    const fixed = pages.filter(p => p.bookPage != null).length;
    pages.filter(p => p.bookPage == null)
      .sort((x, y) => (x.date || '').localeCompare(y.date || '') || (x.createdAt || 0) - (y.createdAt || 0))
      .forEach((p, n) => { p.bookPage = fixed + n + 1; });
  }
  for (const p of todo) await db.put('purchases', p);
  return true;
}

/* ---------- Photos ---------- */
const urlCache = new Map();
async function photoURL(id) {
  if (urlCache.has(id)) return urlCache.get(id);
  const p = await db.get('photos', id);
  if (!p) return '';
  const u = URL.createObjectURL(p.blob);
  urlCache.set(id, u);
  return u;
}
const thumbCache = new Map();
function thumbURL(id, max) {
  const key = id + '@' + max;
  if (!thumbCache.has(key)) thumbCache.set(key, (async () => {
    const p = await db.get('photos', id);
    if (!p) return '';
    try {
      const bmp = await createImageBitmap(p.blob);
      const k = Math.min(1, max / Math.max(bmp.width, bmp.height));
      const c = document.createElement('canvas');
      c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
      c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
      const b = await new Promise(r => c.toBlob(r, 'image/jpeg', 0.85));
      return URL.createObjectURL(b);
    } catch { return photoURL(id); }
  })());
  return thumbCache.get(key);
}

function hydratePhotos(root) {
  $$('img[data-photo]', root).forEach(async img => {
    if (img.src) return;
    const u = await photoURL(img.dataset.photo);
    if (u) img.src = u; else img.closest('.thumb, .cover')?.classList.add('missing');
  });
}

async function compress(file, max = 1600, quality = 0.82) {
  let src;
  try { src = await createImageBitmap(file, { imageOrientation: 'from-image' }); }
  catch {
    src = await new Promise((res, rej) => {
      const im = new Image();
      im.onload = () => res(im);
      im.onerror = rej;
      im.src = URL.createObjectURL(file);
    });
  }
  const w0 = src.width || src.naturalWidth, h0 = src.height || src.naturalHeight;
  const k = Math.min(1, max / Math.max(w0, h0));
  const c = document.createElement('canvas');
  c.width = Math.round(w0 * k); c.height = Math.round(h0 * k);
  c.getContext('2d').drawImage(src, 0, 0, c.width, c.height);
  return new Promise(res => c.toBlob(b => res(b || file), 'image/jpeg', quality));
}

// Fait pivoter une photo de 90° dans le sens des aiguilles d'une montre
async function rotateBlob(blob) {
  const src = await createImageBitmap(blob);
  const c = document.createElement('canvas');
  c.width = src.height; c.height = src.width;
  const g = c.getContext('2d');
  g.translate(c.width, 0); g.rotate(Math.PI / 2);
  g.drawImage(src, 0, 0);
  return new Promise(res => c.toBlob(b => res(b || blob), 'image/jpeg', 0.88));
}
async function blobOf(id) { return (await db.get('photos', id))?.blob; }

function viewer(ids, start = 0) {
  let i = start;
  const el = document.createElement('div');
  el.className = 'viewer';
  el.innerHTML = `<img alt="" draggable="false"><button class="icon-btn v-close" aria-label="Fermer">✕</button>
    ${ids.length > 1 ? '<button class="icon-btn v-prev" aria-label="Précédente">‹</button><button class="icon-btn v-next" aria-label="Suivante">›</button>' : ''}
    <div class="v-count"></div>`;
  document.body.appendChild(el);
  const img = $('img', el);
  // Zoom : z = échelle, x/y = décalage
  let z = 1, x = 0, y = 0;
  const apply = (anim = false) => {
    img.style.transition = anim ? 'transform .2s' : 'none';
    img.style.transform = `translate(${x}px, ${y}px) scale(${z})`;
  };
  const clamp = () => {
    if (z <= 1) { z = 1; x = 0; y = 0; return; }
    const mx = (img.offsetWidth * z - el.clientWidth) / 2, my = (img.offsetHeight * z - el.clientHeight) / 2;
    x = Math.max(-Math.max(0, mx), Math.min(Math.max(0, mx), x));
    y = Math.max(-Math.max(0, my), Math.min(Math.max(0, my), y));
  };
  // Zoom autour d'un point de l'écran (px, py)
  const zoomAt = (nz, px, py) => {
    nz = Math.min(6, Math.max(1, nz));
    const r = el.getBoundingClientRect();
    const cx = px - r.left - r.width / 2, cy = py - r.top - r.height / 2;
    x = cx - (cx - x) * nz / z; y = cy - (cy - y) * nz / z; z = nz;
    clamp();
  };
  const show = async () => {
    z = 1; x = 0; y = 0; apply();
    img.src = await photoURL(ids[i]);
    $('.v-count', el).textContent = ids.length > 1 ? `${i + 1} / ${ids.length}` : '';
  };
  const go = d => { i = (i + d + ids.length) % ids.length; show(); };
  const close = () => { el.remove(); window.removeEventListener('popstate', close); };
  history.pushState({ viewer: 1 }, '');
  window.addEventListener('popstate', close);
  el.addEventListener('click', e => {
    if (e.target.closest('.v-prev')) go(-1);
    else if (e.target.closest('.v-next')) go(1);
    else if (e.target.closest('.v-close') || (e.target === el && z === 1)) history.back();
  });
  // Molette (ordinateur)
  el.addEventListener('wheel', e => { e.preventDefault(); zoomAt(z * (e.deltaY < 0 ? 1.15 : 1 / 1.15), e.clientX, e.clientY); apply(); }, { passive: false });
  // Doigts : pincer pour zoomer, glisser pour déplacer ou changer de photo, double-tap
  const pts = new Map();
  let pinch = null, pan = null, lastTap = 0, swipeX = null;
  img.addEventListener('pointerdown', e => {
    img.setPointerCapture(e.pointerId);
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pts.size === 2) {
      const [a, b] = [...pts.values()];
      pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), z, mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2 };
      pan = null; swipeX = null;
    } else if (pts.size === 1) {
      pan = { x: e.clientX, y: e.clientY, ox: x, oy: y };
      swipeX = z === 1 ? e.clientX : null;
      const now = Date.now();
      if (now - lastTap < 300) { zoomAt(z > 1 ? 1 : 2.5, e.clientX, e.clientY); apply(true); lastTap = 0; pan = null; swipeX = null; }
      else lastTap = now;
    }
  });
  img.addEventListener('pointermove', e => {
    if (!pts.has(e.pointerId)) return;
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pinch && pts.size >= 2) {
      const [a, b] = [...pts.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      zoomAt(pinch.z * d / pinch.d, (a.x + b.x) / 2, (a.y + b.y) / 2);
      apply();
    } else if (pan && z > 1) {
      x = pan.ox + e.clientX - pan.x; y = pan.oy + e.clientY - pan.y;
      clamp(); apply();
    }
  });
  const up = e => {
    if (!pts.has(e.pointerId)) return;
    pts.delete(e.pointerId);
    if (pts.size < 2) pinch = null;
    if (swipeX != null && pts.size === 0 && ids.length > 1 && z === 1) {
      const dx = e.clientX - swipeX;
      if (Math.abs(dx) > 50) go(dx < 0 ? 1 : -1);
    }
    if (pts.size === 0) { pan = null; swipeX = null; }
  };
  img.addEventListener('pointerup', up);
  img.addEventListener('pointercancel', up);
  show();
}

/* ---------- Feuilles (fenêtres du bas) ---------- */
const sheets = [];
let closingResolve = null;

function openSheet(html, cls = '') {
  const bd = document.createElement('div');
  bd.className = 'sheet-backdrop';
  bd.innerHTML = `<div class="sheet ${cls}" role="dialog" aria-modal="true">${html}</div>`;
  document.body.appendChild(bd);
  requestAnimationFrame(() => bd.classList.add('open'));
  sheets.push(bd);
  history.pushState({ sheet: sheets.length }, '');
  bd.addEventListener('click', e => {
    if (e.target === bd || e.target.closest('[data-close]')) closeSheet();
  });
  return bd.firstElementChild;
}

function closeSheet() {
  return new Promise(res => {
    if (!sheets.length) return res();
    closingResolve = res;
    history.back();
  });
}

window.addEventListener('popstate', () => {
  if (!sheets.length || $('.viewer') || $('.editor')) return;
  const bd = sheets.pop();
  bd._onClose?.();
  bd.classList.remove('open');
  setTimeout(() => bd.remove(), 250);
  if (closingResolve) { const r = closingResolve; closingResolve = null; r(); }
});

function ask(title, msg, buttons) {
  return new Promise(res => {
    let val = null;
    const sh = openSheet(`<div class="dialog-body"><h2>${esc(title)}</h2>${msg ? `<p>${msg}</p>` : ''}
      <div class="btn-col">${buttons.map((b, i) => `<button class="btn ${b.cls || 'primary'}" data-i="${i}">${esc(b.label)}</button>`).join('')}
      <button class="btn ghost" data-close>Annuler</button></div></div>`, 'dialog');
    sh.parentElement._onClose = () => res(val);
    sh.addEventListener('click', e => {
      const b = e.target.closest('[data-i]');
      if (!b) return;
      val = buttons[+b.dataset.i].value;
      closeSheet();
    });
  });
}

/* ---------- Recherche de lieu (OpenStreetMap / Nominatim) ---------- */
const NOMI = 'https://nominatim.openstreetmap.org';

function guessKind(r) {
  const n = [r.name, r.display_name, ...Object.values(r.namedetails || {})].join(' ');
  if (/神社|大社|神宮|稲荷|八幡宮|天満宮|shrine|jinja|jingu|jingū|taisha|sanctuaire/i.test(n)) return 'jinja';
  if (/寺|院|temple|-ji\b|dera\b|tera\b/i.test(n)) return 'tera';
  return '';
}

function parsePlace(r) {
  const a = r.address || {}, nd = r.namedetails || {};
  const iso = a['ISO3166-2-lvl4'] || a['ISO3166-2-lvl3'] || '';
  let prefecture = '';
  const m = iso.match(/^JP-(\d\d)$/);
  if (m) prefecture = PREFECTURES[+m[1] - 1]?.fr || '';
  if (!prefecture) prefecture = matchPrefecture([a.province, a.state, r.display_name].join(' '));
  const cjk = s => /[぀-ヿ一-鿿]/.test(s || '');
  const name = nd['name:fr'] || nd['name:en'] || nd['name:ja-Latn'] || (!cjk(r.name) ? r.name : '') || '';
  const nameJp = nd['name:ja'] || (cjk(nd.name) ? nd.name : '') || (cjk(r.name) ? r.name : '');
  return {
    lat: +r.lat, lng: +r.lon,
    name, nameJp, prefecture,
    city: a.city || a.town || a.village || a.municipality || a.county || '',
    kind: guessKind(r),
    label: r.name || r.display_name.split(',')[0],
    address: r.display_name,
    // Lien vers la fiche Wikidata / Commons de CE lieu précis (sert à trouver sa photo)
    wikidata: /^Q\d+$/.test(r.extratags?.wikidata || '') ? r.extratags.wikidata : '',
    commons: /^File:/i.test(r.extratags?.wikimedia_commons || '') ? r.extratags.wikimedia_commons : '',
    isWorship: ['place_of_worship', 'religious', 'shrine', 'temple'].includes(r.type) || !!r.extratags?.religion,
  };
}

async function searchPlace(q) {
  const url = `${NOMI}/search?format=jsonv2&addressdetails=1&namedetails=1&extratags=1&limit=8&countrycodes=jp&accept-language=fr&q=${encodeURIComponent(q)}`;
  const r = await fetch(url, { headers: { Accept: 'application/json' } });
  if (!r.ok) throw new Error('search');
  return (await r.json()).map(parsePlace);
}

async function reversePlace(lat, lng) {
  const url = `${NOMI}/reverse?format=jsonv2&addressdetails=1&namedetails=1&extratags=1&zoom=18&accept-language=fr&lat=${lat}&lon=${lng}`;
  const r = await fetch(url, { headers: { Accept: 'application/json' } });
  if (!r.ok) throw new Error('reverse');
  const j = await r.json();
  return j && !j.error ? parsePlace(j) : null;
}

/* ---------- Photo du temple (Wikimedia Commons) ----------
   On n'utilise que la photo officiellement liée au lieu choisi dans OpenStreetMap
   (son identifiant Wikidata ou Commons), jamais une recherche par nom :
   la photo correspond donc forcément au bon temple. */
const stripHtml = h => { const d = document.createElement('div'); d.innerHTML = h || ''; return d.textContent.trim(); };

async function findTemplePhoto({ wikidata, commons }) {
  let file = commons ? commons.replace(/^File:/i, '') : '';
  if (!file && wikidata) {
    const r = await fetch(`https://www.wikidata.org/w/api.php?action=wbgetclaims&entity=${wikidata}&property=P18&format=json&origin=*`);
    const j = await r.json();
    file = j.claims?.P18?.[0]?.mainsnak?.datavalue?.value || '';
  }
  if (!file) return null;
  const r = await fetch(`https://commons.wikimedia.org/w/api.php?action=query&titles=${encodeURIComponent('File:' + file)}&prop=imageinfo&iiprop=url|extmetadata&iiurlwidth=1400&format=json&origin=*`);
  const j = await r.json();
  const info = Object.values(j.query?.pages || {})[0]?.imageinfo?.[0];
  if (!info?.thumburl) return null;
  const img = await fetch(info.thumburl);
  if (!img.ok) return null;
  const blob = await compress(await img.blob());
  const md = info.extmetadata || {};
  return {
    blob,
    credit: {
      author: stripHtml(md.Artist?.value).slice(0, 80),
      license: stripHtml(md.LicenseShortName?.value),
      url: info.descriptionurl,
    },
  };
}

// Pour les temples importés avec un identifiant Wikidata mais sans photo
let filling = false;
async function autoFillPhotos() {
  if (filling || !navigator.onLine) return;
  filling = true;
  try {
    for (const t of S.temples.filter(x => !x.photoId && x.wikidata && !x.photoTried)) {
      let found = null;
      try { found = await findTemplePhoto({ wikidata: t.wikidata }); } catch { continue; }
      const cur = await db.get('temples', t.id);
      if (!cur || cur.photoId) continue;
      cur.photoTried = true;
      if (found) {
        cur.photoId = db.uid();
        cur.photoCredit = found.credit;
        await db.put('photos', { id: cur.photoId, blob: found.blob, createdAt: Date.now() });
      }
      await db.put('temples', cur);
      await load();
      if (!sheets.length) render();
    }
  } finally { filling = false; }
}

/* ---------- Carte ---------- */
let map = null, fitted = false;
// Fond de carte : OpenFreeMap (vectoriel), allégé, noms en français, avec relief
const STYLE_URL = 'https://tiles.openfreemap.org/styles/liberty';
const DEM_URL = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png';
const FALLBACK_TILES = 'https://{s}.tile.openstreetmap.fr/osmfr/{z}/{x}/{y}.png';
const ATTR = '<a href="https://openfreemap.org">OpenFreeMap</a> © <a href="https://www.openmaptiles.org/">OpenMapTiles</a> © <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>';
const JAPAN = [[30.8, 129.4], [45.6, 145.9]];
const JAPAN_LIMITS = [[23.5, 121.5], [46.5, 150.5]];

function softenStyle(st) {
  const drop = /building-3d|highway-shield|road_shield|one_way|hatching|highway-name-path|poi_r20|poi_r7/;
  const roadWhite = /trunk_primary|secondary_tertiary|minor|street|service|link/;
  st.layers = st.layers.filter(l => !drop.test(l.id)).map(l => {
    const id = l.id;
    let mz = l.minzoom || 0;
    if (/service_track|path_pedestrian|street|_link|minor/.test(id)) mz = Math.max(mz, 13);
    else if (/secondary_tertiary/.test(id)) mz = Math.max(mz, 11);
    else if (/trunk_primary/.test(id)) mz = Math.max(mz, 7);
    else if (/rail/.test(id)) mz = Math.max(mz, 11);
    if (/^tunnel_/.test(id)) mz = Math.max(mz, 12);
    if (/^landuse_(?!residential)/.test(id) || /aeroway/.test(id)) mz = Math.max(mz, 12);
    if (id === 'landuse_residential') mz = Math.max(mz, 10);
    if (id === 'label_village') mz = 11;
    if (id === 'label_other') mz = 15;
    if (id === 'label_town') mz = 8;
    if (id === 'poi_transit') mz = 15;
    if (mz) l.minzoom = mz;
    const p = l.paint = l.paint || {};
    if (id === 'background') p['background-color'] = '#f3f0e8';
    if (id === 'water') p['fill-color'] = '#b9d7e8';
    if (/^waterway/.test(id) && l.type === 'line') p['line-color'] = '#b9d7e8';
    if (id === 'landcover_wood') { p['fill-color'] = '#d9e6cc'; p['fill-opacity'] = 0.7; }
    if (id === 'landcover_grass' || id === 'park') { p['fill-color'] = '#e1ebd5'; p['fill-opacity'] = 0.7; }
    if (id === 'landuse_residential') { p['fill-color'] = '#ebe6dc'; p['fill-opacity'] = 0.6; }
    if (l.type === 'line' && /motorway/.test(id)) p['line-color'] = /casing/.test(id) ? '#e6c486' : '#f7d79b';
    else if (l.type === 'line' && roadWhite.test(id)) p['line-color'] = /casing/.test(id) ? '#e3ddd2' : '#ffffff';
    if (l.layout && l.layout['text-field']) {
      l.layout['text-field'] = ['coalesce', ['get', 'name:fr'], ['get', 'name:latin'], ['get', 'name']];
      if (/label_|water_name/.test(id) && !/country/.test(id)) { p['text-halo-color'] = 'rgba(255,255,255,0.9)'; p['text-halo-width'] = 1.4; }
      if (/label_(city|town|village|other)/.test(id)) p['text-color'] = '#4d453d';
    }
    return l;
  });
  st.sources.dem = { type: 'raster-dem', tiles: [DEM_URL], encoding: 'terrarium', tileSize: 256, maxzoom: 12 };
  const i = st.layers.findIndex(l => l.id === 'water');
  st.layers.splice(i, 0, {
    id: 'relief', type: 'hillshade', source: 'dem',
    paint: {
      'hillshade-exaggeration': ['interpolate', ['linear'], ['zoom'], 5, 0.4, 11, 0.35, 15, 0.12],
      'hillshade-shadow-color': '#6f655a', 'hillshade-highlight-color': '#ffffff',
      'hillshade-accent-color': '#8c8174', 'hillshade-illumination-direction': 315,
    },
  });
  return st;
}

let stylePromise = null;
function getStyle() {
  if (!stylePromise) {
    stylePromise = fetch(STYLE_URL).then(r => { if (!r.ok) throw 0; return r.json(); }).then(softenStyle)
      .catch(() => { stylePromise = null; return null; });
  }
  return stylePromise;
}

// Carte MapLibre native (rendu GPU : zoom fluide), limitée au Japon
const llb = b => [[b[0][1], b[0][0]], [b[1][1], b[1][0]]];   // [[lat,lng],[lat,lng]] -> [[lng,lat],[lng,lat]]
const BLANK_STYLE = { version: 8, sources: {}, layers: [{ id: 'bg', type: 'background', paint: { 'background-color': '#f3f0e8' } }] };
const FALLBACK_STYLE = {
  version: 8,
  sources: { osm: { type: 'raster', tiles: ['a', 'b', 'c'].map(x => FALLBACK_TILES.replace('{s}', x)), tileSize: 256, maxzoom: 19,
    attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> · OSM France' } },
  layers: [{ id: 'osm', type: 'raster', source: 'osm' }],
};

function createMap(el, opts = {}) {
  const m = new maplibregl.Map({
    container: el, style: BLANK_STYLE, bounds: llb(JAPAN), maxBounds: llb(JAPAN_LIMITS),
    minZoom: 3, maxZoom: 18, dragRotate: false, pitchWithRotate: false, touchPitch: false,
    attributionControl: false, fadeDuration: 0, pixelRatio: Math.min(window.devicePixelRatio || 1, 2), ...opts,
  });
  m.touchZoomRotate.disableRotation();
  m.keyboard.disableRotation?.();
  m.addControl(new maplibregl.AttributionControl({ compact: true }), 'bottom-right');
  getStyle().then(style => {
    if (!el.isConnected && typeof el !== 'string') return;
    m.setStyle(style ? structuredClone(style) : FALLBACK_STYLE);
  });
  return m;
}

// Zoom à partir duquel l'épingle complète s'affiche (sinon un simple point)
const pinZoom = t => t.toat ? 0 : ({ 4: 6, 3: 7.5, 2: 9 })[t.rating || 0] ?? 11;

function pinEl(t) {
  const d = document.createElement('div');
  d.className = `pin-wrap${t.toat ? ' is-toat' : ''}`;
  d.innerHTML = `<div class="pin"><span>${kindMark(t.kind)}</span></div><i class="pin-dot"></i>`;
  if (t.photoId) thumbURL(t.photoId, 160).then(u => {
    if (u) $('.pin', d).innerHTML = `<img src="${u}" alt="">`;
  });
  return d;
}

function updatePinModes() {
  if (!map) return;
  const z = map.getZoom();
  markerObjs.forEach(mk => mk.getElement().classList.toggle('as-dot', z < +mk.getElement().dataset.minz));
}

function mapTemples() {
  const k = S.mapKind;
  return S.temples.filter(t => hasLL(t) && (
    k === 'all' || (k === 'toat' ? t.toat : S.purchases.some(p => p.templeId === t.id && p.item === k))));
}

function boundsOf(ts) {
  const lats = ts.map(t => t.lat), lngs = ts.map(t => t.lng);
  return [[Math.min(...lngs), Math.min(...lats)], [Math.max(...lngs), Math.max(...lats)]];
}

function fitAll(animate = true) {
  if (!map) return;
  const ts = mapTemples();
  const opt = { padding: 50, maxZoom: 13, duration: animate ? 600 : 0 };
  map.fitBounds(ts.length ? boundsOf(ts) : llb(JAPAN), opt);
}

let markerObjs = [], lastPinTap = 0;
function renderMap() {
  const empty = $('#map-empty');
  if (!window.maplibregl) {
    empty.hidden = false;
    empty.innerHTML = `<p>La carte a besoin d'internet pour se charger la première fois.</p><button class="btn" onclick="location.reload()">Réessayer</button>`;
    return;
  }
  if (!map) {
    map = createMap('map');
    map.on('click', () => { if (Date.now() - lastPinTap > 400) hidePeek(); });
    map.on('zoom', updatePinModes);
  }
  requestAnimationFrame(() => map.resize());
  markerObjs.forEach(mk => mk.remove());
  const ts = mapTemples();
  markerObjs = ts.sort((a, b) => (a.toat ? 1 : 0) - (b.toat ? 1 : 0)).map(t => {
    const el = pinEl(t);
    el.title = t.name;
    el.dataset.minz = pinZoom(t);
    el.addEventListener('click', e => { e.stopPropagation(); lastPinTap = Date.now(); showPeek(t.id); });
    return new maplibregl.Marker({ element: el, anchor: 'bottom' }).setLngLat([t.lng, t.lat]).addTo(map);
  });
  updatePinModes();
  const noPos = S.temples.filter(t => !hasLL(t)).length;
  if (!S.temples.length) {
    empty.hidden = false;
    empty.innerHTML = `<p><b>Ta carte est vide.</b><br>Touche <span class="seal-inline">＋</span> pour ajouter ton premier temple.</p>`;
  } else if (noPos) {
    empty.hidden = false;
    empty.innerHTML = `<a href="#/list" class="chip">${noPos} temple${noPos > 1 ? 's' : ''} sans position</a>`;
  } else empty.hidden = true;

  if (S.focusPref) {
    const bnd = PREF_BOUNDS[prefIndex(S.focusPref) + 1];
    S.focusPref = null; fitted = true;
    if (bnd) requestAnimationFrame(() => map.fitBounds(llb(bnd), { padding: 20, duration: 0 }));
  } else if (S.focus) {
    const t = S.temples.find(x => x.id === S.focus);
    S.focus = null; fitted = true;
    if (t && hasLL(t)) { requestAnimationFrame(() => map.jumpTo({ center: [t.lng, t.lat], zoom: 14 })); showPeek(t.id); }
  } else if (!fitted && ts.length) { requestAnimationFrame(() => fitAll(false)); fitted = true; }
}

function showPeek(id) {
  const t = S.temples.find(x => x.id === id);
  if (!t) return;
  const i = info(t);
  const el = $('#peek');
  el.hidden = false;
  el.innerHTML = `
    <a class="peek-card" href="#/temple/${t.id}">
      ${i.cover ? `<div class="cover"><img data-photo="${i.cover}" alt=""></div>` : `<div class="cover cover-empty k-${t.kind}">${kindMark(t.kind)}</div>`}
      <div class="peek-main">
        <div class="peek-title"><b>${esc(t.name)}</b>${t.toat ? toatBadge(t) : ''}</div>
        ${t.nameJp ? `<div class="jp">${esc(t.nameJp)}</div>` : ''}
        <div class="row">${stars(t.rating)}<span class="muted">${esc(place(t))}</span></div>
        <div class="row tags"><span class="mini-tags">${itemChips(i.ps)}</span>${i.total ? `<span class="price">${yen(i.total)}</span>` : ''}</div>
      </div>
      <span class="chev">›</span>
    </a>`;
  hydratePhotos(el);
}
function hidePeek() { $('#peek').hidden = true; }

function pickOnMap(start, kind) {
  return new Promise(res => {
    let result = null;
    const sh = openSheet(`
      <header class="sheet-head"><button class="icon-btn" data-close aria-label="Fermer">✕</button>
        <h2>Placer le temple</h2><button class="btn small primary" data-ok>Valider</button></header>
      <div class="picker"><div class="picker-map"></div></div>`, 'full');
    if (!window.maplibregl) {
      $('.picker-map', sh).innerHTML = '<p class="pad">La carte n\'est pas disponible hors connexion.</p>';
      sh.parentElement._onClose = () => res(null);
      return;
    }
    const m = createMap($('.picker-map', sh));
    m.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');
    const others = S.temples.filter(hasLL);
    if (start) m.jumpTo({ center: [start[1], start[0]], zoom: 15 });
    else if (map && S.temples.length) m.jumpTo({ center: map.getCenter(), zoom: Math.max(map.getZoom(), 5) });
    else if (others.length) m.jumpTo({ center: [others.at(-1).lng, others.at(-1).lat], zoom: 11 });
    let mk = null;
    const put = ll => {
      if (mk) mk.setLngLat(ll);
      else mk = new maplibregl.Marker({ element: pinEl({ kind }), anchor: 'bottom', draggable: true }).setLngLat(ll).addTo(m);
      $('[data-ok]', sh).disabled = false;
    };
    if (start) put([start[1], start[0]]);
    else $('[data-ok]', sh).disabled = true;
    m.on('click', e => put(e.lngLat));
    setTimeout(() => m.resize(), 300);
    $('[data-ok]', sh).addEventListener('click', () => {
      if (mk) { const p = mk.getLngLat(); result = { lat: p.lat, lng: p.lng }; }
      closeSheet();
    });
    sh.parentElement._onClose = () => { m.remove(); res(result); };
  });
}

/* ---------- Liste ---------- */
function yearsPresent() {
  return [...new Set(S.purchases.map(p => (p.date || '').slice(0, 4)).filter(Boolean))].sort().reverse();
}

function filteredTemples() {
  const f = S.f, q = norm(f.q).trim();
  let list = S.temples.map(info).filter(t => {
    if (f.pref && t.prefecture !== f.pref) return false;
    if (f.city && t.city !== f.city) return false;
    if (f.kind && t.kind !== f.kind) return false;
    if (f.item && !t.items.includes(f.item)) return false;
    if (f.year && !t.ps.some(p => (p.date || '').startsWith(f.year))) return false;
    if (f.rating && (t.rating || 0) < +f.rating) return false;
    if (f.toat && !t.toat) return false;
    if (q) {
      const hay = norm([t.name, t.nameJp, t.city, t.prefecture, prefJa(t.prefecture), t.comment,
        ...t.ps.map(p => p.note), ...t.ps.map(p => ITEMS[p.item]?.label)].join(' '));
      if (!q.split(/\s+/).every(w => hay.includes(w))) return false;
    }
    return true;
  });
  const dateOf = t => t.lastDate || new Date(t.createdAt || 0).toISOString().slice(0, 10);
  const cmp = {
    recent: (a, b) => dateOf(b).localeCompare(dateOf(a)),
    old: (a, b) => (a.firstDate || dateOf(a)).localeCompare(b.firstDate || dateOf(b)),
    rating: (a, b) => (b.toat - a.toat) || ((b.rating || 0) - (a.rating || 0)) || dateOf(b).localeCompare(dateOf(a)),
    rating_asc: (a, b) => (a.toat - b.toat) || ((a.rating || 0) - (b.rating || 0)) || dateOf(b).localeCompare(dateOf(a)),
    spent: (a, b) => b.total - a.total,
    cheap: (a, b) => a.total - b.total,
    name: (a, b) => a.name.localeCompare(b.name, 'fr'),
    pref: (a, b) => prefIndex(a.prefecture) - prefIndex(b.prefecture) || a.name.localeCompare(b.name, 'fr'),
  }[S.sort] || (() => 0);
  return list.sort(cmp);
}

function renderFilters() {
  const f = S.f;
  const prefs = [...new Set(S.temples.map(t => t.prefecture).filter(Boolean))].sort((a, b) => prefIndex(a) - prefIndex(b));
  const cities = [...new Set(S.temples.filter(t => !f.pref || t.prefecture === f.pref).map(t => t.city).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'fr'));
  const opt = (v, label, cur) => `<option value="${esc(v)}"${v === cur ? ' selected' : ''}>${esc(label)}</option>`;
  $('#filters').innerHTML = `
    <div class="grid2">
      <label class="field"><span>Préfecture</span><select data-f="pref">${opt('', 'Toutes', f.pref)}${prefs.map(p => opt(p, `${p} ${prefJa(p)}`, f.pref)).join('')}</select></label>
      <label class="field"><span>Ville</span><select data-f="city">${opt('', 'Toutes', f.city)}${cities.map(c => opt(c, c, f.city)).join('')}</select></label>
      <label class="field"><span>Temple / sanctuaire</span><select data-f="kind">${opt('', 'Tous', f.kind)}${Object.entries(KINDS).filter(([k]) => k !== 'autre').map(([k, v]) => opt(k, `${v.mark} ${v.label}`, f.kind)).join('')}</select></label>
      <label class="field"><span>Acheté</span><select data-f="item">${opt('', 'Tout', f.item)}${Object.entries(ITEMS).map(([k, v]) => opt(k, v.label, f.item)).join('')}</select></label>
      <label class="field"><span>Année</span><select data-f="year">${opt('', 'Toutes', f.year)}${yearsPresent().map(y => opt(y, y, f.year)).join('')}</select></label>
      <label class="field"><span>Note minimum</span><select data-f="rating">${opt('', 'Toutes', f.rating)}${[1, 2, 3, 4].map(n => opt(String(n), '★'.repeat(n) + ' et +', f.rating)).join('')}</select></label>
    </div>
    <div class="filters-foot">
      <label class="check"><input type="checkbox" data-f="toat"${f.toat ? ' checked' : ''}> Seulement les TOAT</label>
      <button class="btn ghost small" id="reset-filters">Tout effacer</button>
    </div>`;
}

function activeFilterCount() {
  return ['pref', 'city', 'kind', 'item', 'year', 'rating', 'toat'].filter(k => S.f[k]).length;
}

const MODE_LABEL = { ecrit: ['goshuin écrit', 'goshuins écrits'], imprime: ['goshuin imprimé', 'goshuins imprimés'], goshuincho: ['carnet', 'carnets'] };

function renderPurchaseResults(temples) {
  const byId = Object.fromEntries(temples.map(t => [t.id, t]));
  const q = norm(S.f.q).trim();
  let ps = S.purchases.filter(p => p.item === S.listMode && byId[p.templeId]
    && (!S.f.year || (p.date || '').startsWith(S.f.year)));
  const key = p => p.date || '';
  const cmp = {
    recent: (a, b) => key(b).localeCompare(key(a)),
    old: (a, b) => (key(a) || '9999').localeCompare(key(b) || '9999'),
    rating: (a, b) => (byId[b.templeId].toat - byId[a.templeId].toat) || ((byId[b.templeId].rating || 0) - (byId[a.templeId].rating || 0)),
    rating_asc: (a, b) => (byId[a.templeId].toat - byId[b.templeId].toat) || ((byId[a.templeId].rating || 0) - (byId[b.templeId].rating || 0)),
    spent: (a, b) => (Number(b.price) || 0) - (Number(a.price) || 0),
    cheap: (a, b) => (Number(a.price) || 0) - (Number(b.price) || 0),
    name: (a, b) => byId[a.templeId].name.localeCompare(byId[b.templeId].name, 'fr'),
    pref: (a, b) => prefIndex(byId[a.templeId].prefecture) - prefIndex(byId[b.templeId].prefecture),
  }[S.sort];
  if (cmp) ps.sort((a, b) => cmp(a, b) || key(b).localeCompare(key(a)));
  const total = ps.reduce((s, p) => s + (Number(p.price) || 0), 0);
  const [one, many] = MODE_LABEL[S.listMode];
  $('#list-summary').textContent = `${ps.length} ${ps.length > 1 ? many : one}${total ? ' · ' + yen(total) : ''}`;
  const el = $('#results');
  el.className = 'shots';
  if (!ps.length) {
    el.className = 'cards';
    el.innerHTML = `<div class="empty"><p>Aucun ${one} ${q || activeFilterCount() ? 'ne correspond' : 'pour l\'instant'}.</p>${q || activeFilterCount() ? '<button class="btn" data-action="reset">Effacer la recherche et les filtres</button>' : ''}</div>`;
    return;
  }
  el.innerHTML = ps.map(p => {
    const t = byId[p.templeId];
    const ph = (p.photoIds || [])[0];
    return `<a class="shot" href="#/temple/${t.id}">
      ${ph ? `<div class="shot-img"><img data-photo="${ph}" alt="" loading="lazy"></div>` : `<div class="shot-img shot-empty k-${t.kind}">${ITEMS[p.item]?.icon || ''}</div>`}
      <div class="shot-info"><b>${esc(t.name)}</b>
        <span class="muted small">${p.date ? fmtShort(p.date) : 'Date inconnue'}${p.price !== '' && p.price != null ? ` · ${yen(p.price)}` : ''}</span></div>
    </a>`;
  }).join('');
  hydratePhotos(el);
}

function renderResults() {
  $$('#list-mode button').forEach(b => b.classList.toggle('on', b.dataset.mode === S.listMode));
  const list = filteredTemples();
  if (S.listMode !== 'temples' && S.temples.length) {
    const n0 = activeFilterCount(); const fc0 = $('#filter-count'); fc0.hidden = !n0; fc0.textContent = n0;
    return renderPurchaseResults(list);
  }
  $('#results').className = 'cards';
  const n = activeFilterCount();
  const fc = $('#filter-count');
  fc.hidden = !n; fc.textContent = n;
  const total = list.reduce((s, t) => s + t.total, 0);
  const count = list.reduce((s, t) => s + t.ps.length, 0);
  $('#list-summary').textContent = S.temples.length
    ? `${list.length} temple${list.length > 1 ? 's' : ''} · ${count} achat${count > 1 ? 's' : ''}${total ? ' · ' + yen(total) : ''}`
    : '';
  const el = $('#results');
  if (!S.temples.length) {
    el.innerHTML = `<div class="empty"><div class="empty-seal">御朱印</div><p>Aucun goshuin pour l'instant.</p><button class="btn primary" data-action="add">Ajouter un temple</button></div>`;
    return;
  }
  if (!list.length) {
    el.innerHTML = `<div class="empty"><p>Aucun temple ne correspond.</p><button class="btn" data-action="reset">Effacer la recherche et les filtres</button></div>`;
    return;
  }
  el.innerHTML = list.map(t => `
    <a class="card${t.toat ? ' is-toat' : ''}" href="#/temple/${t.id}">
      ${t.cover ? `<div class="cover"><img data-photo="${t.cover}" alt="" loading="lazy"></div>` : `<div class="cover cover-empty k-${t.kind}">${kindMark(t.kind)}</div>`}
      <div class="card-main">
        <div class="card-title"><b>${esc(t.name)}</b>${t.toat ? toatBadge(t) : ''}</div>
        <div class="jp">${t.nameJp ? esc(t.nameJp) : '&nbsp;'}</div>
        <div class="muted small">${esc(place(t) || '—')}</div>
        <div class="row">${stars(t.rating)}${t.lastDate ? `<span class="muted small">${fmtShort(t.lastDate)}</span>` : ''}</div>
        <div class="row tags"><span class="mini-tags">${itemChips(t.ps)}</span>${t.total ? `<span class="price">${yen(t.total)}</span>` : ''}</div>
      </div>
    </a>`).join('');
  hydratePhotos(el);
}

function renderList() {
  $('#q').value = S.f.q;
  $('#sort').value = S.sort;
  if (!$('#filters').hidden) renderFilters();
  renderResults();
}

/* ---------- Fiche temple ---------- */
const ITEM_ORDER = { goshuincho: 0, imprime: 1, ecrit: 2, autre: 3 };
const sortForDetail = ps => [...ps].sort((a, b) =>
  ((ITEM_ORDER[a.item] ?? 9) - (ITEM_ORDER[b.item] ?? 9))
  || (a.date || '9999').localeCompare(b.date || '9999')
  || (a.createdAt || 0) - (b.createdAt || 0));

function renderDetail() {
  const t = S.temples.find(x => x.id === S.detailId);
  const el = $('.view-detail');
  if (!t) { el.innerHTML = `<div class="empty"><p>Ce temple n'existe plus.</p><a class="btn" href="#/list">Retour à la liste</a></div>`; return; }
  const i = info(t);
  const k = KINDS[t.kind] || KINDS.tera;
  el.innerHTML = `
    <div class="detail-top">
      <button class="icon-btn" data-action="back" aria-label="Retour">‹</button>
      <div class="detail-actions">
        ${hasLL(t) ? `<button class="icon-btn" data-action="show-map" aria-label="Voir sur la carte"><svg viewBox="0 0 24 24"><path d="M12 21s-7-6.2-7-11.5A7 7 0 0 1 19 9.5C19 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/></svg></button>` : ''}
        <button class="icon-btn" data-action="edit-temple" aria-label="Modifier"><svg viewBox="0 0 24 24"><path d="M4 20h4L19 9l-4-4L4 16v4zM14 6l4 4"/></svg></button>
      </div>
    </div>
    ${t.photoId
      ? `<button class="hero" data-action="view" data-ids="${t.photoId}" data-n="0"><img data-photo="${t.photoId}" alt="${esc(t.name)}"></button>
         ${t.photoCredit ? `<a class="credit" href="${esc(t.photoCredit.url)}" target="_blank" rel="noopener">Photo : ${esc(t.photoCredit.author || 'auteur inconnu')}${t.photoCredit.license ? ` · ${esc(t.photoCredit.license)}` : ''} · Wikimedia Commons</a>` : ''}`
      : `<label class="hero-empty k-${t.kind}"><span>${k.mark}</span><small>＋ Ajouter une photo du temple</small><input type="file" accept="image/*" hidden data-hero-file></label>`}
    <div class="detail-head">
      <div class="badges"><span class="kind-badge k-${t.kind}">${k.mark} ${k.label} ${k.sub}</span>${t.toat ? toatBadge(t) : ''}</div>
      <h1>${esc(t.name)}</h1>
      ${t.nameJp ? `<div class="jp big">${esc(t.nameJp)}</div>` : ''}
      <div class="muted">${esc([sameCity(t) ? '' : t.city, t.prefecture ? `${t.prefecture} ${prefJa(t.prefecture)}` : ''].filter(Boolean).join(' · ') || 'Lieu non renseigné')}</div>
      <div class="rate-line">${stars(t.rating, 'rate')}${!t.rating ? '<span class="muted small">Pas encore noté</span>' : ''}</div>
    </div>
    <div class="stat-row">
      <div><b>${i.ps.length}</b><span>achat${i.ps.length > 1 ? 's' : ''}</span></div>
      <div><b>${i.total ? yen(i.total) : '—'}</b><span>dépensé</span></div>
      <div><b>${i.firstDate ? fmtShort(i.firstDate) : '—'}</b><span>1re visite</span></div>
    </div>
    ${t.comment ? `<div class="comment">${esc(t.comment).replace(/\n/g, '<br>')}</div>` : ''}
    <h2 class="section-title">Achats</h2>
    <div class="purchases">
      ${sortForDetail(i.ps).map(p => `
        <div class="purchase${(p.photoIds || []).length ? ' has-photo' : ''}">
          ${(p.photoIds || []).length ? `<button class="p-cover" data-action="view" data-ids="${p.photoIds.join(',')}" data-n="0"><img data-photo="${p.photoIds[0]}" alt=""></button>` : ''}
          <div class="p-body">
            <div class="p-top">
              <span class="p-type"><i>${ITEMS[p.item]?.icon || '他'}</i>${ITEMS[p.item]?.label || 'Autre'}</span>
              <button class="icon-btn small" data-action="edit-purchase" data-id="${p.id}" aria-label="Modifier l'achat"><svg viewBox="0 0 24 24"><path d="M4 20h4L19 9l-4-4L4 16v4zM14 6l4 4"/></svg></button>
            </div>
            ${p.note ? `<div class="p-note">${esc(p.note)}</div>` : ''}
            <div class="p-date">${p.date ? fmtDate(p.date) : 'Date inconnue'}</div>
            ${p.bookId && S.purchases.some(b => b.id === p.bookId) ? `<a class="p-book" href="#/book/${p.bookId}/${p.id}"><i>帳</i>${esc(bookTemple(S.purchases.find(b => b.id === p.bookId))?.name || 'Carnet')}</a>` : ''}
            ${p.price !== '' && p.price != null ? `<div class="p-price">${yen(p.price)}</div>` : ''}
            ${(p.photoIds || []).length > 1 ? `<div class="p-more">${p.photoIds.slice(1).map((id, n) => `<button class="thumb" data-action="view" data-ids="${p.photoIds.join(',')}" data-n="${n + 1}"><img data-photo="${id}" alt=""></button>`).join('')}</div>` : ''}
          </div>
        </div>`).join('') || '<p class="muted pad-s">Aucun achat enregistré.</p>'}
    </div>
    <button class="btn primary wide" data-action="add-purchase">＋ Ajouter un achat</button>
    <div class="spacer"></div>`;
  hydratePhotos(el);
}

/* ---------- Collection ---------- */
async function renderCollection() {
  const el = $('.view-collection');
  const all = S.temples.map(info);
  const total = all.reduce((s, t) => s + t.total, 0);
  const goshuins = S.purchases.filter(p => p.item === 'ecrit' || p.item === 'imprime').length;
  const carnets = S.purchases.filter(p => p.item === 'goshuincho').length;
  const prefs = new Set(S.temples.map(t => t.prefecture).filter(Boolean));
  const toats = toatList();
  const last = +localStorage.getItem('lastExport') || 0;
  const days = last ? Math.floor((Date.now() - last) / 864e5) : null;
  let usage = '';
  try {
    const photos = await db.getAll('photos');
    const bytes = photos.reduce((s, p) => s + (p.blob?.size || 0), 0) + JSON.stringify([S.temples, S.purchases]).length;
    usage = `Tes données : ${(bytes / 1048576).toFixed(1)} Mo (${photos.length} photo${photos.length > 1 ? 's' : ''})`;
  } catch {}
  const persisted = await navigator.storage?.persisted?.().catch(() => false);
  el.innerHTML = `
    <h1 class="title">Collection</h1>
    <div class="stats">
      <div><b>${S.temples.length}</b><span>temples & sanctuaires</span></div>
      <div><b>${goshuins}</b><span>goshuins</span></div>
      <div><b>${carnets}</b><span>carnet${carnets > 1 ? 's' : ''}</span></div>
      <button type="button" class="stat-money" data-action="toggle-currency"><b>${money(total)}</b><span>dépensés</span></button>
    </div>

    <h2 class="section-title">Préfectures visitées</h2>
    <div class="pref-map">
      <div class="pref-score"><b>${prefs.size}<small> / 47</small></b><span>${Math.round(prefs.size / 47 * 100)} % du Japon</span></div>
      <svg viewBox="${JAPAN_VIEWBOX}" role="img" aria-label="Carte des préfectures visitées">
        <path class="inset" d="${INSET}"/>
        ${PREFECTURES.map((p, n) => `<path class="pref${prefs.has(p.fr) ? ' on' : ''}" data-pref="${esc(p.fr)}" d="${PREF_PATHS[n + 1]}"><title>${esc(p.fr)} ${p.ja}</title></path>`).join('')}
      </svg>
      <div class="pref-tip" hidden></div>
    </div>

    <div class="panel backup-panel">
      <p class="small ${days === null || days > 14 ? 'warn' : 'muted'}">${days === null ? 'Aucune sauvegarde faite pour l\'instant.' : days === 0 ? 'Dernière sauvegarde : aujourd\'hui.' : `Dernière sauvegarde : il y a ${days} jour${days > 1 ? 's' : ''}.`}</p>
      <div class="btn-col">
        <button class="btn primary" data-action="export">Exporter une sauvegarde</button>
        <label class="btn">Importer une sauvegarde<input type="file" accept=".json,application/json" id="import-file" hidden></label>
      </div>
      <p class="muted small">${usage}${usage && persisted ? ' · ' : ''}${persisted ? 'stockage protégé' : ''}</p>
    </div>

    <button class="btn danger-ghost wide" data-action="wipe">Effacer toute ma collection</button>
    <div class="spacer"></div>`;
  setupPrefMap($('.pref-map', el));
}

/* ---------- Glisser-déposer pour réordonner une liste ---------- */
function setupSortable(box, itemSel, onDone) {
  if (!box) return;
  box.addEventListener('pointerdown', e => {
    const grip = e.target.closest('.grip');
    if (!grip) return;
    e.preventDefault();
    const item = grip.closest(itemSel);
    if (!item) return;
    const items = () => $$(itemSel, box);
    let y0 = e.clientY;
    item.classList.add('dragging');
    // On déplace les voisins (jamais l'élément tenu) pour ne pas perdre le doigt
    const move = ev => {
      ev.preventDefault();
      item.style.transform = `translateY(${ev.clientY - y0}px)`;
      const list = items(), i = list.indexOf(item);
      const r = item.getBoundingClientRect(), mid = r.top + r.height / 2;
      const prev = list[i - 1], next = list[i + 1];
      if (prev && mid < prev.getBoundingClientRect().top + prev.offsetHeight / 2) {
        const h = item.getBoundingClientRect().top;
        box.insertBefore(prev, item.nextSibling);
        y0 += item.getBoundingClientRect().top - h;
      } else if (next && mid > next.getBoundingClientRect().top + next.offsetHeight / 2) {
        const h = item.getBoundingClientRect().top;
        box.insertBefore(next, item);
        y0 += item.getBoundingClientRect().top - h;
      } else return;
      item.style.transform = `translateY(${ev.clientY - y0}px)`;
      items().forEach((x, n) => { const r = $('.rank', x); if (r) r.textContent = n + 1; });
    };
    const up = async () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      item.classList.remove('dragging');
      item.style.transform = '';
      await onDone(items().map(x => x.dataset.id));
    };
    window.addEventListener('pointermove', move, { passive: false });
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
  });
}

/* ---------- Onglet Carnets ---------- */
function renderBooks() {
  const el = $('.view-books');
  const bs = shelfList();
  el.innerHTML = `<h1 class="title">Carnets</h1>
    ${bs.length ? `<div class="shelf">${bs.map(b => {
      const n = bookPages(b.id).length;
      return `<div class="bk" data-id="${b.id}">
        <div class="bk-3d"><div class="bk-cover${b.photoIds?.[0] ? ' has-img' : ''}" ${b.photoIds?.[0] ? `data-bg="${b.photoIds[0]}"` : ''}>${b.photoIds?.[0] ? '' : '<span>御朱印帳</span>'}</div><div class="bk-pages"></div></div>
        <b>${esc(bookTemple(b)?.name || 'Carnet')}</b>
        <span class="muted small">${n} goshuin${n > 1 ? 's' : ''}</span>
      </div>`;
    }).join('')}</div>`
    : `<div class="empty"><div class="empty-seal">御朱印帳</div><p>Aucun carnet.</p></div>`}
    <div class="spacer"></div>`;
  $$('[data-bg]', el).forEach(d => thumbURL(d.dataset.bg, 500).then(u => { if (u) d.style.backgroundImage = `url("${u}")`; }));
  setupShelf($('.shelf', el));
}

// Toucher = ouvrir ; appui long = déplacer le carnet sur l'étagère
function setupShelf(shelf) {
  if (!shelf) return;
  let hold = null;
  shelf.addEventListener('contextmenu', e => e.preventDefault());
  shelf.addEventListener('touchmove', e => { if (hold?.drag) e.preventDefault(); }, { passive: false });
  shelf.addEventListener('pointerdown', e => {
    const bk = e.target.closest('.bk');
    if (!bk) return;
    const st = { bk, x: e.clientX, y: e.clientY, drag: false, moved: false, id: e.pointerId };
    st.timer = setTimeout(() => {
      st.drag = true; bk.classList.add('lifted'); navigator.vibrate?.(15);
      try { shelf.setPointerCapture(st.id); } catch {}
    }, 380);
    hold = st;
  });
  shelf.addEventListener('pointermove', e => {
    if (!hold || e.pointerId !== hold.id) return;
    const dx = e.clientX - hold.x, dy = e.clientY - hold.y;
    if (!hold.drag) {
      if (Math.hypot(dx, dy) > 8) { clearTimeout(hold.timer); hold.moved = true; }
      return;
    }
    e.preventDefault();
    hold.bk.style.transform = `translate(${dx}px, ${dy}px) scale(1.06)`;
    const others = $$('.bk', shelf).filter(x => x !== hold.bk);
    const over = others.find(x => { const r = x.getBoundingClientRect(); return e.clientX > r.left && e.clientX < r.right && e.clientY > r.top && e.clientY < r.bottom; });
    if (over) {
      const before = hold.bk.getBoundingClientRect();
      const list = $$('.bk', shelf);
      shelf.insertBefore(hold.bk, list.indexOf(over) > list.indexOf(hold.bk) ? over.nextSibling : over);
      const after = hold.bk.getBoundingClientRect();
      hold.x += after.left - before.left; hold.y += after.top - before.top;
      hold.bk.style.transform = `translate(${e.clientX - hold.x}px, ${e.clientY - hold.y}px) scale(1.06)`;
    }
  }, { passive: false });
  const end = async e => {
    if (!hold || e.pointerId !== hold.id) return;
    const st = hold; hold = null;
    clearTimeout(st.timer);
    if (st.drag) {
      st.bk.classList.remove('lifted'); st.bk.style.transform = '';
      for (const [n, el] of $$('.bk', shelf).entries()) {
        const p = await db.get('purchases', el.dataset.id);
        if (p && p.shelf !== n) { p.shelf = n; await db.put('purchases', p); }
      }
      await load();
    } else if (!st.moved && e.type === 'pointerup') location.hash = `#/book/${st.bk.dataset.id}`;
  };
  shelf.addEventListener('pointerup', end);
  shelf.addEventListener('pointercancel', end);
}

let bookView = null;
function renderBook() {
  const el = $('.view-book');
  const b = S.purchases.find(p => p.id === S.detailId && p.item === 'goshuincho');
  if (bookView) { bookView.destroy(); bookView = null; }
  if (!b) { el.innerHTML = `<div class="empty"><p>Ce carnet n'existe plus.</p><a class="btn" href="#/books">Carnets</a></div>`; return; }
  const gs = bookPages(b.id);
  const pages = [
    { photoId: b.photoIds?.[0], cls: 'is-cover' },
    ...gs.map(g => ({ photoId: g.photoIds?.[0], cls: g.photoIds?.length ? '' : 'is-blank', g })),
    { photoId: b.photoIds?.[1], cls: 'is-cover is-back' },
  ];
  el.innerHTML = `
    <div class="book-top">
      <button class="icon-btn" data-action="books-back" aria-label="Retour">‹</button>
      <div class="book-title"><b>${esc(bookName(b))}</b><span class="muted small book-count"></span></div>
      <button class="btn small" data-action="book-organize">Organiser</button>
    </div>
    <div class="book-stage"></div>`;
  const count = $('.book-count', el);
  const fi = S.bookFocus ? pages.findIndex(pg => pg.g?.id === S.bookFocus) : -1;
  bookView = mountAccordion($('.book-stage', el), pages, {
    start: fi > 0 ? fi : null,
    photoURL: id => thumbURL(id, 900),
    onChange: i => {
      const g = pages[i]?.g;
      count.textContent = g ? `${i} / ${gs.length} · ${bookTemple(g)?.name || ''}` : (i === 0 ? `${gs.length} goshuin${gs.length > 1 ? 's' : ''}` : 'Dos');
    },
    onTap: i => {
      const withPhoto = pages.filter(p => p.photoId);
      const k = withPhoto.indexOf(pages[i]);
      if (k >= 0) viewer(withPhoto.map(p => p.photoId), k);
    },
  });
}

function organizeBook(b) {
  const gs = bookPages(b.id);
  const sh = openSheet(`
    <header class="sheet-head"><button class="icon-btn" data-close aria-label="Fermer">✕</button>
      <h2>Organiser<small>${esc(bookName(b))}</small></h2><span style="width:36px"></span></header>
    <div class="sheet-body">
      <div class="org-list">${gs.map((g, n) => `<div class="org-item" data-id="${g.id}">
        <span class="rank">${n + 1}</span>
        <div class="org-img">${g.photoIds?.[0] ? `<img data-photo="${g.photoIds[0]}" alt="">` : ''}</div>
        <div class="org-txt"><b>${esc(bookTemple(g)?.name || '')}</b><span class="muted small">${g.date ? fmtShort(g.date) : ''}</span></div>
        <button type="button" class="icon-btn small" data-out="${g.id}" aria-label="Retirer du carnet">✕</button>
        <span class="grip" aria-label="Déplacer">☰</span>
      </div>`).join('') || '<p class="muted">Aucun goshuin.</p>'}</div>
    </div>`, 'full');
  hydratePhotos(sh);
  const saveOrder = async ids => {
    for (const [n, id] of ids.entries()) {
      const p = await db.get('purchases', id);
      if (p && p.bookPage !== n + 1) { p.bookPage = n + 1; await db.put('purchases', p); }
    }
    await load();
  };
  setupSortable($('.org-list', sh), '.org-item', saveOrder);
  sh.addEventListener('click', async e => {
    const out = e.target.closest('[data-out]');
    if (!out) return;
    const p = await db.get('purchases', out.dataset.out);
    if (!p) return;
    p.bookId = ''; delete p.bookPage;
    await db.put('purchases', p);
    out.closest('.org-item').remove();
    await saveOrder($$('.org-item', sh).map(x => x.dataset.id));
    $$('.org-item', sh).forEach((x, n) => { $('.rank', x).textContent = n + 1; });
  });
  sh.parentElement._onClose = () => { if (S.view === 'book') renderBook(); };
}

/* ---------- Carte des préfectures (Collection) ---------- */
function setupPrefMap(box) {
  if (!box) return;
  const svg = $('svg', box), tip = $('.pref-tip', box);
  const [, , BW, BH] = JAPAN_VIEWBOX.split(' ').map(Number);
  let vb = { x: 0, y: 0, w: BW, h: BH }, sel = null;
  const setVB = () => {
    vb.w = Math.min(BW, Math.max(BW / 8, vb.w)); vb.h = vb.w * BH / BW;
    vb.x = Math.min(Math.max(vb.x, 0), BW - vb.w); vb.y = Math.min(Math.max(vb.y, 0), BH - vb.h);
    svg.setAttribute('viewBox', `${vb.x} ${vb.y} ${vb.w} ${vb.h}`);
    if (sel) placeTip(sel);
  };
  const rect = () => svg.getBoundingClientRect();
  const zoomAt = (f, cx, cy) => {
    const r = rect();
    const px = vb.x + (cx - r.left) / r.width * vb.w, py = vb.y + (cy - r.top) / r.height * vb.h;
    vb.w = Math.min(BW, Math.max(BW / 8, vb.w / f)); vb.h = vb.w * BH / BW;
    vb.x = px - (cx - r.left) / r.width * vb.w; vb.y = py - (cy - r.top) / r.height * vb.h;
    setVB();
  };
  const tipText = (name, selected) => {
    const ts = S.temples.filter(t => t.prefecture === name);
    const n = S.purchases.filter(p => ts.some(t => t.id === p.templeId)).length;
    return `<b>${esc(name)}</b> ${prefJa(name)}${ts.length ? `<br><small>${ts.length} lieu${ts.length > 1 ? 'x' : ''} · ${n} achat${n > 1 ? 's' : ''}</small>` : ''}`;
  };
  const placeTip = path => {
    const r = path.getBoundingClientRect(), b = box.getBoundingClientRect();
    tip.style.left = `${Math.min(Math.max(r.left + r.width / 2 - b.left, 90), b.width - 90)}px`;
    tip.style.top = `${Math.max(r.top - b.top, 40)}px`;
  };
  const select = path => {
    $$('path.sel', svg).forEach(x => x.classList.remove('sel'));
    sel = path;
    if (!path) { tip.hidden = true; return; }
    path.classList.add('sel');
    path.parentNode.appendChild(path);   // au premier plan, pour voir son contour
    tip.innerHTML = tipText(path.dataset.pref, true);
    tip.hidden = false;
    placeTip(path);
  };
  const tap = path => {
    if (!path) return select(null);
    if (path === sel) {
      S.focusPref = path.dataset.pref;
      S.mapKind = 'all';
      $$('#map-kind button').forEach(x => x.classList.toggle('on', x.dataset.kind === 'all'));
      location.hash = '#/map';
    } else select(path);
  };
  // Souris : le nom s'affiche au survol tant que rien n'est sélectionné
  svg.addEventListener('pointermove', e => {
    if (e.pointerType !== 'mouse' || e.buttons || sel) return;
    const path = e.target.closest('path.pref');
    $$('path.hover', svg).forEach(x => x.classList.remove('hover'));
    if (!path) { tip.hidden = true; return; }
    path.classList.add('hover');
    tip.innerHTML = tipText(path.dataset.pref, false);
    tip.hidden = false;
    placeTip(path);
  });
  svg.addEventListener('pointerleave', e => {
    if (e.pointerType === 'mouse' && !sel) { tip.hidden = true; $$('path.hover', svg).forEach(x => x.classList.remove('hover')); }
  });
  svg.addEventListener('wheel', e => { e.preventDefault(); zoomAt(e.deltaY < 0 ? 1.25 : 0.8, e.clientX, e.clientY); }, { passive: false });
  // Doigts / souris : toucher, glisser, pincer
  const pts = new Map();
  let down = null, pinchD = 0;
  svg.addEventListener('pointerdown', e => {
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pts.size === 1) down = { x: e.clientX, y: e.clientY, path: e.target.closest('path.pref'), moved: false, vx: vb.x, vy: vb.y };
    if (pts.size === 2) { const [a, b] = [...pts.values()]; pinchD = Math.hypot(a.x - b.x, a.y - b.y); if (down) down.moved = true; }
    svg.setPointerCapture(e.pointerId);
  });
  svg.addEventListener('pointermove', e => {
    if (!pts.has(e.pointerId)) return;
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pts.size >= 2) {
      const [a, b] = [...pts.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      if (pinchD) zoomAt(d / pinchD, (a.x + b.x) / 2, (a.y + b.y) / 2);
      pinchD = d;
    } else if (down) {
      const dx = e.clientX - down.x, dy = e.clientY - down.y;
      if (Math.hypot(dx, dy) > 6) down.moved = true;
      if (down.moved && vb.w < BW) {
        const r = rect();
        vb.x = down.vx - dx / r.width * vb.w; vb.y = down.vy - dy / r.height * vb.h;
        setVB();
      }
    }
  });
  const up = e => {
    if (!pts.has(e.pointerId)) return;
    pts.delete(e.pointerId);
    if (pts.size < 2) pinchD = 0;
    if (pts.size === 0) {
      if (down && !down.moved) tap(down.path);
      down = null;
    } else if (pts.size === 1) {
      const [p] = [...pts.values()];
      down = { x: p.x, y: p.y, path: null, moved: true, vx: vb.x, vy: vb.y };
    }
  };
  svg.addEventListener('pointerup', up);
  svg.addEventListener('pointercancel', up);
}

/* ---------- Formulaire temple ---------- */
function templeForm(existing) {
  const isNew = !existing;
  const t = existing ? { ...existing } : { id: db.uid(), kind: 'tera', rating: 0, toat: false, createdAt: Date.now() };
  const toatOthers = toatList().filter(x => x.id !== t.id);
  const toatUsed = toatOthers.length;
  const toatFull = toatUsed >= TOAT_MAX && !t.toat;
  const sh = openSheet(`
    <header class="sheet-head"><button class="icon-btn" data-close aria-label="Fermer">✕</button>
      <h2>${isNew ? 'Nouveau temple' : 'Modifier le temple'}</h2>
      <button class="btn small primary" data-save>Enregistrer</button></header>
    <form class="sheet-body" novalidate>
      <div class="field">
        <span>Trouver le lieu</span>
        <div class="search-row"><input type="search" name="where" placeholder="Ex. Kiyomizu-dera Kyoto" enterkeyhint="search" autocomplete="off">
          <button type="button" class="btn" data-search>Chercher</button></div>
        <div class="results-box" hidden></div>
        <div class="loc-row"><span class="loc-status"></span><button type="button" class="btn ghost small" data-pick>Placer sur la carte</button></div>
      </div>
      <div class="field"><span>Photo du temple</span><div class="temple-photo"></div></div>
      <label class="field"><span>Nom</span><input name="name" placeholder="Kiyomizu-dera" autocomplete="off"><div class="dup"></div></label>
      <label class="field"><span>Nom japonais</span><input name="nameJp" lang="ja" placeholder="清水寺" autocomplete="off"></label>
      <div class="field"><span>Type</span>
        <div class="seg" data-kinds>${Object.entries(KINDS).filter(([k]) => k !== 'autre').map(([k, v]) => `<button type="button" data-kind="${k}"><b>${v.mark}</b> ${v.label} <small>${v.sub}</small></button>`).join('')}</div></div>
      <div class="grid2">
        <label class="field"><span>Préfecture</span><select name="prefecture"><option value="">—</option>${PREFECTURES.map(p => `<option value="${p.fr}">${p.fr} ${p.ja}</option>`).join('')}</select></label>
        <label class="field"><span>Ville</span><input name="city" placeholder="Kyōto" autocomplete="off"></label>
      </div>
      <div class="field"><span>Note</span><div class="rate-line" data-rating></div></div>
      <div class="toat-row">
        <label class="toat-check"><input type="checkbox" name="toat">
          <span>${toatBadge()} <b>Temple of all time</b><br><small class="muted">${toatFull ? `Les ${TOAT_MAX} places sont prises : choisis lequel il remplace.` : `${toatUsed} / ${TOAT_MAX} déjà attribuées`}</small></span></label>
        ${toatFull ? `<label class="field toat-replace" hidden><span>À la place de</span><select name="toatReplace">
          <option value="">Choisir un temple…</option>${toatOthers.map(x => `<option value="${x.id}">${esc(x.name)}</option>`).join('')}</select></label>` : ''}
      </div>
      <label class="field"><span>Commentaire</span><textarea name="comment" rows="4" placeholder="Souvenirs, accueil, anecdote…"></textarea></label>
      ${isNew ? '' : '<button type="button" class="btn danger-ghost wide" data-delete>Supprimer ce temple</button>'}
    </form>`, 'full');

  const form = $('form', sh);
  const F = n => form.elements[n];
  F('name').value = t.name || '';
  F('nameJp').value = t.nameJp || '';
  F('prefecture').value = t.prefecture || '';
  F('city').value = t.city || '';
  F('comment').value = t.comment || '';
  F('toat').checked = !!t.toat;
  const syncToat = () => { const r = $('.toat-replace', sh); if (r) r.hidden = !F('toat').checked; };
  F('toat').addEventListener('change', syncToat);

  const paintKind = () => $$('[data-kind]', sh).forEach(b => b.classList.toggle('on', b.dataset.kind === t.kind));
  const paintRating = () => {
    $('[data-rating]', sh).innerHTML = stars(t.rating, 'form-rate') + `<span class="muted small">${t.rating ? `${t.rating} / 4` : 'Pas de note'}</span>`;
  };
  const paintLoc = () => {
    $('.loc-status', sh).innerHTML = hasLL(t)
      ? `📍 Position enregistrée <small class="muted">(${t.lat.toFixed(4)}, ${t.lng.toFixed(4)})</small>`
      : '<span class="muted">Pas encore de position sur la carte</span>';
    $('[data-pick]', sh).textContent = hasLL(t) ? 'Ajuster sur la carte' : 'Placer sur la carte';
  };
  // Photo du temple : 'keep' (actuelle), 'new' (trouvée ou choisie), 'none'
  const photo = { mode: t.photoId ? 'keep' : 'none', blob: null, url: '', credit: t.photoCredit || null, auto: false, searching: false, notFound: false };
  let photoToken = 0;
  const paintPhoto = () => {
    const box = $('.temple-photo', sh);
    const src = photo.mode === 'new' ? `src="${photo.url}"` : photo.mode === 'keep' ? `data-photo="${t.photoId}"` : '';
    const file = '<input type="file" accept="image/*" hidden data-photo-file>';
    if (photo.searching) box.innerHTML = '<div class="tp-empty"><span class="muted">Recherche d\'une photo de ce lieu…</span></div>';
    else if (src) box.innerHTML = `<div class="tp-img"><img ${src} alt=""></div>
      ${photo.credit ? `<div class="credit">Photo : ${esc(photo.credit.author || 'auteur inconnu')}${photo.credit.license ? ` · ${esc(photo.credit.license)}` : ''} · Wikimedia Commons${photo.auto ? ' · <b>trouvée automatiquement</b>' : ''}</div>` : ''}
      <div class="tp-actions"><label class="btn small">Changer${file}</label><button type="button" class="btn small" data-photo-rotate>↻ Pivoter</button><button type="button" class="btn ghost small" data-photo-remove>Retirer la photo</button></div>`;
    else box.innerHTML = `<label class="tp-empty add">＋ Ajouter une photo${file}</label>
      ${photo.notFound ? '<p class="muted small">Pas de photo trouvée automatiquement pour ce lieu. Tu peux en ajouter une toi-même.</p>' : ''}`;
    hydratePhotos(box);
  };
  const autoPhoto = async p => {
    if (!p.wikidata && !p.commons) { if (photo.mode === 'none' || photo.auto) { photo.mode = 'none'; photo.auto = false; photo.notFound = true; paintPhoto(); } return; }
    t.wikidata = p.wikidata || t.wikidata;
    if (photo.mode !== 'none' && !photo.auto) return;   // ne remplace pas une photo choisie à la main
    const tok = ++photoToken;
    photo.searching = true; paintPhoto();
    let found = null;
    try { found = await findTemplePhoto(p); } catch {}
    if (tok !== photoToken) return;
    photo.searching = false;
    if (found) Object.assign(photo, { mode: 'new', blob: found.blob, url: URL.createObjectURL(found.blob), credit: found.credit, auto: true, notFound: false });
    else Object.assign(photo, { mode: 'none', blob: null, url: '', credit: null, auto: false, notFound: true });
    paintPhoto();
  };
  sh.addEventListener('change', async e => {
    if (!e.target.matches('[data-photo-file]') || !e.target.files[0]) return;
    photoToken++;
    const blob = await compress(e.target.files[0]);
    Object.assign(photo, { mode: 'new', blob, url: URL.createObjectURL(blob), credit: null, auto: false, searching: false, notFound: false });
    paintPhoto();
  });

  paintKind(); paintRating(); paintLoc(); paintPhoto();

  const applyPlace = (p, overwrite) => {
    t.lat = p.lat; t.lng = p.lng;
    const set = (n, v) => { if (v && (overwrite || !F(n).value)) F(n).value = v; };
    set('name', p.name || (overwrite ? p.label : ''));
    set('nameJp', p.nameJp);
    set('prefecture', p.prefecture);
    set('city', p.city);
    if (p.kind && (overwrite || isNew)) { t.kind = p.kind; paintKind(); }
    paintLoc();
  };

  const doSearch = async () => {
    const q = F('where').value.trim();
    const box = $('.results-box', sh);
    if (!q) return;
    box.hidden = false;
    box.innerHTML = '<p class="muted pad-s">Recherche…</p>';
    try {
      const rs = await searchPlace(q);
      box.innerHTML = rs.length
        ? rs.map((r, n) => `<button type="button" class="result" data-r="${n}"><b>${esc(r.label)}</b><small>${esc(r.address)}</small></button>`).join('')
        : '<p class="muted pad-s">Aucun résultat. Essaie un autre nom (en romaji ou en japonais), ou place le temple sur la carte.</p>';
      box.onclick = e => {
        const b = e.target.closest('[data-r]');
        if (!b) return;
        applyPlace(rs[+b.dataset.r], true);
        autoPhoto(rs[+b.dataset.r]);
        box.hidden = true;
        F('where').value = '';
        toast('Lieu trouvé, vérifie les informations');
      };
    } catch {
      box.innerHTML = '<p class="muted pad-s">La recherche a besoin d\'internet. Tu peux placer le temple sur la carte plus tard.</p>';
    }
  };

  // Doublons
  F('name').addEventListener('input', () => {
    const v = norm(F('name').value).trim();
    const d = v.length > 2 && S.temples.find(x => x.id !== t.id && (norm(x.name).includes(v) || v.includes(norm(x.name))));
    $('.dup', sh).innerHTML = d ? `Déjà dans ta collection : <a href="#/temple/${d.id}" data-goto="${d.id}">${esc(d.name)}</a>` : '';
  });

  sh.addEventListener('click', async e => {
    const b = e.target.closest('button, a');
    if (!b) return;
    if (b.dataset.goto) { e.preventDefault(); await closeSheet(); location.hash = `#/temple/${b.dataset.goto}`; return; }
    if (b.dataset.kind) { t.kind = b.dataset.kind; paintKind(); }
    else if (b.dataset.action === 'form-rate') { const v = +b.dataset.value; t.rating = t.rating === v ? 0 : v; paintRating(); }
    else if (b.hasAttribute('data-search')) doSearch();
    else if (b.hasAttribute('data-photo-rotate')) {
      const src = photo.mode === 'new' ? photo.blob : await blobOf(t.photoId);
      if (!src) return;
      const blob = await rotateBlob(src);
      Object.assign(photo, { mode: 'new', blob, url: URL.createObjectURL(blob) });
      paintPhoto();
    }
    else if (b.hasAttribute('data-photo-remove')) { photoToken++; Object.assign(photo, { mode: 'none', blob: null, url: '', credit: null, auto: false, notFound: false }); paintPhoto(); }
    else if (b.hasAttribute('data-pick')) {
      const ll = await pickOnMap(hasLL(t) ? [t.lat, t.lng] : null, t.kind);
      if (!ll) return;
      t.lat = ll.lat; t.lng = ll.lng; paintLoc();
      reversePlace(ll.lat, ll.lng).then(p => {
        if (!p) return;
        applyPlace({ ...p, lat: ll.lat, lng: ll.lng, name: p.isWorship ? p.name : '', label: '' }, false);
        if (p.isWorship) autoPhoto(p);   // seulement si l'épingle est posée sur un temple/sanctuaire connu
      }).catch(() => {});
    }
    else if (b.hasAttribute('data-delete')) {
      const n = S.purchases.filter(p => p.templeId === t.id).length;
      const ok = await ask('Supprimer ce temple ?', `${esc(t.name)} et ${n ? `ses ${n} achat${n > 1 ? 's' : ''} (avec les photos)` : 'sa fiche'} seront effacés définitivement de ce téléphone.`,
        [{ label: 'Supprimer définitivement', value: true, cls: 'danger' }]);
      if (!ok) return;
      await db.deleteTemple(t.id);
      await load();
      await closeSheet();
      toast('Temple supprimé');
      location.hash = '#/list';
    }
    else if (b.hasAttribute('data-save')) save();
  });
  F('where').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); doSearch(); } });
  form.addEventListener('submit', e => { e.preventDefault(); });

  async function save() {
    t.name = F('name').value.trim();
    if (!t.name) { F('name').focus(); toast('Donne un nom au temple'); return; }
    t.nameJp = F('nameJp').value.trim();
    t.prefecture = F('prefecture').value;
    t.city = F('city').value.trim();
    t.comment = F('comment').value.trim();
    const wasToat = !!existing?.toat;
    t.toat = F('toat').checked;
    let replaced = null;
    if (t.toat && !wasToat) {
      if (toatOthers.length >= TOAT_MAX) {
        replaced = toatOthers.find(x => x.id === F('toatReplace')?.value);
        if (!replaced) { toast('Choisis le temple que ce TOAT remplace'); F('toatReplace')?.focus(); return; }
      }
    }
    delete t.toatRank;
    if (photo.mode === 'new') {
      if (t.photoId) { await db.del('photos', t.photoId); urlCache.delete(t.photoId); }
      t.photoId = db.uid();
      await db.put('photos', { id: t.photoId, blob: photo.blob, createdAt: Date.now() });
      urlCache.set(t.photoId, photo.url);
      t.photoCredit = photo.credit || null;
    } else if (photo.mode === 'none' && t.photoId) {
      await db.del('photos', t.photoId); urlCache.delete(t.photoId);
      delete t.photoId; delete t.photoCredit;
    }
    t.updatedAt = Date.now();
    await db.put('temples', t);
    if (replaced) {
      const r = await db.get('temples', replaced.id);
      if (r) { r.toat = false; delete r.toatRank; await db.put('temples', r); }
    }
    navigator.storage?.persist?.().catch(() => {});
    await load();
    await closeSheet();
    if (isNew) {
      location.hash = `#/temple/${t.id}`;
      setTimeout(() => purchaseForm(t.id), 150);
    } else { toast('Enregistré'); render(); }
  }
}

/* ---------- Formulaire achat ---------- */
function purchaseForm(templeId, existing, presetDate) {
  const isNew = !existing;
  const temple = S.temples.find(x => x.id === templeId);
  const p = existing
    ? { ...existing, photoIds: [...(existing.photoIds || [])] }
    : { id: db.uid(), templeId, date: presetDate || today(), item: 'ecrit', price: '', note: '', photoIds: [], createdAt: Date.now() };
  const photos = p.photoIds.map(id => ({ id, existing: true }));
  const removed = [];

  const sh = openSheet(`
    <header class="sheet-head"><button class="icon-btn" data-close aria-label="Fermer">✕</button>
      <h2>${isNew ? 'Nouvel achat' : 'Modifier l\'achat'}<small>${esc(temple?.name || '')}</small></h2>
      <button class="btn small primary" data-save>Enregistrer</button></header>
    <form class="sheet-body" novalidate>
      <div class="field"><span>Qu'avez-vous acheté ?</span>
        <div class="item-grid">${Object.entries(ITEMS).map(([k, v]) => `<button type="button" data-item="${k}"><b>${v.icon}</b>${v.label}</button>`).join('')}</div></div>
      <div class="field book-field"><span>Carnet</span><div class="book-pick">
        <button type="button" class="none" data-book="" aria-label="Aucun carnet">✕</button>
        ${booksList().filter(b => b.id !== p.id).map(b => `<button type="button" data-book="${b.id}" ${b.photoIds?.[0] ? `data-bg="${b.photoIds[0]}"` : ''} aria-label="${esc(bookName(b))}"></button>`).join('')}
      </div></div>
      <label class="field"><span>Précision <small class="muted">(facultatif)</small></span><input name="note" placeholder="Édition limitée, saisonnier…" autocomplete="off"></label>
      <div class="grid2">
        <label class="field"><span>Date</span><input type="date" name="date"></label>
        <label class="field"><span>Prix</span><div class="yen-input"><i>¥</i><input name="price" type="number" inputmode="numeric" min="0" step="1" placeholder="500"></div></label>
      </div>
      <div class="field"><span>Photos</span>
        <div class="photo-grid"></div></div>
      ${isNew ? '<button type="button" class="btn wide" data-save-more>Enregistrer et ajouter un autre achat</button>' : '<button type="button" class="btn danger-ghost wide" data-delete>Supprimer cet achat</button>'}
    </form>`, 'full');

  const form = $('form', sh);
  const F = n => form.elements[n];
  F('note').value = p.note || '';
  F('date').value = p.date || today();
  F('price').value = p.price ?? '';
  let bookSel = p.bookId ?? (isNew ? bookForDate(p.date) : '');
  const paintBook = () => $$('[data-book]', sh).forEach(b => b.classList.toggle('on', b.dataset.book === bookSel));
  $$('.book-pick [data-bg]', sh).forEach(d => thumbURL(d.dataset.bg, 200).then(u => { if (u) d.style.backgroundImage = `url("${u}")`; }));
  paintBook();
  $('.book-pick', sh).addEventListener('click', e => { const b = e.target.closest('[data-book]'); if (b) { bookSel = b.dataset.book; paintBook(); } });

  const notePh = { ecrit: 'Édition limitée, saisonnier…', imprime: 'Édition limitée, saisonnier…', goshuincho: 'Couleur, motif du carnet…', autre: 'Omamori, ema…' };
  const paintItem = () => {
    $$('[data-item]', sh).forEach(b => b.classList.toggle('on', b.dataset.item === p.item));
    F('note').placeholder = notePh[p.item] || '';
    $('.book-field', sh).hidden = !BOOKABLE.includes(p.item) || !booksList().filter(b => b.id !== p.id).length;
  };
  const paintPhotos = () => {
    const g = $('.photo-grid', sh);
    g.innerHTML = photos.map((ph, n) => `<div class="thumb">${ph.url ? `<img src="${ph.url}" alt="">` : `<img data-photo="${ph.id}" alt="">`}<button type="button" class="rm" data-rm="${n}" aria-label="Retirer">✕</button><button type="button" class="rot" data-rot="${n}" aria-label="Pivoter">↻</button><button type="button" class="crop" data-crop="${n}" aria-label="Recadrer">⛶</button></div>`).join('') +
      `<label class="thumb add-photo"><input type="file" accept="image/*" multiple hidden><span>＋<small>Photo</small></span></label>`;
    hydratePhotos(g);
    $('input[type=file]', g).addEventListener('change', async e => {
      const files = [...e.target.files];
      if (!files.length) return;
      for (const f of files) {
        try {
          const edited = await editPhoto(f);
          if (!edited) continue;
          const blob = await compress(edited);
          photos.push({ id: db.uid(), blob, url: URL.createObjectURL(blob) });
        } catch { toast('Impossible de lire une photo'); }
      }
      paintPhotos();
    });
  };
  paintItem(); paintPhotos();

  sh.addEventListener('click', async e => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.item) { p.item = b.dataset.item; paintItem(); }
    else if (b.dataset.crop != null) {
      const n = +b.dataset.crop, ph = photos[n];
      const src = ph.blob || await blobOf(ph.id);
      if (!src) return;
      const edited = await editPhoto(src);
      if (!edited) return;
      const blob = await compress(edited);
      if (ph.existing) removed.push(ph.id);
      photos[n] = { id: db.uid(), blob, url: URL.createObjectURL(blob) };
      paintPhotos();
    }
    else if (b.dataset.rot != null) {
      const n = +b.dataset.rot, ph = photos[n];
      const src = ph.blob || await blobOf(ph.id);
      if (!src) return;
      const blob = await rotateBlob(src);
      if (ph.existing) removed.push(ph.id);
      photos[n] = { id: db.uid(), blob, url: URL.createObjectURL(blob) };
      paintPhotos();
    }
    else if (b.dataset.rm != null) {
      const [ph] = photos.splice(+b.dataset.rm, 1);
      if (ph.existing) removed.push(ph.id);
      paintPhotos();
    }
    else if (b.hasAttribute('data-save')) save(false);
    else if (b.hasAttribute('data-save-more')) save(true);
    else if (b.hasAttribute('data-delete')) {
      const ok = await ask('Supprimer cet achat ?', 'L\'achat et ses photos seront effacés définitivement.', [{ label: 'Supprimer', value: true, cls: 'danger' }]);
      if (!ok) return;
      await db.deletePurchase(existing);
      await load();
      await closeSheet();
      toast('Achat supprimé');
      render();
    }
  });

  async function save(more) {
    p.note = F('note').value.trim();
    p.date = F('date').value || today();
    const pr = F('price').value;
    p.price = pr === '' ? '' : Math.max(0, Math.round(+pr));
    if (BOOKABLE.includes(p.item)) {
      const nb = bookSel;
      if (nb !== (existing?.bookId ?? null)) {
        p.bookId = nb;
        p.bookPage = nb ? Math.max(0, ...S.purchases.filter(x => x.bookId === nb && x.id !== p.id).map(x => x.bookPage || 0)) + 1 : undefined;
      }
    } else { delete p.bookId; delete p.bookPage; }
    for (const ph of photos) if (!ph.existing) await db.put('photos', { id: ph.id, blob: ph.blob, createdAt: Date.now() });
    for (const id of removed) { await db.del('photos', id); urlCache.delete(id); }
    p.photoIds = photos.map(ph => ph.id);
    photos.forEach(ph => { if (ph.url) urlCache.set(ph.id, ph.url); });
    p.updatedAt = Date.now();
    await db.put('purchases', p);
    navigator.storage?.persist?.().catch(() => {});
    await load();
    await closeSheet();
    render();
    toast('Achat enregistré');
    if (more) setTimeout(() => purchaseForm(templeId, null, p.date), 150);
  }
}

/* ---------- Sauvegarde ---------- */
const blobToDataURL = b => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsDataURL(b); });

async function exportData() {
  toast('Préparation de la sauvegarde…');
  const [temples, purchases, photos] = await Promise.all([db.getAll('temples'), db.getAll('purchases'), db.getAll('photos')]);
  const ph = [];
  for (const p of photos) ph.push({ id: p.id, createdAt: p.createdAt, data: await blobToDataURL(p.blob) });
  const json = JSON.stringify({ app: 'goshuin', version: 1, exportedAt: new Date().toISOString(), temples, purchases, photos: ph });
  const name = `goshuin-sauvegarde-${today()}.json`;
  const file = new File([json], name, { type: 'application/json' });
  let done = false;
  if (navigator.canShare?.({ files: [file] }) && /Android|iPhone|iPad/i.test(navigator.userAgent)) {
    try { await navigator.share({ files: [file], title: 'Sauvegarde Goshuin' }); done = true; }
    catch (e) { if (e.name === 'AbortError') return; }
  }
  if (!done) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(file);
    a.download = name;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 2000);
  }
  localStorage.setItem('lastExport', Date.now());
  toast('Sauvegarde exportée');
  updateBackupDot();
  if (S.view === 'collection') renderCollection();
}

async function importData(file) {
  let data;
  try { data = JSON.parse(await file.text()); } catch { toast('Ce fichier n\'est pas une sauvegarde valide'); return; }
  if (data?.app !== 'goshuin' || !Array.isArray(data.temples)) { toast('Ce fichier n\'est pas une sauvegarde Goshuin'); return; }
  const mode = await ask('Importer la sauvegarde',
    `Le fichier contient ${data.temples.length} temple(s), ${data.purchases?.length || 0} achat(s) et ${data.photos?.length || 0} photo(s)${data.exportedAt ? `, exporté le ${new Date(data.exportedAt).toLocaleDateString('fr-FR')}` : ''}.`,
    [{ label: 'Ajouter à ma collection', value: 'merge' },
     { label: 'Remplacer toute ma collection', value: 'replace', cls: 'danger' }]);
  if (!mode) return;
  toast('Import en cours…');
  const photos = [];
  for (const p of data.photos || []) {
    try { photos.push({ id: p.id, createdAt: p.createdAt, blob: await (await fetch(p.data)).blob() }); } catch {}
  }
  if (mode === 'replace') { await db.clearAll(); urlCache.clear(); }
  await db.bulkPut({ temples: data.temples, purchases: data.purchases || [], photos });
  await load();
  fitted = false;
  setTimeout(autoFillPhotos, 500);
  const n = S.temples.filter(t => t.toat).length;
  toast(n > TOAT_MAX ? `Import terminé. Attention : ${n} TOAT, le maximum est ${TOAT_MAX}.` : 'Import terminé');
  render();
}

function updateBackupDot() {
  const last = +localStorage.getItem('lastExport') || 0;
  $('#backup-dot').hidden = !(S.purchases.length && (!last || Date.now() - last > 14 * 864e5));
}

/* ---------- Navigation ---------- */
function route() {
  const [view, id, sub] = (location.hash.replace(/^#\/?/, '') || 'map').split('/');
  S.bookFocus = view === 'book' ? sub || null : null;
  S.view = ['map', 'list', 'temple', 'collection', 'books', 'book'].includes(view) ? view : 'map';
  if (S.view !== 'book' && bookView) { bookView.destroy(); bookView = null; }
  S.detailId = id || null;
  $$('.view').forEach(v => { v.hidden = v.dataset.view !== S.view; });
  $$('.tab[data-tab]').forEach(a => a.classList.toggle('on', a.dataset.tab === (S.view === 'book' ? 'books' : S.view)));
  document.body.dataset.view = S.view;
  if (S.view !== 'map') hidePeek();
  render();
  if (S.view === 'temple') window.scrollTo(0, 0);
}

function render() {
  updateBackupDot();
  if (S.view === 'map') renderMap();
  else if (S.view === 'list') renderList();
  else if (S.view === 'temple') renderDetail();
  else if (S.view === 'collection') renderCollection();
  else if (S.view === 'books') renderBooks();
  else if (S.view === 'book') renderBook();
}

/* ---------- Événements globaux ---------- */
function blockPageZoom() {
  const own = t => t.closest?.('#map, .picker-map, .viewer, .ed-stage, .pref-map');
  ['gesturestart', 'gesturechange', 'gestureend'].forEach(n => document.addEventListener(n, e => e.preventDefault(), { passive: false }));
  document.addEventListener('touchmove', e => { if (e.touches.length > 1 && !own(e.target)) e.preventDefault(); }, { passive: false });
  // le double-tap est déjà neutralisé par « touch-action: manipulation » (CSS)
}

function bind() {
  blockPageZoom();
  window.addEventListener('hashchange', route);
  $('#add-btn').addEventListener('click', () => templeForm());

  $('#map-kind').addEventListener('click', e => {
    const b = e.target.closest('[data-kind]');
    if (!b) return;
    S.mapKind = b.dataset.kind;
    $$('#map-kind button').forEach(x => x.classList.toggle('on', x === b));
    hidePeek();
    renderMap();
    fitAll();
  });
  $('#map-fit').addEventListener('click', () => fitAll());

  $('#q').addEventListener('input', e => { S.f.q = e.target.value; renderResults(); });
  $('#sort').addEventListener('change', e => { S.sort = e.target.value; localStorage.setItem('sort', S.sort); renderResults(); });
  $('#list-mode').addEventListener('click', e => {
    const b = e.target.closest('[data-mode]');
    if (!b) return;
    S.listMode = b.dataset.mode;
    renderResults();
  });
  $('#filter-toggle').addEventListener('click', e => {
    const f = $('#filters');
    f.hidden = !f.hidden;
    e.currentTarget.setAttribute('aria-expanded', String(!f.hidden));
    if (!f.hidden) renderFilters();
  });
  $('#filters').addEventListener('change', e => {
    const k = e.target.dataset.f;
    if (!k) return;
    S.f[k] = e.target.type === 'checkbox' ? e.target.checked : e.target.value;
    if (k === 'pref') S.f.city = '';
    renderFilters();
    renderResults();
  });

  const resetFilters = () => {
    S.f = { q: '', pref: '', city: '', kind: '', item: '', year: '', rating: '', toat: false };
    renderList();
  };

  document.addEventListener('click', async e => {
    if (e.target.closest('#reset-filters')) { resetFilters(); return; }
    const b = e.target.closest('[data-action]');
    if (!b || b.closest('.sheet')) return;
    const a = b.dataset.action;
    const t = S.temples.find(x => x.id === S.detailId);
    if (a === 'add') templeForm();
    else if (a === 'reset') resetFilters();
    else if (a === 'back') { if (sessionStorage.getItem('nav')) history.back(); else location.hash = '#/list'; }
    else if (a === 'edit-temple' && t) templeForm(t);
    else if (a === 'add-purchase' && t) purchaseForm(t.id);
    else if (a === 'edit-purchase') { const p = S.purchases.find(x => x.id === b.dataset.id); if (p) purchaseForm(p.templeId, p); }
    else if (a === 'show-map' && t) { S.focus = t.id; S.mapKind = 'all'; $$('#map-kind button').forEach(x => x.classList.toggle('on', x.dataset.kind === 'all')); location.hash = '#/map'; }
    else if (a === 'view') viewer(b.dataset.ids.split(','), +b.dataset.n);
    else if (a === 'rate' && t) {
      const v = +b.dataset.value;
      t.rating = t.rating === v ? 0 : v;
      t.updatedAt = Date.now();
      await db.put('temples', t);
      renderDetail();
    }
    else if (a === 'filter-pref') { resetFilters(); S.f.pref = b.dataset.pref; location.hash = '#/list'; }
    else if (a === 'export') exportData();
    else if (a === 'books-back') { if (sessionStorage.getItem('nav')) history.back(); else location.hash = '#/books'; }
    else if (a === 'book-organize') { const b = S.purchases.find(p => p.id === S.detailId); if (b) organizeBook(b); }
    else if (a === 'toggle-currency') {
      localStorage.setItem('currency', localStorage.getItem('currency') === 'eur' ? 'jpy' : 'eur');
      renderCollection();
    }
    else if (a === 'wipe') {
      const ok = await ask('Tout effacer ?', 'Tous les temples, achats et photos seront supprimés de ce téléphone. Pense à exporter une sauvegarde avant.',
        [{ label: 'Tout effacer définitivement', value: true, cls: 'danger' }]);
      if (!ok) return;
      await db.clearAll(); urlCache.clear(); await load(); fitted = false;
      toast('Collection effacée'); render();
    }
  });

  document.addEventListener('change', async e => {
    if (e.target.matches('[data-hero-file]') && e.target.files[0]) {
      const t = S.temples.find(x => x.id === S.detailId);
      if (!t) return;
      const blob = await compress(e.target.files[0]);
      t.photoId = db.uid(); delete t.photoCredit;
      await db.put('photos', { id: t.photoId, blob, createdAt: Date.now() });
      t.updatedAt = Date.now();
      await db.put('temples', t);
      await load(); renderDetail(); toast('Photo ajoutée');
      return;
    }
    if (e.target.id === 'import-file' && e.target.files[0]) { importData(e.target.files[0]); e.target.value = ''; }
  });

  // On retient qu'on a navigué dans l'app, pour que « Retour » revienne à l'écran précédent.
  window.addEventListener('hashchange', () => sessionStorage.setItem('nav', '1'));
}

/* ---------- Démarrage ---------- */
async function start() {
  bind();
  await load();
  if (!window.maplibregl && document.readyState !== 'complete') await new Promise(res => { window.addEventListener('load', res, { once: true }); setTimeout(res, 5000); });
  route();
  setTimeout(autoFillPhotos, 1500);
  refreshRate();
  if ('serviceWorker' in navigator && location.protocol === 'https:') {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }
}
start();
