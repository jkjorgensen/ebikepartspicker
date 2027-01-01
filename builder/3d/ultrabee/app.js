import {
  MODEL_CONFIG,
  VISUAL_3D_CATS,
  COLOR_SWATCHES,
  PRESETS,
  getWheelModeForPid,
  getForkPresetForPid
} from './config.js';
import { UltraBeeViewer } from './viewer.js';

const BIKE_ID = 'ultrabee';
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

const fmt = (n) => '$' + Math.round(n).toLocaleString('en-US');
const fmtExact = (n) => {
  const num = Number(n || 0);
  return Number.isInteger(num)
    ? '$' + num.toLocaleString('en-US')
    : '$' + num.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
};

// Extract real confirmed Ultra Bee bike & parts from global data.js
const BIKES = window.BIKES || [];
const CATEGORIES = window.CATEGORIES || [];
const FITMENT = window.FITMENT || {};

const bike = BIKES.find((b) => b.id === BIKE_ID) || {
  id: 'ultrabee',
  name: 'Sur-Ron Ultra Bee 24.5kW',
  price: 6399,
  msrp: 6999,
  kw: 24.5,
  weight: 195
};

function getBestOffer(opt) {
  const offers = (opt.prices || []).filter((o) => typeof o.p === 'number' && o.p > 0);
  if (!offers.length) return null;
  const inStock = offers.filter((o) => o.stock === 'in_stock');
  const pool = inStock.length ? inStock : offers;
  return pool.slice().sort((a, b) => a.p - b.p)[0];
}

// Build strictly confirmed Ultra Bee categories (no 'likely' or unconfirmed parts)
const ubCategories = [];
const partIndex = new Map();

// Order: 3D visual categories first, then major performance, then rest
const CAT_ORDER = [
  'plastics', 'wheels', 'fork', 'swingarm', 'shock',
  'motor', 'controller', 'batteries', 'brakes', 'handlebar',
  'pegs', 'seats', 'drivetrain', 'guards', 'linkage', 'tires',
  'street', 'cockpit', 'chargers', 'electrical', 'cooling', 'titanium', 'maintenance'
];

const sortedCats = CATEGORIES.slice().sort((a, b) => {
  const ia = CAT_ORDER.indexOf(a.id);
  const ib = CAT_ORDER.indexOf(b.id);
  return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
});

for (const cat of sortedCats) {
  const confirmed = [];
  for (const opt of cat.options || []) {
    if (!opt || !opt.pid) continue;
    const fRec = FITMENT[opt.pid + '|' + BIKE_ID];
    const isConfirmed =
      (Array.isArray(opt.fits) && opt.fits.includes(BIKE_ID)) ||
      (fRec && String(fRec.s || '').startsWith('confirmed'));
    if (!isConfirmed) continue;

    const best = getBestOffer(opt);
    const price = best ? best.p : 0;
    const entry = {
      pid: opt.pid,
      catId: cat.id,
      catName: cat.name,
      name: opt.name,
      price,
      stock: opt.stock || (best && best.stock) || 'unknown',
      vendor: best ? best.v : '',
      url: best ? best.url : '',
      img: opt.img || '',
      fitNote: fRec ? fRec.n : 'Confirmed Ultra Bee fitment',
      is3d: VISUAL_3D_CATS.has(cat.id)
    };
    confirmed.push(entry);
    partIndex.set(opt.pid, entry);
  }
  if (confirmed.length) {
    // Put in-stock items with valid prices first, then alphabetical
    confirmed.sort((a, b) => {
      const sa = a.stock === 'in_stock' && a.price > 0 ? 0 : 1;
      const sb = b.stock === 'in_stock' && b.price > 0 ? 0 : 1;
      if (sa !== sb) return sa - sb;
      return b.price - a.price;
    });
    ubCategories.push({
      id: cat.id,
      name: cat.name,
      is3d: VISUAL_3D_CATS.has(cat.id),
      items: confirmed
    });
  }
}

// Application state
const state = {
  tab: 'build', // mobile tabs: 'bike' | 'build' | 'total'
  activeCat: 'plastics',
  activePreset: 'stock',
  parts: {}, // { [catId]: pid }
  colors: {
    plastics: 'carbon-black',
    frame: 'oem-graphite',
    rims: 'rim-black',
    fork: 'fork-oem',
    swingarm: 'sw-oem'
  }
};

function encodeShareState() {
  const payload = {
    p: state.parts,
    c: state.colors
  };
  const json = JSON.stringify(payload);
  const b64 = btoa(unescape(encodeURIComponent(json)))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
  const u = new URL(window.location.href);
  u.searchParams.set('b', b64);
  return u.toString();
}

function tryRestoreFromUrl() {
  const u = new URL(window.location.href);
  const raw = u.searchParams.get('b');
  if (!raw) return false;
  try {
    const pad = raw.replace(/-/g, '+').replace(/_/g, '/');
    const json = decodeURIComponent(escape(atob(pad)));
    const parsed = JSON.parse(json);
    if (parsed && typeof parsed === 'object') {
      if (parsed.p && typeof parsed.p === 'object') {
        for (const [catId, pid] of Object.entries(parsed.p)) {
          if (partIndex.has(pid)) state.parts[catId] = pid;
        }
      }
      if (parsed.c && typeof parsed.c === 'object') {
        for (const k of Object.keys(state.colors)) {
          if (typeof parsed.c[k] === 'string') state.colors[k] = parsed.c[k];
        }
      }
      state.activePreset = 'custom';
      return true;
    }
  } catch (e) {
    console.warn('Invalid share state:', e);
  }
  return false;
}

function computeTotals() {
  let partsTotal = 0;
  let selectedList = [];
  for (const cat of ubCategories) {
    const pid = state.parts[cat.id];
    if (!pid) continue;
    const item = partIndex.get(pid);
    if (!item) continue;
    partsTotal += item.price;
    selectedList.push(item);
  }
  return {
    bikePrice: bike.price || 6399,
    bikeMsrp: bike.msrp || 6999,
    partsTotal,
    grandTotal: (bike.price || 6399) + partsTotal,
    selectedList
  };
}

function getPresetTotal(presetKey) {
  const pr = PRESETS[presetKey];
  if (!pr) return bike.price || 6399;
  let sum = bike.price || 6399;
  for (const pid of Object.values(pr.parts)) {
    const it = partIndex.get(pid);
    if (it) sum += it.price;
  }
  return sum;
}

function showToast(msg) {
  const el = $('#ubToast');
  if (!el) return;
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(el._t);
  el._t = setTimeout(() => el.classList.remove('show'), 2400);
}

// Initialize 3D viewer
const stageEl = $('#ubStage');
const loadBar = $('#ubLoadBar');
const loadWrap = $('#ubLoading');
const placeholderBanner = $('#ubPlaceholderBanner');

if (placeholderBanner) {
  placeholderBanner.hidden = !MODEL_CONFIG.isPlaceholder;
  placeholderBanner.textContent = MODEL_CONFIG.placeholderBanner;
}

const viewer = new UltraBeeViewer(stageEl, {
  onProgress: (pct) => {
    if (loadBar) loadBar.style.width = Math.max(12, pct) + '%';
  },
  onLoaded: () => {
    if (loadWrap) loadWrap.classList.add('done');
    syncViewer();
  },
  onError: () => {
    if (loadWrap) {
      loadWrap.innerHTML = '<div class="ub-err">Could not load 3D model. Check console for details.</div>';
    }
  }
});

function syncViewer() {
  viewer.applyState({
    parts: state.parts,
    colors: state.colors,
    wheelMode: getWheelModeForPid(state.parts.wheels)
  });
}

function applyPreset(key) {
  const pr = PRESETS[key];
  if (!pr) return;
  state.activePreset = key;
  state.parts = {};
  for (const [catId, pid] of Object.entries(pr.parts)) {
    if (partIndex.has(pid)) state.parts[catId] = pid;
  }
  state.colors = { ...pr.colors };
  syncViewer();
  renderAll();
  history.replaceState(null, '', encodeShareState());
}

function selectPart(catId, pid) {
  state.activePreset = 'custom';
  if (!pid) {
    delete state.parts[catId];
  } else {
    state.parts[catId] = pid;
    // Automatically reflect real part finish defaults on 3D swaps
    if (catId === 'fork') {
      state.colors.fork = getForkPresetForPid(pid);
    } else if (catId === 'swingarm' && pid.includes('kyvex-billet')) {
      state.colors.swingarm = 'sw-billet';
    } else if (catId === 'plastics' && pid.includes('colored-plastics') && state.colors.plastics === 'carbon-black') {
      state.colors.plastics = 'rtech-red';
    }
  }
  syncViewer();
  renderAll();
  history.replaceState(null, '', encodeShareState());
}

function selectColor(slotKey, swatchId) {
  state.activePreset = 'custom';
  state.colors[slotKey] = swatchId;
  // If user picks a colored plastics/frame wrap preview and has Stock selected, link the matching real kit
  const sw = (COLOR_SWATCHES[slotKey] || []).find((s) => s.id === swatchId);
  if (slotKey === 'plastics' && sw && sw.linkedPid && !state.parts.plastics && partIndex.has(sw.linkedPid)) {
    state.parts.plastics = sw.linkedPid;
  }
  syncViewer();
  renderAll();
  history.replaceState(null, '', encodeShareState());
}

function renderPresets() {
  const wrap = $('#ubPresets');
  if (!wrap) return;
  wrap.innerHTML = Object.values(PRESETS).map((pr) => {
    const total = getPresetTotal(pr.id);
    const on = state.activePreset === pr.id ? ' on' : '';
    return `<button type="button" class="ub-preset${on}" data-preset="${pr.id}">
      <span class="ub-preset-name">${pr.label}</span>
      <span class="ub-preset-price">${fmt(total)}</span>
    </button>`;
  }).join('');

  $$('.ub-preset', wrap).forEach((btn) => {
    btn.addEventListener('click', () => applyPreset(btn.dataset.preset));
  });
}

function renderCategoryBar() {
  const wrap = $('#ubCatBar');
  if (!wrap) return;
  wrap.innerHTML = ubCategories.map((cat) => {
    const active = state.activeCat === cat.id ? ' on' : '';
    const hasPick = state.parts[cat.id] ? ' picked' : '';
    const badge3d = cat.is3d ? '<span class="ub-cat-3d">3D</span>' : '';
    return `<button type="button" class="ub-cat${active}${hasPick}" data-cat="${cat.id}">
      ${badge3d}
      <span>${cat.name}</span>
      <span class="ub-cat-cnt">${cat.items.length}</span>
    </button>`;
  }).join('');

  $$('.ub-cat', wrap).forEach((btn) => {
    btn.addEventListener('click', () => {
      state.activeCat = btn.dataset.cat;
      renderCategoryBar();
      renderOptionsPanel();
    });
  });
}

function renderSwatchesForCategory(catId) {
  const blocks = [];
  if (catId === 'plastics') {
    blocks.push({ title: 'Plastics Color', key: 'plastics', items: COLOR_SWATCHES.plastics, note: 'RTech Colored Plastics Kit — Color preview' });
    blocks.push({ title: 'Frame Wrap Color', key: 'frame', items: COLOR_SWATCHES.frame, note: 'ECD Solid Frame Wrap — Color preview' });
  } else if (catId === 'wheels') {
    blocks.push({ title: 'Rim & Hub Anodized Color', key: 'rims', items: COLOR_SWATCHES.rims, note: 'Color preview on 3D rims & hubs' });
  } else if (catId === 'fork') {
    blocks.push({ title: 'Fork Anodized Finish', key: 'fork', items: COLOR_SWATCHES.fork, note: 'Color preview on 3D fork tubes & clamps' });
  } else if (catId === 'swingarm') {
    blocks.push({ title: 'Swingarm Finish', key: 'swingarm', items: COLOR_SWATCHES.swingarm, note: 'Color preview on 3D swingarm' });
  }
  if (!blocks.length) return '';

  return blocks.map((b) => {
    const cur = state.colors[b.key];
    const btns = b.items.map((sw) => {
      const hex = sw.hex || sw.outerHex;
      const on = cur === sw.id ? ' on' : '';
      const previewTag = sw.preview ? ' (Color preview)' : '';
      return `<button type="button" class="ub-sw${on}" data-slot="${b.key}" data-swatch="${sw.id}" title="${sw.label}${previewTag}" aria-label="${sw.label}${previewTag}">
        <span class="ub-sw-dot" style="background:${hex}"></span>
        <span class="ub-sw-lbl">${sw.label}</span>
      </button>`;
    }).join('');
    return `<div class="ub-sw-box">
      <div class="ub-sw-hd">
        <strong>${b.title}</strong>
        <span class="ub-sw-note">${b.note}</span>
      </div>
      <div class="ub-sw-row">${btns}</div>
    </div>`;
  }).join('');
}

function renderOptionsPanel() {
  const wrap = $('#ubOptions');
  if (!wrap) return;
  const cat = ubCategories.find((c) => c.id === state.activeCat) || ubCategories[0];
  if (!cat) return;

  const selectedPid = state.parts[cat.id] || null;
  const statusPill = cat.is3d
    ? '<span class="ub-mode-pill is-3d">Updates 3D bike live</span>'
    : '<span class="ub-mode-pill is-list">Shown in your build list</span>';

  const swatchHtml = renderSwatchesForCategory(cat.id);

  // Stock option card
  const stockSelected = !selectedPid ? ' selected' : '';
  const stockCard = `<button type="button" class="ub-opt${stockSelected}" data-cat="${cat.id}" data-pid="">
    <span class="ub-check" aria-hidden="true"></span>
    <span class="ub-opt-main">
      <span class="ub-opt-name">Stock OEM ${cat.name}</span>
      <span class="ub-opt-meta">Factory Sur-Ron Ultra Bee component</span>
    </span>
    <span class="ub-opt-price">Included</span>
  </button>`;

  const cards = cat.items.map((item) => {
    const sel = selectedPid === item.pid ? ' selected' : '';
    const stockBadge =
      item.stock === 'in_stock'
        ? '<span class="ub-st in">In stock</span>'
        : item.stock === 'out_of_stock'
          ? '<span class="ub-st out">Out of stock</span>'
          : '<span class="ub-st unk">Check store</span>';
    const priceLabel = item.price > 0 ? fmtExact(item.price) : 'Check store';
    const wheelTag = cat.id === 'wheels'
      ? (getWheelModeForPid(item.pid) === 'sm17'
          ? '<span class="ub-wtag">3D: 17&quot; Supermoto</span>'
          : getWheelModeForPid(item.pid) === 'dirt1821'
            ? '<span class="ub-wtag">3D: 18/21&quot; Dirt</span>'
            : '')
      : '';
    return `<button type="button" class="ub-opt${sel}" data-cat="${cat.id}" data-pid="${item.pid}">
      <span class="ub-check" aria-hidden="true"></span>
      <span class="ub-opt-main">
        <span class="ub-opt-name">${item.name}</span>
        <span class="ub-opt-meta">
          <span class="ub-fit-ok">Verified Ultra Bee fit</span>
          ${stockBadge}
          ${wheelTag}
          ${item.vendor ? '<span>' + item.vendor + '</span>' : ''}
        </span>
      </span>
      <span class="ub-opt-price">${priceLabel}</span>
    </button>`;
  }).join('');

  wrap.innerHTML = `
    <div class="ub-opt-hd">
      <div>
        <h2>${cat.name}</h2>
        <span class="ub-opt-sub">${cat.items.length} verified Ultra Bee parts</span>
      </div>
      ${statusPill}
    </div>
    ${swatchHtml}
    <div class="ub-opt-list">
      ${stockCard}
      ${cards}
    </div>
  `;

  $$('.ub-opt', wrap).forEach((btn) => {
    btn.addEventListener('click', () => selectPart(btn.dataset.cat, btn.dataset.pid));
  });
  $$('.ub-sw', wrap).forEach((btn) => {
    btn.addEventListener('click', () => selectColor(btn.dataset.slot, btn.dataset.swatch));
  });
}

function renderTotalPanel() {
  const wrap = $('#ubTotalPanel');
  if (!wrap) return;
  const t = computeTotals();

  const rows = t.selectedList.length
    ? t.selectedList.map((item) => `
      <div class="ub-sum-row">
        <div class="ub-sum-info">
          <span class="ub-sum-cat">${item.catName} ${item.is3d ? '· 3D' : '· Build list'}</span>
          <strong>${item.name}</strong>
          <div class="ub-sum-links">
            ${item.url ? `<a href="${item.url}" target="_blank" rel="noopener">View at ${item.vendor || 'store'} &rarr;</a>` : ''}
            <button type="button" class="ub-rm" data-rm-cat="${item.catId}">Remove</button>
          </div>
        </div>
        <div class="ub-sum-price">${item.price > 0 ? fmtExact(item.price) : 'Check store'}</div>
      </div>
    `).join('')
    : '<div class="ub-empty">No aftermarket parts selected yet. Pick a preset above or tap any category in Build.</div>';

  wrap.innerHTML = `
    <div class="ub-tot-card">
      <div class="ub-tot-top">
        <div>
          <span class="ub-tot-eye">BASE BIKE · VERIFIED FITMENT</span>
          <h3>${bike.name}</h3>
          <p class="ub-tot-msrp">Street price ${fmt(t.bikePrice)} · Stock MSRP ${fmt(t.bikeMsrp)} (source: data.js)</p>
        </div>
        <div class="ub-tot-bike-price">${fmt(t.bikePrice)}</div>
      </div>
      <div class="ub-sum-list">${rows}</div>
      <div class="ub-tot-foot">
        <div class="ub-tot-line"><span>Upgrades (${t.selectedList.length})</span><strong>${fmtExact(t.partsTotal)}</strong></div>
        <div class="ub-tot-line grand"><span>Build Total</span><strong>${fmtExact(t.grandTotal)}</strong></div>
      </div>
      <div class="ub-tot-actions">
        <button type="button" class="ub-btn-primary" id="ubShareBtn2">Copy Share Build Link</button>
        <button type="button" class="ub-btn-sec" id="ubResetBuildBtn">Reset to Stock</button>
      </div>
    </div>
  `;

  $$('.ub-rm', wrap).forEach((btn) => {
    btn.addEventListener('click', () => selectPart(btn.dataset.rmCat, ''));
  });
  const s2 = $('#ubShareBtn2', wrap);
  if (s2) s2.addEventListener('click', copyShareLink);
  const rb = $('#ubResetBuildBtn', wrap);
  if (rb) rb.addEventListener('click', () => applyPreset('stock'));
}

function renderStickySummary() {
  const t = computeTotals();
  const totalEl = $('#ubStickyTotal');
  const msrpEl = $('#ubStickyMsrp');
  const badgeEl = $('#ubTabTotalBadge');
  if (totalEl) totalEl.textContent = fmtExact(t.grandTotal);
  if (msrpEl) msrpEl.textContent = `MSRP ${fmt(t.bikeMsrp)} · ${t.selectedList.length} upgrade${t.selectedList.length === 1 ? '' : 's'}`;
  if (badgeEl) badgeEl.textContent = String(t.selectedList.length);
}

function setMobileTab(tab) {
  state.tab = tab;
  document.body.dataset.ubTab = tab;
  $$('.ub-tab').forEach((b) => {
    const on = b.dataset.tab === tab;
    b.classList.toggle('on', on);
    b.setAttribute('aria-selected', on ? 'true' : 'false');
  });
}

function copyShareLink() {
  const url = encodeShareState();
  history.replaceState(null, '', url);
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(url).then(() => showToast('Build link copied!'), () => showToast('Link updated in address bar'));
  } else {
    showToast('Link updated in address bar');
  }
}

function renderAll() {
  renderPresets();
  renderCategoryBar();
  renderOptionsPanel();
  renderTotalPanel();
  renderStickySummary();
}

// Wire top tabs (Bike / Build / Total)
$$('.ub-tab').forEach((btn) => {
  btn.addEventListener('click', () => setMobileTab(btn.dataset.tab));
});

// Wire viewport controls
const autoBtn = $('#ubAutoBtn');
if (autoBtn) {
  autoBtn.addEventListener('click', () => {
    const next = !viewer.autoRotate;
    viewer.setAutoRotate(next);
    autoBtn.classList.toggle('on', next);
    autoBtn.textContent = next ? 'Auto-spin: On' : 'Auto-spin: Off';
  });
  stageEl.addEventListener('ub3d-autorotate', (e) => {
    autoBtn.classList.toggle('on', !!e.detail);
    autoBtn.textContent = e.detail ? 'Auto-spin: On' : 'Auto-spin: Off';
  });
}
const resetCamBtn = $('#ubResetCamBtn');
if (resetCamBtn) resetCamBtn.addEventListener('click', () => viewer.resetCamera());
$$('.ub-cam-btn').forEach((b) => {
  b.addEventListener('click', () => viewer.setAngle(b.dataset.angle));
});

const stickyShare = $('#ubStickyShare');
if (stickyShare) stickyShare.addEventListener('click', copyShareLink);

// Initial load
tryRestoreFromUrl();
setMobileTab('build');
renderAll();

// Expose hook for QA / demo capture
window.__ub3d = {
  state,
  viewer,
  applyPreset,
  selectPart,
  selectColor,
  setMobileTab,
  encodeShareState,
  computeTotals,
  getPresetTotal,
  ubCategories
};
