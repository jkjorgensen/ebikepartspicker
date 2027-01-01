(function () {
  'use strict';

  var CONFIG = null;
  var BIKE = null;
  var PARTS_BY_PID = {};
  var CAT_PARTS = {};
  var ACTIVE_CAT = 'plastics';
  var SELECTED = []; // array of PIDs
  var WRAP_COLOR = 'volt';
  var VIEW_MODE = 'bike';
  var SHARE_FORMAT = 'story';
  var LAST_PNG_BLOB = null;
  var LAST_PNG_DATAURL = null;

  /* Exact checkFit & best logic mirroring app.js */
  function fitEvidence(pid, bikeId) {
    if (!pid || !window.FITMENT) return null;
    return window.FITMENT[pid + '|' + bikeId] || null;
  }
  function checkFit(bikeId, opt) {
    if (!opt || !opt.pid) return 'unknown';
    if (opt.hidden) return 'no_fit';
    if (opt.fits === 'universal' || !opt.fits) return 'confirmed';
    var d = fitEvidence(opt.pid, bikeId);
    if (d) {
      var ev = d.u || [], src = ev.length > 0 || !!d.ov;
      if (d.s === 'not_compatible') return 'no_fit';
      if (d.s === 'confirmed_direct_fit' && src) return 'confirmed';
      if ((d.s === 'confirmed_fit_with_adapter' || d.s === 'confirmed_fit_with_modifications') && src) return 'requires_mod';
      if (src) return 'likely_verify';
      if (opt.fits.indexOf(bikeId) === -1) return 'unknown';
    }
    if (opt.fits.indexOf(bikeId) !== -1) return 'confirmed';
    if (opt.no && opt.no.indexOf(bikeId) !== -1) return 'no_fit';
    if (opt.likely && opt.likely.indexOf(bikeId) !== -1) return 'likely_verify';
    return 'unknown';
  }
  function bestOffer(opt) {
    if (!opt.prices || !opt.prices.length) return null;
    var priced = opt.prices.filter(function (p) { return p && p.p != null; });
    var instock = priced.filter(function (p) { return p.stock === 'in_stock'; });
    var pool = instock.length ? instock : priced;
    var af = pool.filter(function (p) { return p.aff; });
    if (af.length) return af[0];
    if (!pool.length) return opt.prices[0];
    return pool.reduce(function (a, b) { return b.p < a.p ? b : a; });
  }
  function isOutOfStock(opt, offer) {
    if (opt.stock === 'out_of_stock') return true;
    if (offer && offer.stock === 'out_of_stock') return true;
    return false;
  }
  function money(n) {
    if (n == null || isNaN(n)) return '—';
    var rounded = Math.round(n * 100) / 100;
    var hasCents = Math.abs(rounded - Math.round(rounded)) > 0.001;
    return '$' + rounded.toLocaleString('en-US', {
      minimumFractionDigits: hasCents ? 2 : 0,
      maximumFractionDigits: hasCents ? 2 : 0
    });
  }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c];
    });
  }

  function buildCatalog() {
    var bikeId = CONFIG.bikeId;
    BIKE = (window.BIKES || []).find(function (b) { return b.id === bikeId; }) || { id: bikeId, name: CONFIG.bikeName, price: 4999 };
    var bySourceCat = {};
    (window.CATEGORIES || []).forEach(function (c) {
      var list = [];
      (c.options || []).forEach(function (o) {
        if (!o || !o.pid) return;
        if (checkFit(bikeId, o) !== 'confirmed') return;
        var offer = bestOffer(o);
        var oos = isOutOfStock(o, offer);
        var price = offer && offer.p != null ? Number(offer.p) : 0;
        var part = {
          pid: o.pid,
          sourceCat: c.id,
          name: o.name,
          price: price,
          vendor: offer ? offer.v : '',
          buyUrl: offer ? offer.url : '',
          aff: !!(offer && offer.aff),
          was: offer && offer.was && offer.was > price ? Number(offer.was) : null,
          stock: oos ? 'out_of_stock' : 'in_stock',
          oos: oos,
          img: o.img ? '/' + o.img.replace(/^\//, '') : '',
          partUrl: '/parts/' + c.id + '/' + o.pid + '/',
          badge: o.badge || ''
        };
        list.push(part);
      });
      bySourceCat[c.id] = list;
    });

    CONFIG.categories.forEach(function (vc) {
      var items = [];
      var seen = {};
      vc.sourceCats.forEach(function (sc) {
        (bySourceCat[sc] || []).forEach(function (p) {
          if (vc.includePids && vc.includePids.indexOf(p.pid) === -1) return;
          if (vc.excludePids && vc.excludePids.indexOf(p.pid) !== -1) return;
          if (seen[p.pid]) return;
          seen[p.pid] = true;
          var copy = Object.assign({}, p, { vcat: vc.id, vcatLabel: vc.label });
          items.push(copy);
          PARTS_BY_PID[p.pid] = copy;
        });
      });
      // Sort in-stock first, then price ascending
      items.sort(function (a, b) {
        if (a.oos !== b.oos) return a.oos ? 1 : -1;
        return (a.price || 0) - (b.price || 0);
      });
      CAT_PARTS[vc.id] = items;
    });
  }

  function getCategory(id) {
    return CONFIG.categories.find(function (c) { return c.id === id; }) || CONFIG.categories[0];
  }

  function selectedInCat(catId) {
    return SELECTED.filter(function (pid) {
      var p = PARTS_BY_PID[pid];
      return p && p.vcat === catId;
    });
  }

  function computeTotals(pids) {
    var upgrades = 0;
    var oosCount = 0;
    pids.forEach(function (pid) {
      var p = PARTS_BY_PID[pid];
      if (!p) return;
      if (p.oos) { oosCount++; return; }
      upgrades += p.price || 0;
    });
    var bikePrice = BIKE && BIKE.price ? Number(BIKE.price) : 0;
    return { upgrades: upgrades, bikePrice: bikePrice, grand: upgrades + bikePrice, oosCount: oosCount };
  }

  function togglePart(pid) {
    var p = PARTS_BY_PID[pid];
    if (!p) return;
    var idx = SELECTED.indexOf(pid);
    if (idx !== -1) {
      SELECTED.splice(idx, 1);
    } else {
      var vc = getCategory(p.vcat);
      if (!vc.multi) {
        SELECTED = SELECTED.filter(function (id) {
          var ex = PARTS_BY_PID[id];
          return !ex || ex.vcat !== vc.id;
        });
      }
      SELECTED.push(pid);
    }
    syncHash();
    renderAll();
  }

  function applyPreset(presetId) {
    var pr = CONFIG.presets.find(function (x) { return x.id === presetId; });
    if (!pr) return;
    SELECTED = (pr.pids || []).filter(function (pid) { return !!PARTS_BY_PID[pid]; });
    if (pr.wrapColor) WRAP_COLOR = pr.wrapColor;
    syncHash();
    renderAll();
  }

  function buildShareUrl() {
    var base = location.origin + location.pathname;
    if (!SELECTED.length) return base;
    var params = ['b=' + encodeURIComponent(CONFIG.bikeId), 'p=' + SELECTED.map(encodeURIComponent).join(',')];
    if (SELECTED.indexOf('ecd-wrap-lbx-solid') !== -1 && WRAP_COLOR) {
      params.push('w=' + encodeURIComponent(WRAP_COLOR));
    }
    return base + '#' + params.join('&');
  }

  function syncHash() {
    var url = buildShareUrl();
    var h = url.indexOf('#') !== -1 ? url.slice(url.indexOf('#')) : '';
    try {
      history.replaceState(null, '', h || location.pathname);
    } catch (e) {}
  }

  function loadFromHash() {
    var h = (location.hash || '').replace(/^#/, '');
    if (!h) return;
    var params = {};
    h.split('&').forEach(function (kv) {
      var i = kv.indexOf('=');
      if (i > 0) params[decodeURIComponent(kv.slice(0, i))] = decodeURIComponent(kv.slice(i + 1));
    });
    if (params.p) {
      SELECTED = params.p.split(',').filter(function (pid) { return !!PARTS_BY_PID[pid]; });
    }
    if (params.w && CONFIG.wrapColors.some(function (c) { return c.id === params.w; })) {
      WRAP_COLOR = params.w;
    }
  }

  function setViewMode(mode) {
    VIEW_MODE = mode;
    document.body.classList.remove('vb-mode-bike', 'vb-mode-build', 'vb-mode-total');
    document.body.classList.add('vb-mode-' + mode);
    document.querySelectorAll('.vb-mtab').forEach(function (b) {
      b.classList.toggle('on', b.getAttribute('data-vb-view') === mode);
    });
    if (mode === 'build') {
      var el = document.getElementById('vbBuildSection');
      if (el && window.innerWidth < 900) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    } else if (mode === 'bike') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }

  /* Renderers */
  function renderPresets() {
    var box = document.getElementById('vbPresets');
    var curKey = SELECTED.slice().sort().join(',');
    box.innerHTML = CONFIG.presets.map(function (pr) {
      var valid = (pr.pids || []).filter(function (pid) { return !!PARTS_BY_PID[pid]; });
      var t = computeTotals(valid);
      var on = valid.slice().sort().join(',') === curKey;
      return '<button type="button" class="vb-preset' + (on ? ' on' : '') + '" data-vb-preset="' + esc(pr.id) + '">' +
        '<span>' + esc(pr.label) + '</span>' +
        '<span class="vb-preset-tot">' + (t.upgrades > 0 ? '+' + money(t.upgrades) : '$0') + '</span>' +
        '</button>';
    }).join('');
  }

  function renderTabs() {
    var box = document.getElementById('vbCatTabs');
    box.innerHTML = CONFIG.categories.map(function (vc) {
      var cnt = selectedInCat(vc.id).length;
      var on = vc.id === ACTIVE_CAT;
      return '<button type="button" role="tab" aria-selected="' + (on ? 'true' : 'false') + '" class="vb-ctab' + (on ? ' on' : '') + '" data-vb-cat="' + esc(vc.id) + '">' +
        '<span>' + esc(vc.label) + '</span>' +
        '<span class="vb-ctab-cnt' + (cnt ? '' : ' zero') + '">' + cnt + '</span>' +
        '</button>';
    }).join('');
  }

  function renderStage() {
    var svg = document.getElementById('vbSvgOverlay');
    var pinsBox = document.getElementById('vbPins');
    var badge = document.getElementById('vbStageBadge');
    var note = document.getElementById('vbLayerNote');

    var svgParts = [];
    var hasColorApprox = false;

    // 1. Color approximation overlay for Frame Wrap (Decals)
    if (SELECTED.indexOf('ecd-wrap-lbx-solid') !== -1) {
      var wc = CONFIG.wrapColors.find(function (c) { return c.id === WRAP_COLOR; }) || CONFIG.wrapColors[0];
      hasColorApprox = true;
      // Exact side-profile Light Bee X main frame & battery shroud polygon on 1600x1000
      svgParts.push(
        '<polygon points="565,210 640,260 795,380 875,555 835,605 705,575 615,380 545,260" ' +
        'fill="' + wc.hex + '" fill-opacity="' + wc.opacity + '" style="mix-blend-mode:multiply"/>'
      );
      svgParts.push(
        '<polygon points="945,560 1125,525 1290,665 1265,695 1095,600 945,600" ' +
        'fill="' + wc.hex + '" fill-opacity="' + (wc.opacity * 0.85) + '" style="mix-blend-mode:multiply"/>'
      );
    }

    // 2. Color approximation overlay for Plastics / Fenders
    var plasticsSel = selectedInCat('plastics');
    if (plasticsSel.length) {
      hasColorApprox = true;
      var isCarbon = plasticsSel.some(function (pid) { return pid.indexOf('carbon') !== -1; });
      var pFill = isCarbon ? '#111111' : '#262626';
      var pOp = isCarbon ? 0.55 : 0.42;
      // Front fender + rear fender silhouettes on 1600x1000
      svgParts.push(
        '<path d="M250,315 Q380,285 495,315 Q545,355 585,405 L560,415 Q495,345 415,320 Q325,315 250,322 Z" ' +
        'fill="' + pFill + '" fill-opacity="' + pOp + '" stroke="#c6f135" stroke-width="2" stroke-opacity="0.7"/>'
      );
      svgParts.push(
        '<path d="M1160,235 Q1225,222 1275,224 L1255,238 Q1210,244 1165,252 Z" ' +
        'fill="' + pFill + '" fill-opacity="' + pOp + '" stroke="#c6f135" stroke-width="2" stroke-opacity="0.7"/>'
      );
    }

    // 3. Wheel size indicator ring if a wheelset is selected
    var wheelsSel = selectedInCat('wheels');
    var hasSupermoto = wheelsSel.some(function (pid) { return pid.indexOf('supermoto') !== -1; });
    var has1619 = wheelsSel.some(function (pid) { return pid.indexOf('16-19') !== -1 || pid.indexOf('ion') !== -1; });
    if (hasSupermoto || has1619) {
      var rF = hasSupermoto ? 185 : 210;
      var rR = hasSupermoto ? 185 : 195;
      svgParts.push(
        '<circle cx="320" cy="690" r="' + rF + '" fill="none" stroke="#c6f135" stroke-width="4" stroke-dasharray="12 8" opacity="0.85"/>' +
        '<circle cx="1280" cy="670" r="' + rR + '" fill="none" stroke="#c6f135" stroke-width="4" stroke-dasharray="12 8" opacity="0.85"/>'
      );
    }

    // 4. Active category region highlight box
    var activeCatObj = getCategory(ACTIVE_CAT);
    if (activeCatObj && activeCatObj.regionBox) {
      var rb = activeCatObj.regionBox;
      svgParts.push(
        '<rect x="' + (rb[0] * 16) + '" y="' + (rb[1] * 10) + '" width="' + (rb[2] * 16) + '" height="' + (rb[3] * 10) + '" ' +
        'rx="22" fill="#c6f135" fill-opacity="0.10" stroke="#c6f135" stroke-width="3" stroke-dasharray="10 7" stroke-opacity="0.85"/>'
      );
    }

    svg.innerHTML = svgParts.join('');

    // 5. Part-location callout pins for selected categories
    var pinHtml = [];
    CONFIG.categories.forEach(function (vc) {
      var pids = selectedInCat(vc.id);
      if (!pids.length) return;
      var firstPart = PARTS_BY_PID[pids[0]];
      var isAct = vc.id === ACTIVE_CAT;
      var ax = vc.anchor[0];
      var ay = vc.anchor[1];
      pinHtml.push(
        '<button type="button" class="vb-pin' + (isAct ? ' active' : '') + '" data-vb-pin="' + esc(vc.id) + '" ' +
        'style="left:' + ax + '%;top:' + ay + '%" title="' + esc(vc.label + ': ' + firstPart.name) + '">' +
        '<span class="vb-pin-dot"></span>' +
        '<span class="vb-pin-tag">' +
        (firstPart.img ? '<img src="' + esc(firstPart.img) + '" alt="" width="22" height="22">' : '') +
        '<span>' + esc(vc.label) + (pids.length > 1 ? ' (' + pids.length + ')' : '') + '</span>' +
        '</span></button>'
      );
    });
    pinsBox.innerHTML = pinHtml.join('');

    // Stage badge & layer note
    if (hasColorApprox) {
      badge.textContent = 'Preview: color approximation';
      badge.hidden = false;
    } else if (SELECTED.length) {
      badge.textContent = 'Part-location callouts active';
      badge.hidden = false;
    } else {
      badge.hidden = true;
    }

    if (activeCatObj) {
      var cnt = selectedInCat(activeCatObj.id).length;
      note.textContent = activeCatObj.label + ' — ' + activeCatObj.visualLabel + (cnt ? ' (' + cnt + ' selected)' : '');
    }
  }

  function renderOptions() {
    var vc = getCategory(ACTIVE_CAT);
    var items = CAT_PARTS[vc.id] || [];
    var meta = document.getElementById('vbCatMeta');
    var inStockCnt = items.filter(function (x) { return !x.oos; }).length;
    meta.innerHTML =
      '<div><strong>' + esc(vc.label) + '</strong> &middot; ' + items.length + ' confirmed parts (' + inStockCnt + ' in stock)</div>' +
      '<span>' + esc(vc.visualLabel) + (vc.multi ? ' &middot; Multi-select' : ' &middot; Pick 1') + '</span>';

    // Swatch bar for Decals frame wrap color preview
    var swBar = document.getElementById('vbSwatchBar');
    if (vc.id === 'decals') {
      swBar.hidden = false;
      swBar.innerHTML =
        '<div class="vb-swatch-hd"><strong>Wrap color preview</strong><span>Preview: color approximation</span></div>' +
        '<div class="vb-swatches">' +
        CONFIG.wrapColors.map(function (c) {
          return '<button type="button" class="vb-swatch' + (c.id === WRAP_COLOR ? ' on' : '') + '" data-vb-wrap="' + esc(c.id) + '">' +
            '<span class="vb-swatch-dot" style="background:' + esc(c.hex) + '"></span>' +
            '<span>' + esc(c.name) + '</span></button>';
        }).join('') +
        '</div>';
    } else {
      swBar.hidden = true;
      swBar.innerHTML = '';
    }

    var box = document.getElementById('vbOptions');
    if (!items.length) {
      box.innerHTML = '<div class="vb-sel-empty">No confirmed-fit parts in this category for the Sur-Ron Light Bee X.</div>';
      return;
    }

    box.innerHTML = items.map(function (p) {
      var sel = SELECTED.indexOf(p.pid) !== -1;
      var thumb = p.img
        ? '<img src="' + esc(p.img) + '" alt="" width="64" height="64" loading="lazy" decoding="async">'
        : '<span class="vb-thumb-ph">' + esc(vc.label.slice(0, 3)) + '</span>';
      var stockBadge = p.oos
        ? '<span class="vb-badge-oos">Out of stock</span>'
        : '<span class="vb-badge-fit">&#10003; Confirmed Fit</span>';
      var dropBadge = p.was ? '<span class="vb-badge-drop">Was ' + money(p.was) + '</span>' : '';
      return '<button type="button" class="vb-card' + (sel ? ' sel' : '') + (p.oos ? ' oos' : '') + '" data-vb-pid="' + esc(p.pid) + '" aria-pressed="' + (sel ? 'true' : 'false') + '">' +
        '<div class="vb-thumb">' + thumb + '</div>' +
        '<div class="vb-card-body">' +
          '<div class="vb-card-name">' + esc(p.name) + '</div>' +
          '<div class="vb-card-sub">' + esc(p.vendor || 'Verified retailer') + (p.oos ? ' &middot; Excluded from total' : ' &middot; In stock') + '</div>' +
          '<div class="vb-card-row">' +
            '<span class="vb-price">' + money(p.price) + '</span>' +
            stockBadge + dropBadge +
          '</div>' +
        '</div>' +
        '<span class="vb-check" aria-hidden="true">' +
          '<svg width="14" height="14" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M4 10.5 8 14.5 16 6.5"/></svg>' +
        '</span>' +
      '</button>';
    }).join('');
  }

  function renderSummary() {
    var t = computeTotals(SELECTED);
    document.getElementById('vbModeCount').textContent = String(SELECTED.length);
    document.getElementById('vbSumCount').textContent = String(SELECTED.length);
    document.getElementById('vbUpgradesTotal').textContent = money(t.upgrades);
    document.getElementById('vbBikePrice').textContent = money(t.bikePrice);
    document.getElementById('vbGrandTotal').textContent = money(t.grand);
    document.getElementById('vbMobLabel').textContent = 'Upgrades (' + SELECTED.length + ')';
    document.getElementById('vbMobTotal').textContent = money(t.upgrades);

    // Stock bike buy link from buy.js untouched
    var buyInfo = window.BUY_URLS && window.BUY_URLS[CONFIG.bikeId];
    var bLink = document.getElementById('vbBikeBuyLink');
    if (buyInfo && buyInfo.url && bLink) {
      bLink.href = buyInfo.url;
      bLink.textContent = (buyInfo.source || 'Buy bike') + ' →';
      bLink.rel = 'noopener' + (buyInfo.aff || /sjv\.io/.test(buyInfo.url) ? ' sponsored' : '');
    }

    var oosEl = document.getElementById('vbOosNotice');
    if (t.oosCount > 0) {
      oosEl.hidden = false;
      oosEl.textContent = t.oosCount + ' selected ' + (t.oosCount === 1 ? 'part is' : 'parts are') + ' currently out of stock and excluded from the total.';
    } else {
      oosEl.hidden = true;
    }

    var list = document.getElementById('vbSelectedList');
    if (!SELECTED.length) {
      list.innerHTML = '<li class="vb-sel-empty">Stock Sur-Ron Light Bee X. Select verified parts or pick a preset above.</li>';
      return;
    }

    list.innerHTML = SELECTED.map(function (pid) {
      var p = PARTS_BY_PID[pid];
      if (!p) return '';
      var rel = 'noopener' + (p.aff ? ' sponsored' : '');
      return '<li class="vb-sel-item">' +
        '<div class="vb-sel-thumb">' + (p.img ? '<img src="' + esc(p.img) + '" alt="" width="44" height="44">' : '') + '</div>' +
        '<div class="vb-sel-info">' +
          '<div class="vb-sel-cat">' + esc(p.vcatLabel) + (p.oos ? ' &middot; OUT OF STOCK' : '') + '</div>' +
          '<div class="vb-sel-name">' + esc(p.name) + '</div>' +
          '<div class="vb-sel-links">' +
            '<a href="' + esc(p.partUrl) + '">Part page</a>' +
            (p.buyUrl ? '<a href="' + esc(p.buyUrl) + '" target="_blank" rel="' + rel + '">Buy at ' + esc(p.vendor || 'store') + ' &rarr;</a>' : '') +
          '</div>' +
        '</div>' +
        '<div class="vb-sel-right">' +
          '<span class="vb-sel-price' + (p.oos ? ' oos' : '') + '">' + money(p.price) + '</span>' +
          '<button type="button" class="vb-rm-btn" data-vb-rm="' + esc(p.pid) + '" aria-label="Remove ' + esc(p.name) + '">&times;</button>' +
        '</div>' +
      '</li>';
    }).join('');
  }

  function renderAll() {
    renderPresets();
    renderTabs();
    renderStage();
    renderOptions();
    renderSummary();
  }

  /* Canvas Share Card Export (1080x1920 default, 1080x1350 optional — same-origin only) */
  function loadSameOriginImg(src) {
    return new Promise(function (resolve) {
      if (!src || src.indexOf('/') !== 0) { resolve(null); return; }
      var img = new Image();
      img.onload = function () { resolve(img); };
      img.onerror = function () { resolve(null); };
      img.src = src;
    });
  }

  function drawRoundedRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  function renderShareCardCanvas(format) {
    var W = 1080;
    var H = format === 'feed' ? 1350 : 1920;
    var c = document.createElement('canvas');
    c.width = W;
    c.height = H;
    var ctx = c.getContext('2d');

    // Background #F2F2F2
    ctx.fillStyle = '#F2F2F2';
    ctx.fillRect(0, 0, W, H);

    // Top dark header band
    ctx.fillStyle = '#1A1A1A';
    ctx.fillRect(0, 0, W, 130);

    // Logo bolt square
    drawRoundedRect(ctx, 48, 36, 58, 58, 12);
    ctx.fillStyle = '#2E2E2E';
    ctx.fill();
    ctx.fillStyle = '#C6F135';
    ctx.beginPath();
    ctx.moveTo(81, 43); ctx.lineTo(61, 69); ctx.lineTo(75, 69);
    ctx.lineTo(72, 87); ctx.lineTo(93, 61); ctx.lineTo(79, 61);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = '#FFFFFF';
    ctx.font = '700 34px Oswald, Inter, sans-serif';
    ctx.fillText('EBIKEPARTSPICKER.NET', 124, 72);
    ctx.fillStyle = '#C6F135';
    ctx.font = '600 20px Inter, sans-serif';
    ctx.fillText('BUILD IT VISUALLY. EVERY PART VERIFIED TO FIT.', 124, 102);

    // Title block
    ctx.fillStyle = '#222222';
    ctx.font = '700 50px Oswald, Inter, sans-serif';
    ctx.fillText('SUR-RON LIGHT BEE X BUILD', 48, 202);

    var totals = computeTotals(SELECTED);
    // Confirmed pill
    drawRoundedRect(ctx, W - 320, 158, 272, 48, 24);
    ctx.fillStyle = '#EAF4ED';
    ctx.fill();
    ctx.fillStyle = '#1C7B36';
    ctx.font = '700 22px Inter, sans-serif';
    ctx.fillText('✓ CONFIRMED FIT ONLY', W - 298, 190);

    // Bike Stage Card
    var stageX = 48, stageY = 230, stageW = W - 96;
    var stageH = format === 'feed' ? 460 : 560;
    drawRoundedRect(ctx, stageX, stageY, stageW, stageH, 24);
    var grad = ctx.createRadialGradient(stageX + stageW / 2, stageY + stageH * 0.42, 40, stageX + stageW / 2, stageY + stageH * 0.5, stageW * 0.65);
    grad.addColorStop(0, '#2E2E2E');
    grad.addColorStop(1, '#1A1A1A');
    ctx.fillStyle = grad;
    ctx.fill();

    var partsList = SELECTED.map(function (pid) { return PARTS_BY_PID[pid]; }).filter(Boolean);
    var maxItems = format === 'feed' ? 5 : 9;
    var shown = partsList.slice(0, maxItems);

    return Promise.all([
      loadSameOriginImg(CONFIG.bikeImg),
      Promise.all(shown.map(function (p) { return loadSameOriginImg(p.img); }))
    ]).then(function (res) {
      var bikeImg = res[0];
      var thumbs = res[1];

      if (bikeImg) {
        var scale = Math.min((stageW - 40) / bikeImg.width, (stageH - 40) / bikeImg.height);
        var dw = bikeImg.width * scale;
        var dh = bikeImg.height * scale;
        var dx = stageX + (stageW - dw) / 2;
        var dy = stageY + (stageH - dh) / 2;
        ctx.drawImage(bikeImg, dx, dy, dw, dh);

        // Color approximation overlay if wrap selected
        if (SELECTED.indexOf('ecd-wrap-lbx-solid') !== -1) {
          var wc = CONFIG.wrapColors.find(function (x) { return x.id === WRAP_COLOR; }) || CONFIG.wrapColors[0];
          ctx.save();
          ctx.globalCompositeOperation = 'multiply';
          ctx.fillStyle = wc.hex;
          ctx.globalAlpha = wc.opacity;
          ctx.beginPath();
          var pts = [[565,210],[640,260],[795,380],[875,555],[835,605],[705,575],[615,380],[545,260]];
          pts.forEach(function (pt, idx) {
            var px = dx + (pt[0] / 1600) * dw;
            var py = dy + (pt[1] / 1000) * dh;
            if (idx === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
          });
          ctx.closePath();
          ctx.fill();
          ctx.restore();
        }

        // Volt dots on selected regions
        CONFIG.categories.forEach(function (vc) {
          if (!selectedInCat(vc.id).length) return;
          var px = dx + (vc.anchor[0] / 100) * dw;
          var py = dy + (vc.anchor[1] / 100) * dh;
          ctx.beginPath();
          ctx.arc(px, py, 10, 0, Math.PI * 2);
          ctx.fillStyle = '#C6F135';
          ctx.fill();
          ctx.lineWidth = 3;
          ctx.strokeStyle = '#111111';
          ctx.stroke();
        });
      }

      // Totals Strip
      var totY = stageY + stageH + 24;
      var totH = 128;
      drawRoundedRect(ctx, 48, totY, W - 96, totH, 20);
      ctx.fillStyle = '#FFFFFF';
      ctx.fill();
      ctx.strokeStyle = '#E3E3E3';
      ctx.lineWidth = 2;
      ctx.stroke();

      var colW = (W - 96) / 3;
      var metrics = [
        ['UPGRADES (' + SELECTED.length + ')', money(totals.upgrades)],
        ['STOCK BIKE (MSRP)', money(totals.bikePrice)],
        ['EST. TOTAL', money(totals.grand)]
      ];
      metrics.forEach(function (m, i) {
        var mx = 48 + i * colW + 28;
        ctx.fillStyle = '#767676';
        ctx.font = '700 20px Inter, sans-serif';
        ctx.fillText(m[0], mx, totY + 46);
        ctx.fillStyle = '#222222';
        ctx.font = '700 42px "JetBrains Mono", monospace';
        ctx.fillText(m[1], mx, totY + 98);
      });

      // Selected parts list
      var listY = totY + totH + 26;
      var rowH = format === 'feed' ? 76 : 78;
      if (!shown.length) {
        drawRoundedRect(ctx, 48, listY, W - 96, 100, 16);
        ctx.fillStyle = '#FFFFFF';
        ctx.fill();
        ctx.fillStyle = '#525252';
        ctx.font = '600 26px Inter, sans-serif';
        ctx.fillText('Factory Stock Sur-Ron Light Bee X — 0 aftermarket parts selected', 80, listY + 60);
      } else {
        shown.forEach(function (p, i) {
          var ry = listY + i * (rowH + 10);
          drawRoundedRect(ctx, 48, ry, W - 96, rowH, 14);
          ctx.fillStyle = '#FFFFFF';
          ctx.fill();
          ctx.strokeStyle = '#E3E3E3';
          ctx.lineWidth = 1.5;
          ctx.stroke();

          // Thumbnail
          var th = thumbs[i];
          drawRoundedRect(ctx, 64, ry + 11, 54, 54, 10);
          ctx.fillStyle = '#F7F7F7';
          ctx.fill();
          if (th) {
            ctx.drawImage(th, 68, ry + 15, 46, 46);
          }

          ctx.fillStyle = '#767676';
          ctx.font = '700 16px Inter, sans-serif';
          ctx.fillText(p.vcatLabel.toUpperCase() + (p.oos ? ' · OUT OF STOCK' : ' · CONFIRMED FIT'), 136, ry + 30);

          ctx.fillStyle = '#222222';
          ctx.font = '700 23px Inter, sans-serif';
          var nm = p.name.length > 44 ? p.name.slice(0, 43) + '…' : p.name;
          ctx.fillText(nm, 136, ry + 60);

          ctx.textAlign = 'right';
          ctx.fillStyle = p.oos ? '#DD312E' : '#222222';
          ctx.font = '700 26px "JetBrains Mono", monospace';
          ctx.fillText(p.oos ? 'OOS' : money(p.price), W - 72, ry + 49);
          ctx.textAlign = 'left';
        });

        if (partsList.length > maxItems) {
          var moreY = listY + shown.length * (rowH + 10) + 28;
          ctx.fillStyle = '#525252';
          ctx.font = '700 22px Inter, sans-serif';
          ctx.fillText('+ ' + (partsList.length - maxItems) + ' more verified parts in this build', 54, moreY);
        }
      }

      // Footer
      ctx.fillStyle = '#1A1A1A';
      ctx.fillRect(0, H - 72, W, 72);
      ctx.fillStyle = '#C6F135';
      ctx.font = '700 24px "JetBrains Mono", monospace';
      ctx.fillText('ebikepartspicker.net/builder/visual/', 48, H - 28);
      ctx.textAlign = 'right';
      ctx.fillStyle = '#FFFFFF';
      ctx.font = '600 20px Inter, sans-serif';
      ctx.fillText('52 Bikes · 2,617 Verified Parts', W - 48, H - 28);
      ctx.textAlign = 'left';

      return new Promise(function (resolve) {
        var dataUrl = c.toDataURL('image/png');
        LAST_PNG_DATAURL = dataUrl;
        if (c.toBlob) {
          c.toBlob(function (blob) {
            LAST_PNG_BLOB = blob;
            resolve({ dataUrl: dataUrl, blob: blob });
          }, 'image/png');
        } else {
          resolve({ dataUrl: dataUrl, blob: null });
        }
      });
    });
  }

  function openShareModal() {
    var modal = document.getElementById('vbShareModal');
    modal.hidden = false;
    document.getElementById('vbShareUrlInput').value = buildShareUrl();
    updateSharePreview();
  }

  function closeShareModal() {
    document.getElementById('vbShareModal').hidden = true;
  }

  function updateSharePreview() {
    var img = document.getElementById('vbShareImg');
    var st = document.getElementById('vbShareStatus');
    st.textContent = 'Rendering ' + (SHARE_FORMAT === 'feed' ? '1080×1350' : '1080×1920') + ' PNG…';
    renderShareCardCanvas(SHARE_FORMAT).then(function (out) {
      img.src = out.dataUrl;
      st.textContent = 'Ready — ' + (SHARE_FORMAT === 'feed' ? '1080×1350 Feed PNG' : '1080×1920 Story PNG');
    });
  }

  function downloadPng() {
    if (!LAST_PNG_DATAURL) return;
    var a = document.createElement('a');
    a.href = LAST_PNG_DATAURL;
    a.download = 'light-bee-x-build-' + SHARE_FORMAT + '.png';
    document.body.appendChild(a);
    a.click();
    a.remove();
  }

  function copyShareLink(btn) {
    var url = buildShareUrl();
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(url).then(function () {
        if (btn) { var orig = btn.textContent; btn.textContent = 'Copied!'; setTimeout(function () { btn.textContent = orig; }, 1600); }
      }).catch(function () { fallbackCopy(url); });
    } else {
      fallbackCopy(url);
    }
  }
  function fallbackCopy(text) {
    var inp = document.getElementById('vbShareUrlInput');
    if (inp) { inp.value = text; inp.select(); try { document.execCommand('copy'); } catch (e) {} }
  }

  function nativeShareOrDownload() {
    var url = buildShareUrl();
    if (LAST_PNG_BLOB && navigator.share && typeof File !== 'undefined') {
      var file = new File([LAST_PNG_BLOB], 'light-bee-x-build.png', { type: 'image/png' });
      var data = { title: 'My Sur-Ron Light Bee X Build — eBikePartsPicker', text: 'Build it visually. Every part verified to fit.', url: url, files: [file] };
      if (!navigator.canShare || navigator.canShare({ files: [file] })) {
        navigator.share(data).catch(function () { downloadPng(); copyShareLink(); });
        return;
      }
    }
    downloadPng();
    copyShareLink(document.getElementById('vbCopyUrlBtn'));
  }

  function bindEvents() {
    document.getElementById('vbPresets').addEventListener('click', function (e) {
      var btn = e.target.closest('[data-vb-preset]');
      if (btn) applyPreset(btn.getAttribute('data-vb-preset'));
    });

    document.getElementById('vbCatTabs').addEventListener('click', function (e) {
      var btn = e.target.closest('[data-vb-cat]');
      if (!btn) return;
      ACTIVE_CAT = btn.getAttribute('data-vb-cat');
      renderTabs();
      renderStage();
      renderOptions();
    });

    document.getElementById('vbOptions').addEventListener('click', function (e) {
      var card = e.target.closest('[data-vb-pid]');
      if (card) togglePart(card.getAttribute('data-vb-pid'));
    });

    document.getElementById('vbSwatchBar').addEventListener('click', function (e) {
      var btn = e.target.closest('[data-vb-wrap]');
      if (!btn) return;
      WRAP_COLOR = btn.getAttribute('data-vb-wrap');
      if (SELECTED.indexOf('ecd-wrap-lbx-solid') === -1 && PARTS_BY_PID['ecd-wrap-lbx-solid']) {
        SELECTED.push('ecd-wrap-lbx-solid');
      }
      syncHash();
      renderAll();
    });

    document.getElementById('vbPins').addEventListener('click', function (e) {
      var pin = e.target.closest('[data-vb-pin]');
      if (!pin) return;
      ACTIVE_CAT = pin.getAttribute('data-vb-pin');
      renderTabs();
      renderStage();
      renderOptions();
    });

    document.getElementById('vbSelectedList').addEventListener('click', function (e) {
      var rm = e.target.closest('[data-vb-rm]');
      if (rm) togglePart(rm.getAttribute('data-vb-rm'));
    });

    document.getElementById('vbResetBtn').addEventListener('click', function () {
      applyPreset('stock');
    });

    document.getElementById('vbCollapseBtn').addEventListener('click', function () {
      var wrap = document.getElementById('vbStageWrap');
      var collapsed = wrap.classList.toggle('collapsed');
      this.textContent = collapsed ? 'Show bike' : 'Hide bike';
      this.setAttribute('aria-expanded', collapsed ? 'false' : 'true');
    });

    document.querySelectorAll('.vb-mtab').forEach(function (btn) {
      btn.addEventListener('click', function () {
        setViewMode(btn.getAttribute('data-vb-view'));
      });
    });

    document.getElementById('vbShareTop').addEventListener('click', openShareModal);
    document.getElementById('vbShareBtn').addEventListener('click', openShareModal);
    document.getElementById('vbMobShare').addEventListener('click', openShareModal);
    document.getElementById('vbMobView').addEventListener('click', function () {
      setViewMode(VIEW_MODE === 'total' ? 'build' : 'total');
    });

    document.querySelectorAll('[data-vb-close]').forEach(function (el) {
      el.addEventListener('click', closeShareModal);
    });
    document.querySelectorAll('[data-vb-fmt]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        SHARE_FORMAT = btn.getAttribute('data-vb-fmt');
        document.querySelectorAll('[data-vb-fmt]').forEach(function (b) {
          b.classList.toggle('on', b === btn);
        });
        updateSharePreview();
      });
    });
    document.getElementById('vbCopyUrlBtn').addEventListener('click', function () { copyShareLink(this); });
    document.getElementById('vbDownloadPngBtn').addEventListener('click', downloadPng);
    document.getElementById('vbNativeShareBtn').addEventListener('click', nativeShareOrDownload);

    window.addEventListener('hashchange', function () {
      loadFromHash();
      renderAll();
    });
  }

  /* Expose export & state helpers for automated QA */
  window.EBPP_VISUAL_EXPORT = function (format) {
    return renderShareCardCanvas(format || 'story').then(function (out) { return out.dataUrl; });
  };
  window.EBPP_VISUAL_STATE = function () {
    return {
      selected: SELECTED.slice(),
      wrapColor: WRAP_COLOR,
      activeCat: ACTIVE_CAT,
      totals: computeTotals(SELECTED),
      catCounts: CONFIG ? CONFIG.categories.map(function (c) {
        return { id: c.id, label: c.label, total: (CAT_PARTS[c.id] || []).length, inStock: (CAT_PARTS[c.id] || []).filter(function (x) { return !x.oos; }).length };
      }) : []
    };
  };

  function init() {
    setViewMode('bike');
    fetch('/data/visual-lbx.json?v=4.17.89')
      .then(function (r) { return r.json(); })
      .then(function (cfg) {
        CONFIG = cfg;
        WRAP_COLOR = cfg.defaultWrapColor || 'volt';
        buildCatalog();
        loadFromHash();
        bindEvents();
        renderAll();
      });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
