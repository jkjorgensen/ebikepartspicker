(function () {
  'use strict';

  var CONFIG = null;
  var BIKE = null;
  var PARTS_BY_PID = {};
  var CAT_PARTS = {};
  var ACTIVE_CAT = 'decals';
  var SELECTED = [];
  var WRAP_COLOR = 'volt';
  var VIEW_MODE = 'bike';
  var SHARE_FORMAT = 'story';
  var LAST_PNG_BLOB = null;
  var LAST_PNG_DATAURL = null;
  var IMG_CACHE = {};
  var ACTIVE_CANVAS = 'A';
  var RENDER_SEQ = 0;
  var PULSE_TIMER = null;
  var LAST_LIST_CLICK = null;
  var DEBUG_MODE = location.search.indexOf('debug=layers') !== -1;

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

  function loadImg(src) {
    if (!src || src.indexOf('/') !== 0) return Promise.resolve(null);
    if (IMG_CACHE[src]) return IMG_CACHE[src];
    IMG_CACHE[src] = new Promise(function (resolve) {
      var im = new Image();
      im.onload = function () { resolve(im); };
      im.onerror = function () { resolve(null); };
      im.src = src;
    });
    return IMG_CACHE[src];
  }

  function hasVisualLayer(pid) {
    return !!(CONFIG && CONFIG.layers && CONFIG.layers[pid]);
  }

  function isListOnlyCategory(vc) {
    var items = CAT_PARTS[vc.id] || [];
    return !!vc.listOnly || !items.some(function (p) { return p.hasLayer; });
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
        list.push({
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
          hasLayer: hasVisualLayer(o.pid)
        });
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
      // Sort: in-stock + has visual layer first, then in-stock, then price
      items.sort(function (a, b) {
        if (a.oos !== b.oos) return a.oos ? 1 : -1;
        if (a.hasLayer !== b.hasLayer) return a.hasLayer ? -1 : 1;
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
    var upgrades = 0, oosCount = 0;
    pids.forEach(function (pid) {
      var p = PARTS_BY_PID[pid];
      if (!p) return;
      if (p.oos) { oosCount++; return; }
      upgrades += p.price || 0;
    });
    var bikePrice = BIKE && BIKE.price ? Number(BIKE.price) : 0;
    return { upgrades: upgrades, bikePrice: bikePrice, grand: upgrades + bikePrice, oosCount: oosCount };
  }

  function triggerPulse() {
    var card = document.getElementById('vbStageCard');
    if (!card) return;
    card.classList.add('pulse');
    clearTimeout(PULSE_TIMER);
    PULSE_TIMER = setTimeout(function () { card.classList.remove('pulse'); }, 600);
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
      } else if (vc.id === 'wheels') {
        // If picking a wheelset, deselect any conflicting tire layer (and vice versa) so wheel visuals stay crisp
        var isWheelset = pid.indexOf('wheel') !== -1 || pid.indexOf('supermoto') !== -1;
        if (isWheelset) {
          SELECTED = SELECTED.filter(function (id) {
            var ex = PARTS_BY_PID[id];
            return !ex || ex.vcat !== 'wheels' || (id.indexOf('tire-') !== 0);
          });
        }
      }
      SELECTED.push(pid);
    }
    LAST_LIST_CLICK = p.hasLayer ? null : { pid: pid, added: SELECTED.indexOf(pid) !== -1 };
    syncHash();
    renderAll(true);
  }

  function applyPreset(presetId) {
    var pr = CONFIG.presets.find(function (x) { return x.id === presetId; });
    if (!pr) return;
    LAST_LIST_CLICK = null;
    SELECTED = (pr.pids || []).filter(function (pid) { return !!PARTS_BY_PID[pid]; });
    if (pr.wrapColor) WRAP_COLOR = pr.wrapColor;
    syncHash();
    renderAll(true);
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
    try { history.replaceState(null, '', h || location.pathname); } catch (e) {}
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

  /* =========================================================================
     REAL-PHOTO COMPOSITING ENGINE (shared by live stage & share card PNG)
     ========================================================================= */
  function fillPoly(ctx, pts) {
    ctx.beginPath();
    pts.forEach(function (p, i) { if (i === 0) ctx.moveTo(p[0], p[1]); else ctx.lineTo(p[0], p[1]); });
    ctx.closePath();
    ctx.fill();
  }

  function buildOccludedBikeCanvas(bikeImg, occZones) {
    var c = document.createElement('canvas');
    c.width = 1600;
    c.height = 1000;
    var ctx = c.getContext('2d');
    ctx.drawImage(bikeImg, 0, 0, 1600, 1000);
    if (!occZones.length) return c;

    // Build occlusion mask canvas (white = erase, then restore fork/swingarm)
    var m = document.createElement('canvas');
    m.width = 1600;
    m.height = 1000;
    var mctx = m.getContext('2d');
    mctx.fillStyle = '#000000';

    occZones.forEach(function (z) {
      if (z === 'front_wheel') {
        mctx.globalCompositeOperation = 'source-over';
        mctx.beginPath(); mctx.arc(318, 684, 246, 0, Math.PI * 2); mctx.fill();
        // Keep lower fork leg + front axle intact
        mctx.globalCompositeOperation = 'destination-out';
        fillPoly(mctx, [[412,445],[462,468],[352,720],[302,695]]);
      } else if (z === 'rear_wheel') {
        mctx.globalCompositeOperation = 'source-over';
        mctx.beginPath(); mctx.arc(1276, 672, 246, 0, Math.PI * 2); mctx.fill();
        // Keep rear swingarm + axle intact
        mctx.globalCompositeOperation = 'destination-out';
        fillPoly(mctx, [[1000,565],[1312,652],[1292,704],[1000,618]]);
      } else if (z === 'fork') {
        mctx.globalCompositeOperation = 'source-over';
        fillPoly(mctx, [[485,205],[565,235],[428,530],[365,500]]);
      } else if (z === 'shock') {
        mctx.globalCompositeOperation = 'source-over';
        fillPoly(mctx, [[850,385],[975,415],[995,535],[875,555]]);
      } else if (z === 'seat') {
        mctx.globalCompositeOperation = 'source-over';
        fillPoly(mctx, [[835,255],[1185,218],[1205,275],[935,345],[840,305]]);
      } else if (z === 'rear_fender') {
        mctx.globalCompositeOperation = 'source-over';
        fillPoly(mctx, [[1160,205],[1295,205],[1295,260],[1160,260]]);
      }
    });

    ctx.globalCompositeOperation = 'destination-out';
    ctx.drawImage(m, 0, 0);
    ctx.globalCompositeOperation = 'source-over';
    return c;
  }

  function drawPlacement(ctx, img, pl) {
    if (!img) return;
    var tw = pl.w;
    var th = pl.h != null ? pl.h : (img.height * (tw / img.width));
    ctx.save();
    ctx.translate(pl.cx, pl.cy);
    if (pl.rot) ctx.rotate((pl.rot * Math.PI) / 180);
    ctx.drawImage(img, -tw / 2, -th / 2, tw, th);
    ctx.restore();
  }

  function compositeBikeOnCanvas(targetCanvas) {
    var W = 1600, H = 1000;
    if (targetCanvas.width !== W) targetCanvas.width = W;
    if (targetCanvas.height !== H) targetCanvas.height = H;

    var activeLayers = [];
    var occSet = {};
    var hasPlasticsTint = false;

    SELECTED.forEach(function (pid) {
      var l = CONFIG.layers[pid];
      if (!l) return;
      if (l.type === 'plastics-tint') {
        hasPlasticsTint = true;
        return;
      }
      activeLayers.push({ pid: pid, cfg: l });
      (l.occ || []).forEach(function (z) { occSet[z] = true; });
    });

    var occZones = Object.keys(occSet);
    var srcs = [CONFIG.bikeImg];
    if (hasPlasticsTint && CONFIG.maskPlastics) srcs.push(CONFIG.maskPlastics);
    activeLayers.forEach(function (al) { srcs.push(al.cfg.src); });

    return Promise.all(srcs.map(loadImg)).then(function () {
      var ctx = targetCanvas.getContext('2d');
      ctx.clearRect(0, 0, W, H);

      // 1. Charcoal studio radial backdrop
      var grad = ctx.createRadialGradient(W * 0.5, H * 0.40, 60, W * 0.5, H * 0.45, W * 0.58);
      grad.addColorStop(0, '#2E2E2E');
      grad.addColorStop(0.5, '#222222');
      grad.addColorStop(1, '#1A1A1A');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, W, H);

      // Ground contact shadow
      var sh = ctx.createRadialGradient(W * 0.5, H * 0.89, 20, W * 0.5, H * 0.89, W * 0.40);
      sh.addColorStop(0, 'rgba(0,0,0,0.52)');
      sh.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = sh;
      ctx.fillRect(0, H * 0.78, W, H * 0.22);

      // 2. Draw "behind" layers (supermoto wheels, rear shocks)
      return Promise.all([
        loadImg(CONFIG.bikeImg),
        hasPlasticsTint ? loadImg(CONFIG.maskPlastics) : Promise.resolve(null),
        Promise.all(activeLayers.map(function (al) { return loadImg(al.cfg.src); }))
      ]).then(function (loaded) {
        var bikeImg = loaded[0];
        var maskImg = loaded[1];
        var layerImgs = loaded[2];

        activeLayers.forEach(function (al, i) {
          if (al.cfg.z !== 'behind') return;
          (al.cfg.placements || []).forEach(function (pl) { drawPlacement(ctx, layerImgs[i], pl); });
        });

        // 3. Draw occluded real Light Bee X bike cutout
        if (bikeImg) {
          var bikeC = buildOccludedBikeCanvas(bikeImg, occZones);
          ctx.drawImage(bikeC, 0, 0);
        }

        // 4. Masked plastics-only color preview (multiply blend preserves real shading/texture)
        if (hasPlasticsTint && maskImg) {
          var wc = CONFIG.wrapColors.find(function (c) { return c.id === WRAP_COLOR; }) || CONFIG.wrapColors[0];
          if (wc && wc.opacity > 0) {
            var tc = document.createElement('canvas');
            tc.width = W; tc.height = H;
            var tctx = tc.getContext('2d');
            tctx.drawImage(maskImg, 0, 0, W, H);
            tctx.globalCompositeOperation = 'source-in';
            tctx.fillStyle = wc.hex;
            tctx.fillRect(0, 0, W, H);

            ctx.save();
            ctx.globalCompositeOperation = 'multiply';
            ctx.globalAlpha = wc.opacity;
            ctx.drawImage(tc, 0, 0);
            ctx.restore();
          }
        }

        // 5. Draw "over" layers (forks, seat, plates, fender, pegs, guards, tires)
        activeLayers.forEach(function (al, i) {
          if (al.cfg.z === 'behind') return;
          (al.cfg.placements || []).forEach(function (pl) { drawPlacement(ctx, layerImgs[i], pl); });
        });

        return { activeLayers: activeLayers, hasPlasticsTint: hasPlasticsTint, occZones: occZones };
      });
    });
  }

  function renderStage(animate) {
    var seq = ++RENDER_SEQ;
    var nextId = ACTIVE_CANVAS === 'A' ? 'B' : 'A';
    var curEl = document.getElementById('vbCanvas' + ACTIVE_CANVAS);
    var nextEl = document.getElementById('vbCanvas' + nextId);

    compositeBikeOnCanvas(nextEl).then(function (info) {
      if (seq !== RENDER_SEQ) return;
      curEl.classList.remove('active');
      curEl.classList.add('under');
      nextEl.classList.remove('under');
      nextEl.classList.add('active');
      ACTIVE_CANVAS = nextId;
      if (animate) triggerPulse();

      var badge = document.getElementById('vbStageBadge');
      var note = document.getElementById('vbLayerNote');
      var liveCount = info.activeLayers.length + (info.hasPlasticsTint ? 1 : 0);

      if (info.hasPlasticsTint) {
        badge.textContent = 'Color preview';
        badge.hidden = false;
      } else if (liveCount > 0) {
        badge.textContent = liveCount + ' live ' + (liveCount === 1 ? 'layer' : 'layers');
        badge.hidden = false;
      } else {
        badge.hidden = true;
      }

      if (LAST_LIST_CLICK) {
        note.textContent = 'Shown in your build list' + (LAST_LIST_CLICK.added ? ': ' + PARTS_BY_PID[LAST_LIST_CLICK.pid].name + ' added.' : ': ' + PARTS_BY_PID[LAST_LIST_CLICK.pid].name + ' removed.');
      } else if (info.activeLayers.length > 0) {
        note.textContent = 'Real catalog photos composited on Light Bee X (' + liveCount + ' active).';
      } else if (info.hasPlasticsTint) {
        note.textContent = 'Plastics color preview on Light Bee X.';
      } else {
        note.textContent = 'Choose a color in Decals to preview it on the bike.';
      }

      if (DEBUG_MODE) {
        var dbg = document.getElementById('vbDebugPanel');
        dbg.hidden = false;
        dbg.textContent = 'DEBUG LAYERS (' + liveCount + ')' + '\nOcclusion: ' + (info.occZones.join(', ') || 'none') +
          '\nPlastics tint: ' + (info.hasPlasticsTint ? WRAP_COLOR : 'off') + '\n' +
          info.activeLayers.map(function (al) {
            return '- ' + al.pid + ' [' + al.cfg.z + '] ' + JSON.stringify(al.cfg.placements);
          }).join('\n');
      }
    });
  }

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
        '<span class="vb-ctab-label"><span>' + esc(vc.label) + '</span>' +
        (isListOnlyCategory(vc) ? '<small class="vb-ctab-note">Shown in your build list</small>' : '') + '</span>' +
        '<span class="vb-ctab-cnt' + (cnt ? '' : ' zero') + '">' + cnt + '</span>' +
        '</button>';
    }).join('');
  }

  function renderOptions() {
    var vc = getCategory(ACTIVE_CAT);
    var items = CAT_PARTS[vc.id] || [];
    var inStockCnt = items.filter(function (x) { return !x.oos; }).length;
    var layerCnt = items.filter(function (x) { return x.hasLayer; }).length;
    var meta = document.getElementById('vbCatMeta');
    meta.innerHTML =
      '<div><strong>' + esc(vc.label) + '</strong> &middot; ' + items.length + ' confirmed (' + inStockCnt + ' in stock)</div>' +
      '<span>' + (isListOnlyCategory(vc) ? '<strong class="vb-list-note" role="status" id="vbListNote">Shown in your build list</strong>' : layerCnt + ' live on bike') + (vc.multi ? ' &middot; Multi-select' : ' &middot; Pick 1') + '</span>';

    var swBar = document.getElementById('vbSwatchBar');
    if (vc.id === 'decals') {
      swBar.hidden = false;
      swBar.innerHTML =
        '<div class="vb-swatch-hd"><strong>Plastics wrap color</strong><span>Color preview (plastics masked)</span></div>' +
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
      var layerBadge = p.hasLayer ? '' : '<span class="vb-badge-nolayer">Shown in your build list</span>';
      return '<button type="button" class="vb-card' + (sel ? ' sel' : '') + (p.oos ? ' oos' : '') + '" data-vb-pid="' + esc(p.pid) + '" aria-pressed="' + (sel ? 'true' : 'false') + '">' +
        '<div class="vb-thumb">' + thumb + '</div>' +
        '<div class="vb-card-body">' +
          '<div class="vb-card-name">' + esc(p.name) + '</div>' +
          '<div class="vb-card-sub">' + esc(p.vendor || 'Verified retailer') + (p.oos ? ' &middot; Excluded from total' : ' &middot; In stock') + '</div>' +
          '<div class="vb-card-row">' +
            '<span class="vb-price">' + money(p.price) + '</span>' +
            stockBadge + dropBadge + layerBadge +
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
          (p.hasLayer ? '' : '<div class="vb-sel-note">Shown in your build list</div>') +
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

  function renderAll(animate) {
    renderPresets();
    renderTabs();
    renderStage(animate);
    renderOptions();
    renderSummary();
  }

  /* Share Card PNG Export (renders the exact composited bike canvas!) */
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
    c.width = W; c.height = H;
    var ctx = c.getContext('2d');

    ctx.fillStyle = '#F2F2F2';
    ctx.fillRect(0, 0, W, H);

    // Header
    ctx.fillStyle = '#1A1A1A';
    ctx.fillRect(0, 0, W, 130);
    drawRoundedRect(ctx, 48, 36, 58, 58, 12);
    ctx.fillStyle = '#2E2E2E'; ctx.fill();
    ctx.fillStyle = '#C6F135';
    ctx.beginPath();
    ctx.moveTo(81, 43); ctx.lineTo(61, 69); ctx.lineTo(75, 69);
    ctx.lineTo(72, 87); ctx.lineTo(93, 61); ctx.lineTo(79, 61);
    ctx.closePath(); ctx.fill();

    ctx.fillStyle = '#FFFFFF';
    ctx.font = '700 34px Oswald, Inter, sans-serif';
    ctx.fillText('EBIKEPARTSPICKER.NET', 124, 72);
    ctx.fillStyle = '#C6F135';
    ctx.font = '600 20px Inter, sans-serif';
    ctx.fillText('BUILD IT VISUALLY. EVERY PART VERIFIED TO FIT.', 124, 102);

    ctx.fillStyle = '#222222';
    ctx.font = '700 50px Oswald, Inter, sans-serif';
    ctx.fillText('SUR-RON LIGHT BEE X BUILD', 48, 202);

    drawRoundedRect(ctx, W - 320, 158, 272, 48, 24);
    ctx.fillStyle = '#EAF4ED'; ctx.fill();
    ctx.fillStyle = '#1C7B36';
    ctx.font = '700 22px Inter, sans-serif';
    ctx.fillText('✓ CONFIRMED FIT ONLY', W - 298, 190);

    var stageX = 48, stageY = 230, stageW = W - 96;
    var stageH = format === 'feed' ? 460 : 580;

    var bikeCanvas = document.createElement('canvas');
    var partsList = SELECTED.map(function (pid) { return PARTS_BY_PID[pid]; }).filter(Boolean);
    var maxItems = format === 'feed' ? 5 : 9;
    var shown = partsList.slice(0, maxItems);
    var totals = computeTotals(SELECTED);

    return Promise.all([
      compositeBikeOnCanvas(bikeCanvas),
      Promise.all(shown.map(function (p) { return loadImg(p.img); }))
    ]).then(function (res) {
      var thumbs = res[1];

      // Draw composited bike clipped inside rounded stage card
      ctx.save();
      drawRoundedRect(ctx, stageX, stageY, stageW, stageH, 24);
      ctx.clip();
      var scale = Math.max(stageW / bikeCanvas.width, stageH / bikeCanvas.height);
      var dw = bikeCanvas.width * scale;
      var dh = bikeCanvas.height * scale;
      ctx.drawImage(bikeCanvas, stageX + (stageW - dw) / 2, stageY + (stageH - dh) / 2, dw, dh);
      ctx.restore();

      // Totals Strip
      var totY = stageY + stageH + 22;
      var totH = 126;
      drawRoundedRect(ctx, 48, totY, W - 96, totH, 20);
      ctx.fillStyle = '#FFFFFF'; ctx.fill();
      ctx.strokeStyle = '#E3E3E3'; ctx.lineWidth = 2; ctx.stroke();

      var colW = (W - 96) / 3;
      [
        ['UPGRADES (' + SELECTED.length + ')', money(totals.upgrades)],
        ['STOCK BIKE (MSRP)', money(totals.bikePrice)],
        ['EST. TOTAL', money(totals.grand)]
      ].forEach(function (m, i) {
        var mx = 48 + i * colW + 28;
        ctx.fillStyle = '#767676';
        ctx.font = '700 20px Inter, sans-serif';
        ctx.fillText(m[0], mx, totY + 45);
        ctx.fillStyle = '#222222';
        ctx.font = '700 42px "JetBrains Mono", monospace';
        ctx.fillText(m[1], mx, totY + 97);
      });

      var listY = totY + totH + 24;
      var rowH = format === 'feed' ? 76 : 78;
      if (!shown.length) {
        drawRoundedRect(ctx, 48, listY, W - 96, 100, 16);
        ctx.fillStyle = '#FFFFFF'; ctx.fill();
        ctx.fillStyle = '#525252';
        ctx.font = '600 26px Inter, sans-serif';
        ctx.fillText('Factory Stock Sur-Ron Light Bee X — 0 aftermarket parts selected', 80, listY + 60);
      } else {
        shown.forEach(function (p, i) {
          var ry = listY + i * (rowH + 10);
          drawRoundedRect(ctx, 48, ry, W - 96, rowH, 14);
          ctx.fillStyle = '#FFFFFF'; ctx.fill();
          ctx.strokeStyle = '#E3E3E3'; ctx.lineWidth = 1.5; ctx.stroke();

          var th = thumbs[i];
          drawRoundedRect(ctx, 64, ry + 11, 54, 54, 10);
          ctx.fillStyle = '#F7F7F7'; ctx.fill();
          if (th) ctx.drawImage(th, 68, ry + 15, 46, 46);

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
          c.toBlob(function (blob) { LAST_PNG_BLOB = blob; resolve({ dataUrl: dataUrl, blob: blob }); }, 'image/png');
        } else {
          resolve({ dataUrl: dataUrl, blob: null });
        }
      });
    });
  }

  function openShareModal() {
    document.getElementById('vbShareModal').hidden = false;
    document.getElementById('vbShareUrlInput').value = buildShareUrl();
    updateSharePreview();
  }
  function closeShareModal() { document.getElementById('vbShareModal').hidden = true; }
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
    } else { fallbackCopy(url); }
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
      renderOptions();
    });
    document.getElementById('vbOptions').addEventListener('click', function (e) {
      var card = e.target.closest('[data-vb-pid]');
      if (card) togglePart(card.getAttribute('data-vb-pid'));
    });
    document.getElementById('vbSwatchBar').addEventListener('click', function (e) {
      var btn = e.target.closest('[data-vb-wrap]');
      if (!btn) return;
      LAST_LIST_CLICK = null;
      WRAP_COLOR = btn.getAttribute('data-vb-wrap');
      if (SELECTED.indexOf('ecd-wrap-lbx-solid') === -1 && PARTS_BY_PID['ecd-wrap-lbx-solid']) {
        SELECTED.push('ecd-wrap-lbx-solid');
      }
      syncHash();
      renderAll(true);
    });
    document.getElementById('vbSelectedList').addEventListener('click', function (e) {
      var rm = e.target.closest('[data-vb-rm]');
      if (rm) togglePart(rm.getAttribute('data-vb-rm'));
    });
    document.getElementById('vbResetBtn').addEventListener('click', function () { applyPreset('stock'); });
    document.getElementById('vbCollapseBtn').addEventListener('click', function () {
      var wrap = document.getElementById('vbStageWrap');
      var collapsed = wrap.classList.toggle('collapsed');
      this.textContent = collapsed ? 'Show bike' : 'Hide bike';
      this.setAttribute('aria-expanded', collapsed ? 'false' : 'true');
    });
    document.querySelectorAll('.vb-mtab').forEach(function (btn) {
      btn.addEventListener('click', function () { setViewMode(btn.getAttribute('data-vb-view')); });
    });
    document.getElementById('vbShareTop').addEventListener('click', openShareModal);
    document.getElementById('vbShareBtn').addEventListener('click', openShareModal);
    document.getElementById('vbMobShare').addEventListener('click', openShareModal);
    document.getElementById('vbMobView').addEventListener('click', function () { setViewMode(VIEW_MODE === 'total' ? 'build' : 'total'); });
    document.querySelectorAll('[data-vb-close]').forEach(function (el) { el.addEventListener('click', closeShareModal); });
    document.querySelectorAll('[data-vb-fmt]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        SHARE_FORMAT = btn.getAttribute('data-vb-fmt');
        document.querySelectorAll('[data-vb-fmt]').forEach(function (b) { b.classList.toggle('on', b === btn); });
        updateSharePreview();
      });
    });
    document.getElementById('vbCopyUrlBtn').addEventListener('click', function () { copyShareLink(this); });
    document.getElementById('vbDownloadPngBtn').addEventListener('click', downloadPng);
    document.getElementById('vbNativeShareBtn').addEventListener('click', nativeShareOrDownload);
    window.addEventListener('hashchange', function () { loadFromHash(); renderAll(false); });
  }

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
        var items = CAT_PARTS[c.id] || [];
        return {
          id: c.id,
          label: c.label,
          total: items.length,
          inStock: items.filter(function (x) { return !x.oos; }).length,
          withLayer: items.filter(function (x) { return x.hasLayer; }).length,
          listOnly: items.filter(function (x) { return !x.hasLayer; }).length
        };
      }) : []
    };
  };

  function init() {
    setViewMode('bike');
    fetch('/data/visual-lbx.json?v=4.17.93')
      .then(function (r) { return r.json(); })
      .then(function (cfg) {
        CONFIG = cfg;
        WRAP_COLOR = cfg.defaultWrapColor || 'volt';
        buildCatalog();
        loadFromHash();
        bindEvents();
        renderAll(false);
      });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
