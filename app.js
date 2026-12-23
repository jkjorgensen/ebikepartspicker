/* eBikePartsPicker v3 — builder logic. Reads BIKES/CATEGORIES from data.js,
   BUILDS/GUIDES from builds.js. */
(function(){
"use strict";
var HP_PER_KW = 1.341;
var state = { bike: 'ventus-plus', sel: {}, step: 0 };
function totalSteps(){ return GROUPS.length + 1; } /* parts + review */
/* Builder steps, grouped so there are 7 pages instead of 22. Little parts live in Extras at the end. */
var GROUPS = [
  {name:'Powertrain', cats:['motor','controller','batteries','chargers','cooling','electrical']},
  {name:'Suspension', cats:['fork','shock','linkage']},
  {name:'Wheels & Brakes', cats:['wheels','tires','brakes']},
  {name:'Drivetrain', cats:['drivetrain','swingarm']},
  {name:'Body', cats:['plastics','seats','guards']},
  {name:'Cockpit', cats:['handlebar','cockpit','pegs']},
  {name:'Extras', cats:['street','maintenance','titanium']},
];
function catById(id){ return CATEGORIES.find(function(c){return c.id===id;}) || null; }

function $(id){ return document.getElementById(id); }
function money(n){ if(n==null) return 'Not verified'; var c=(n%1)?2:0;
  return n.toLocaleString('en-US',{style:'currency',currency:'USD',minimumFractionDigits:c,maximumFractionDigits:c}); }
function bike(){ return BIKES.find(function(b){return b.id===state.bike;}) || BIKES[0]; }
function bikeById(id){ return BIKES.find(function(b){return b.id===id;}); }
function catById(id){ return CATEGORIES.find(function(c){return c.id===id;}); }
function catOption(cat){ return cat.options[state.sel[cat.id]||0] || cat.options[0]; }

/* primary vendor entry for an option. Prefer an in-stock store when any
   offer has a verified stock flag; then affiliate partner; then lowest price. */
function best(opt){
  if(!opt.prices || !opt.prices.length) return null;
  var priced = opt.prices.filter(function(p){ return p.p != null; });
  var instock = priced.filter(function(p){ return p.stock==='in_stock'; });
  var pool = instock.length ? instock : priced;
  var af = pool.filter(function(p){ return p.aff; });
  if(af.length) return af[0]; /* affiliate partner link is primary */
  if(!pool.length) return opt.prices[0];
  return pool.reduce(function(a,b){ return b.p < a.p ? b : a; });
}

/* "Price dropped" badge (Nov 28). Only from a real recorded drop: tools/stock_check.py
   --apply-prices writes was/wasChk on an offer when the store's price fell below a
   previously checked price. Shown for PRICE_DROP_DAYS after the new check. Static. */
var PRICE_DROP_DAYS = 14;
function priceDrop(pr){
  if(!pr || pr.p==null || pr.was==null || !(pr.was > pr.p) || !pr.chk) return null;
  if(stockAgeDays(pr.chk) > PRICE_DROP_DAYS) return null;
  return {was: pr.was, wasChk: pr.wasChk || ''};
}
function dropBadge(pr){
  var d = priceDrop(pr); if(!d) return null;
  var s = document.createElement('span'); s.className = 'pdrop';
  s.appendChild(document.createTextNode('Price dropped '));
  var w = document.createElement('s'); w.className = 'pdrop-was'; w.textContent = money(d.was); s.appendChild(w);
  s.title = 'Was ' + money(d.was) + (d.wasChk ? ' (checked ' + d.wasChk + ')' : '') + ', now ' + money(pr.p) + ' (checked ' + pr.chk + ') at ' + (pr.v || 'this store');
  return s;
}

function isAff(p){
  if(!p) return false;
  if(typeof p==='string') return /sjv\.io/.test(p) || /[?&]ref=eejkbrkx(?:&|#|$)/.test(p);
  return !!(p.aff || isAff(p.url||''));
}

/* Don't label a part "out of stock" unless the part-level flag was checked
   within STOCK_RECENT_DAYS. The flag itself is in_stock if any linked store
   had the part at last check. Stale out-of-stock shows as "stock: check". */
var STOCK_RECENT_DAYS = 14;
function stockAgeDays(chk){
  if(!chk) return Infinity;
  var p = Date.parse(chk);
  if(isNaN(p)) return Infinity;
  return (Date.now() - p) / 86400000;
}
function effectiveStock(o){
  if(!o) return '';
  var s = o.stock || '';
  if(s==='out_of_stock' && stockAgeDays(o.stockChk) > STOCK_RECENT_DAYS) return 'verify';
  return s;
}
function optPrice(opt){ var b = best(opt); return b ? b.p : 0; }

/* list-level fit used to filter dropdowns: 'yes' | 'likely' | 'unknown' | 'no'
   'likely' needs sourced evidence; unsourced "likely" lists are 'unknown'. */
function fitLevel(opt, bikeId){
  if(opt.hidden) return 'no'; /* retired listing */
  if(!opt.fits || opt.fits==='universal') return 'yes';
  var d = fitEvidence(opt.pid, bikeId);
  if(d && d.s==='not_compatible') return 'no';
  if(opt.fits.indexOf(bikeId) !== -1) return 'yes';
  if(opt.no && opt.no.indexOf(bikeId) !== -1) return 'no';
  if(d){
    var src = (d.u && d.u.length) || d.ov; /* ov = owner-verified install */
    if(src && /^confirmed/.test(d.s)) return 'yes';
    if(src) return 'likely';
    return 'unknown';
  }
  if(opt.likely && opt.likely.indexOf(bikeId) !== -1) return 'unknown';
  var b = bikeById(bikeId);
  if(b && b.sparse) return 'unknown'; /* new bike, fitment not researched yet */
  return 'no';
}
window.fitLevel = fitLevel;
/* Builder list filter (Nov 10): by default a bike's part lists only show 'yes' (confirmed direct fit)
   and 'mod' (fits with adapter/mods). 'verify' (mapped but not confirmed) parts are behind "Show all parts". Unmapped, incompatible and retired parts are hidden unless
   "Show all parts" is on. Only parts the data marks fits:'universal' skip the mapping check. */
var showAllParts = false;
function listFit(o, bikeId){
  if(!o || !o.pid) return 'yes';            /* stock baseline option */
  if(o.hidden) return null;
  if(o.fits === 'universal') return 'yes';
  var d = fitEvidence(o.pid, bikeId);
  if((o.no && o.no.indexOf(bikeId) !== -1) || (d && d.s === 'not_compatible')) return null;
  var st = checkFit(bikeId, o).status;
  if(st === 'confirmed') return 'yes';
  if(st === 'requires_mod') return 'mod';
  if((Array.isArray(o.fits) && o.fits.indexOf(bikeId) !== -1) || (o.likely && o.likely.indexOf(bikeId) !== -1) || d) return 'verify';
  return null;
}
window.listFit = listFit;
function keptPart(o){ return !!(o && o.pid && state.keep && state.keep[o.pid]); }

/* ---------- compatibility rules engine ----------
   Deterministic: nothing is CONFIRMED without a fitment source.
   Statuses: confirmed | likely_verify | requires_mod | no_fit | unknown */
var FIT_LABEL = {
  confirmed:'Confirmed fit', likely_verify:'Likely fit \u2014 verify',
  requires_mod:'Requires modification', no_fit:'Does not fit', unknown:'Not verified'
};
var FIT_ICON = { confirmed:'\u2713', likely_verify:'\u25CB', requires_mod:'\u25B3', no_fit:'\u2717', unknown:'?' };
window.FIT_LABEL = FIT_LABEL;
function fitEvidence(pid, bikeId){
  if(!pid || !window.FITMENT) return null;
  return window.FITMENT[pid+'|'+bikeId] || null;
}
function sellerUrls(opt){
  return (opt.prices||[]).filter(function(p){ return p.url; }).map(function(p){ return p.url; }).slice(0,3);
}
function fitRes(status, reason, ev){ return {status:status, reasons:[reason], evidence:ev||[], checked:CHECKED}; }
function checkFit(bikeId, opt){
  if(!opt || !opt.pid) return fitRes('unknown','No fitment data for this entry.');
  if(opt.hidden) return fitRes('no_fit','This listing has been retired.');
  if(opt.fits === 'universal' || !opt.fits) return fitRes('confirmed','Seller lists this as a universal-fit part.', sellerUrls(opt));
  var d = fitEvidence(opt.pid, bikeId);
  if(d){
    var ev = d.u || [], src = ev.length > 0 || !!d.ov; /* ov = owner-verified install */
    if(d.s === 'not_compatible') return fitRes('no_fit', d.n || 'Known fitment conflict for this bike.', ev);
    if(d.s === 'confirmed_direct_fit' && src) return fitRes('confirmed', d.n || 'Seller documents fitment for this exact bike.', ev);
    if((d.s === 'confirmed_fit_with_adapter' || d.s === 'confirmed_fit_with_modifications') && src)
      return fitRes('requires_mod', d.n || 'Fits with the adapter or modifications noted by the seller.', ev);
    if(src) return fitRes('likely_verify', d.n || 'Seller wording suggests a fit but does not name this exact model \u2014 verify before buying.', ev);
    if(opt.fits.indexOf(bikeId) === -1)
      return fitRes('unknown', (d.n ? d.n+'. ' : '')+'No fitment source on file \u2014 confirm with the seller.');
  }
  if(opt.fits.indexOf(bikeId) !== -1) return fitRes('confirmed','The seller listing names this bike as compatible.', sellerUrls(opt));
  if(opt.no && opt.no.indexOf(bikeId) !== -1) return fitRes('no_fit','Not compatible with this bike.');
  if(opt.likely && opt.likely.indexOf(bikeId) !== -1)
    return fitRes('unknown','Probably shares parts with a listed bike, but no source confirms it \u2014 ask the seller before buying.');
  var b = bikeById(bikeId);
  if(b && b.sparse) return fitRes('unknown','Fitment not yet researched for this bike.');
  return fitRes('unknown','No fitment information for this bike.');
}
window.checkFit = checkFit;
function previewSrc(){
  var b = bike();
  /* Stock photo only: the AI part-swap composites had mangled spokes/hubs,
     and the standard is real stock photos, never AI lookalikes. */
  return bikeImgSrc(b.id);
}

/* left-column summary: every upgraded part, fit status, price, one-tap remove, totals */
function renderBuildSum(){
  var host = $('buildSum'); if(!host) return; host.innerHTML='';
  var b = bike(), rows = [];
  CATEGORIES.forEach(function(c){ if(state.sel[c.id]) rows.push(c); });
  if(!rows.length){ host.hidden = false;
    var em = document.createElement('div'); em.className='bsum-empty';
    em.innerHTML = '<strong>No upgrades yet</strong><span>Your '+b.name+' is stock. Tap a part to add it \u2014 your build saves in the link.</span>';
    host.appendChild(em); return; }
  host.hidden = false;
  var h = document.createElement('div'); h.className='bsum-head';
  h.textContent = 'Your upgrades ('+rows.length+')'; host.appendChild(h);
  var sub = 0, noPrice = 0, flags = 0;
  rows.forEach(function(c){
    var o = catOption(c), bp = best(o), fr = checkFit(b.id, o);
    if(bp && bp.p!=null) sub += bp.p; else noPrice++;
    if(fr.status!=='confirmed') flags++;
    var r = document.createElement('div'); r.className='bsum-row';
    var t = document.createElement('span'); t.className='bsum-name';
    var k = document.createElement('small'); k.textContent = c.name; t.appendChild(k);
    t.appendChild(document.createTextNode(o.name));
    var chip = document.createElement('span'); chip.className='bsum-fit fit-'+fr.status;
    chip.textContent = FIT_ICON[fr.status]+' '+FIT_LABEL[fr.status]; chip.title = fr.reasons[0];
    t.appendChild(chip);
    var pr = document.createElement('span'); pr.className='bsum-price'; pr.textContent = (bp && bp.p!=null) ? money(bp.p) : 'Price not verified';
    var bdb = dropBadge(bp); if(bdb) pr.appendChild(bdb);
    var x = document.createElement('button'); x.type='button'; x.className='bsum-x'; x.textContent='\u00d7';
    x.setAttribute('aria-label','Remove '+o.name);
    x.addEventListener('click', function(){ var prev = state.sel[c.id]||0; state.sel[c.id]=0; render(); saveHash();
      if(window.__ux && prev) window.__ux.changed(c, prev, 0); });
    r.appendChild(t); r.appendChild(pr); r.appendChild(x); host.appendChild(r);
  });
  var f = document.createElement('div'); f.className='bsum-foot';
  function line(label, val, cls){
    var l = document.createElement('div'); l.className='bsum-line'+(cls?' '+cls:'');
    var a1 = document.createElement('span'); a1.textContent = label;
    var a2 = document.createElement('span'); a2.textContent = val;
    l.appendChild(a1); l.appendChild(a2); f.appendChild(l);
  }
  line(b.name, b.price!=null ? money(b.price) : 'Price not verified');
  line('Upgrades', money(sub)+(noPrice ? ' + '+noPrice+' not verified' : ''));
  line('Build total', (b.price!=null ? money(b.price+sub) : 'Not verified')+(noPrice ? '+' : ''), 'bsum-total');
  var n = document.createElement('p'); n.className='bsum-note';
  n.textContent = (flags ? flags+' part'+(flags>1?'s':'')+' not confirmed for the '+b.name+' \u2014 check the fit notes before buying. ' : '')+
    'Prices checked '+CHECKED+'; shipping and tax not included.';
  f.appendChild(n); host.appendChild(f);
}

function totals(){
  var b = bike(), t = { price:b.price, weight:b.weight, kw:b.kw, tbd:b.price==null };
  var pt = powertrain();
  t.kw = pt.sysKw;
  CATEGORIES.forEach(function(c){
    var o = catOption(c);
    if(o.hidden || (fitLevel(o, b.id)==='no' && !keptPart(o))) return;
    var p = optPrice(o);
    if(p) t.price = (t.price==null ? p : t.price + p);
    if(o.dw!=null && t.weight!=null) t.weight = Math.round((t.weight+o.dw)*10)/10;
  });
  t.hp = t.kw * HP_PER_KW;
  return t;
}

/* ---------- powertrain pairing + bottleneck ---------- */
/* ceiling for one powertrain component: rated kW, or the bike's stock kW when
   the stock option is selected, or null when unrated (never fabricate) */
function ptComp(catId, kwField, estField, label){
  var cat = catById(catId); if(!cat) return null;
  var idx = state.sel[catId]||0;
  var o = cat.options[idx]||cat.options[0];
  var b = bike();
  var kw = o[kwField];
  return {
    label: label, optName: o.name,
    kw: (kw!=null) ? kw : (idx===0 ? b.kw : null),
    est: !!o[estField], rated: kw!=null,
    upgraded: idx!==0
  };
}
function powertrain(){
  var b = bike();
  var parts = [
    ptComp('batteries','battMaxKw','battMaxKwEst','Battery'),
    ptComp('controller','ctrlMaxKw',null,'Controller'),
    ptComp('motor','motorPeakKw',null,'Motor')
  ].filter(Boolean);
  var known = parts.filter(function(p){ return p.kw!=null; });
  var sysKw = known.length ? Math.min.apply(null, known.map(function(p){ return p.kw; })) : b.kw;
  var bottleneck = null;
  if(known.length > 1){
    var lo = Math.min.apply(null, known.map(function(p){ return p.kw; }));
    var hi = Math.max.apply(null, known.map(function(p){ return p.kw; }));
    if(hi > lo) bottleneck = known.filter(function(p){ return p.kw===lo; })[0];
  }
  return { parts: parts, sysKw: sysKw, bottleneck: bottleneck };
}
/* rough gas-bike power comparison for a given hp figure */
function gasEquiv(hp){
  if(hp==null || isNaN(hp)) return '';
  if(hp < 6)  return '≈ 50cc pit bike';
  if(hp < 11) return '≈ 125cc trail bike';
  if(hp < 17) return '≈ 150cc trail bike';
  if(hp < 26) return '≈ 250cc trail bike';
  if(hp < 36) return '≈ 125 2-stroke MX';
  if(hp < 48) return '≈ 250F motocross';
  if(hp < 68) return '≈ 450 motocross';
  return '≈ built 450+';
}
function kwFmt(k){ return (Math.round(k*10)/10)+' kW'; }
function renderPtrain(){
  var pt = powertrain(), chain = $('ptChain'), note = $('ptNote');
  chain.innerHTML = ''; note.innerHTML = '';
  pt.parts.forEach(function(p, i){
    if(i){ var ar = document.createElement('span'); ar.className='pt-arrow'; ar.textContent='→'; chain.appendChild(ar); }
    var d = document.createElement('div');
    d.className = 'pt-part' + (pt.bottleneck===p ? ' bottle' : '');
    var l = document.createElement('span'); l.className='pt-l'; l.textContent = p.label; d.appendChild(l);
    var v = document.createElement('strong');
    v.textContent = p.kw!=null ? kwFmt(p.kw)+(p.est?'*':'') : 'Not verified';
    d.appendChild(v);
    var n = document.createElement('span'); n.className='pt-n';
    n.textContent = p.upgraded ? p.optName : 'stock';
    n.title = p.optName;
    d.appendChild(n);
    if(pt.bottleneck===p){
      var bg = document.createElement('span'); bg.className='pt-bg'; bg.textContent='bottleneck'; d.appendChild(bg);
    }
    chain.appendChild(d);
  });
  var bn = pt.bottleneck;
  if(bn){
    var others = pt.parts.filter(function(p){ return p!==bn && p.kw!=null; });
    var hi = others.length ? Math.max.apply(null, others.map(function(p){ return p.kw; })) : null;
    var t = 'Bottleneck: your '+bn.label.toLowerCase()+' ('+bn.optName+') caps output at '+kwFmt(bn.kw)+
      (hi!=null ? ' — the rest of the powertrain could deliver up to '+kwFmt(hi) : '') + '.';
    if(bn.label==='Battery'){
      var recs = batteryRecs(pt.sysKw);
      if(recs.length) t += ' Better pairings: '+recs.join(', ')+'.';
    }
    note.textContent = t;
    note.className = 'pt-note warn';
  } else {
    var unrated = pt.parts.filter(function(p){ return !p.rated && p.upgraded; });
    note.textContent = unrated.length
      ? 'Powertrain looks balanced on rated parts. ('+unrated.map(function(p){return p.label;}).join(', ')+' unrated — output unknown.)'
      : 'Powertrain is balanced — no single part is holding the others back.';
    note.className = 'pt-note';
  }
  var est = pt.parts.some(function(p){ return p.est; });
  if(est){
    var e = document.createElement('div'); e.className='pt-est';
    e.textContent = '*estimated from the vendor\u2019s amp rating';
    note.appendChild(e);
  }
}
/* batteries (fitting this bike) whose continuous rating meets or beats demand */
function batteryRecs(demand){
  var b = bike(), cat = catById('batteries');
  if(!cat) return [];
  return cat.options
    .filter(function(o){ return o.battMaxKw!=null && o.battMaxKw >= demand && fitLevel(o, b.id)!=='no'; })
    .sort(function(a,c){ return (best(a)?best(a).p:1e12) - (best(c)?best(c).p:1e12); })
    .slice(0,3)
    .map(function(o){ return o.badge || o.name; });
}

/* ---------- bike size filter chips (lightweight / mid-size / full-size) ---------- */
var SIZE_LABEL = { light:'Lightweight', mid:'Mid-size', full:'Full-size' };
function sizeClassName(b){
  if(b.size==='light') return 'Lightweight · Light Bee & Ventus class';
  if(b.size==='mid') return 'Mid-size · Ultra Bee & Bonnell 805 class';
  if(b.size==='full') return 'Full-size · Bonnell 902 & Stark Varg class';
  return 'Size unlisted';
}
function initSizeChips(containerId){
  var host = $(containerId);
  if(!host) return;
  if(!window.__bikeSizeFilter) window.__bikeSizeFilter = 'all';
  var defs = [['all','All bikes'],['light','Lightweight'],['mid','Mid-size'],['full','Full-size']];
  function render(){
    host.innerHTML = '';
    defs.forEach(function(d){
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'sizechip' + (window.__bikeSizeFilter===d[0] ? ' on' : '');
      b.textContent = d[1];
      b.setAttribute('aria-pressed', window.__bikeSizeFilter===d[0] ? 'true' : 'false');
      /* keep focus off the chip so the bike input doesn't blur-close */
      b.addEventListener('mousedown', function(e){ e.preventDefault(); });
      b.addEventListener('click', function(e){
        e.stopPropagation(); /* keep the document click-closer from shutting the list we just opened */
        window.__bikeSizeFilter = d[0];
        document.querySelectorAll('.sizechips').forEach(function(h){
          h.querySelectorAll('.sizechip').forEach(function(c){
            var on = c.textContent===d[1];
            c.classList.toggle('on', on);
            c.setAttribute('aria-pressed', on?'true':'false');
          });
        });
        /* open the matching bike picker, filtered to this size */
        var map = {startSizeChips:'startBikeInput', builderSizeChips:'bikeSelectInput'};
        var inp = document.getElementById(map[containerId]);
        if(inp){
          inp.value = '';
          if(inp._renderItems) inp._renderItems(true);
        } else {
          document.querySelectorAll('.combo-list').forEach(function(l){ l.hidden = true; });
        }
      });
      host.appendChild(b);
    });
  }
  render();
}

/* ---------- searchable bike picker ---------- */
function syncBikeInputs(){
  var b = bike();
  ['startBikeInput','bikeSelectInput'].forEach(function(id){
    var el = $(id);
    if(el && document.activeElement!==el) el.value = b.name;
  });
  var ab = $('alBike'); if(ab) ab.value = state.bike || ''; /* price-drop alert signups are per bike */
}
function initBikePicker(inputId, listId, onPick){
  var input = $(inputId), list = $(listId);
  function close(){ list.hidden = true; }
  function renderItems(showAll){
    var q = showAll ? '' : input.value.trim().toLowerCase();
    var sf = window.__bikeSizeFilter;
    var matches = BIKES.filter(function(b){
      if(sf && sf!=='all' && b.size!==sf) return false;
      return !q || b.name.toLowerCase().indexOf(q)!==-1;
    });
    list.innerHTML = '';
    if(!matches.length){
      var d = document.createElement('div'); d.className='combo-empty';
      d.textContent = 'No bikes match — try another search.';
      list.appendChild(d);
    } else {
      matches.forEach(function(b){
        var btn = document.createElement('button');
        btn.type = 'button'; btn.className = 'combo-item';
        var n = document.createElement('span'); n.textContent = b.name; btn.appendChild(n);
        var p = document.createElement('span'); p.className = 'combo-price';
        p.textContent = money(b.price); btn.appendChild(p);
        btn.addEventListener('mousedown', function(e){
          e.preventDefault(); onPick(b.id); close(); input.blur();
        });
        list.appendChild(btn);
      });
    }
    list.hidden = false;
  }
  input._renderItems = renderItems; /* lets size chips open the filtered list */
  input.addEventListener('input', function(){ renderItems(false); });
  input.addEventListener('focus', function(){ input.select(); renderItems(true); });  input.addEventListener('blur', function(){
    setTimeout(function(){ close(); syncBikeInputs(); }, 150);
  });
  input.addEventListener('keydown', function(e){
    if(e.key==='Enter'){
      var q = input.value.trim().toLowerCase();
      var m = BIKES.filter(function(b){ return b.name.toLowerCase().indexOf(q)!==-1; });
      if(m.length) onPick(m[0].id);
      close(); input.blur();
    } else if(e.key==='Escape'){ close(); input.blur(); }
  });
  document.addEventListener('click', function(e){
    var box = input.closest('.combobox');
    if(box && !box.contains(e.target)) close();
  });
}
function bikeSrcText(b){
  if(b.src==='voro') return 'Bike price at Voro Motors (checked '+CHECKED+')';
  if(b.src==='charged' || b.src==='charged_cycle_works') return 'Bike price via Charged Cycle Works (checked '+CHECKED+')';
  if(b.src==='dealer') return 'Bike price: dealer listing';
  if(b.src==='msrp') return 'Bike price: MSRP';
  return 'Coming soon — price TBD';
}

/* ---------- wizard: one part at a time ---------- */
/* ---------- custom dropdown with hover image previews ---------- */
var HOVER_OK = window.matchMedia && window.matchMedia('(hover:hover) and (pointer:fine)').matches;
var pprev = null, pprevTimer = null;
function pprevEl(){
  if(!pprev){
    pprev = document.createElement('div');
    pprev.id = 'pprev'; pprev.hidden = true;
    document.body.appendChild(pprev);
  }
  return pprev;
}
function hidePprev(){ if(pprevTimer){ clearTimeout(pprevTimer); pprevTimer = null; } if(pprev) pprev.hidden = true; }
function showPprev(o, anchor){
  if(!o.img){ hidePprev(); return; }
  var el = pprevEl(), bb = best(o);
  el.innerHTML = '';
  var im = document.createElement('img'); im.src = o.img; im.alt = o.name;
  el.appendChild(im);
  var nm = document.createElement('div'); nm.className = 'pp-n'; nm.textContent = o.name; el.appendChild(nm);
  var mt = document.createElement('div'); mt.className = 'pp-m';
  mt.textContent = (bb ? money(bb.p)+' · '+bb.v : 'Included');
  el.appendChild(mt);
  el.hidden = false;
  var r = anchor.getBoundingClientRect(), w = 300, h = el.offsetHeight || 340;
  var x = r.right + 12;
  if(x + w > window.innerWidth - 8) x = Math.max(8, r.left - w - 12);
  var y = Math.max(8, Math.min(r.top - 40, window.innerHeight - h - 8));
  el.style.left = x+'px'; el.style.top = y+'px';
}
function armPreview(row, o){
  if(!HOVER_OK || !o.img) return;
  row.addEventListener('mouseenter', function(){
    if(pprevTimer) clearTimeout(pprevTimer);
    pprevTimer = setTimeout(function(){ showPprev(o, row); }, 140);
  });
  row.addEventListener('mouseleave', hidePprev);
}
function optMeta(o, fl){
  var bp = best(o), parts = [];
  parts.push(bp ? money(bp.p) : 'Included');
  var pd = priceDrop(bp); if(pd) parts.push('Price dropped (was '+money(pd.was)+')');
  if(o.wtKg!=null) parts.push((o.wtKg*2.20462).toFixed(1)+' lb');
  if(o.battKwh!=null) parts.push(o.battKwh.toFixed(2)+' kWh');
  if(o.battPeakKw!=null) parts.push(o.battPeakKw+' kW peak');
  if(fl==='verify') parts.push('Fit not verified');
  if(fl==='mod') parts.push('Fits with adapter or mods');
  if(fl==='none') parts.push('No fit data for this bike');
  if(fl==='no') parts.push('Does not fit this bike');
  if(fl==='retired') parts.push('Listing retired');
  return parts.join(' · ');
}
/* battery class: long range (>=4.5 kWh) vs high output (>=40 kW peak). A pack can be both. */
function battClass(o){
  var out = [];
  if(o.battKwh!=null && o.battKwh >= 4.5) out.push('long-range');
  if(o.battPeakKw!=null && o.battPeakKw >= 40) out.push('high-output');
  return out;
}
function renderPick(c, b, host){
    var wrap = document.createElement('div'); wrap.className='ppick'; wrap.setAttribute('data-cat', c.id);
    var vis = [];
    var cur = state.sel[c.id]||0;
    if(!c.options[cur]){ cur = 0; state.sel[c.id] = 0; }
    var nFit = 0;
    c.options.forEach(function(o,i){
      var lf = listFit(o, b.id);
      if(lf==='verify' && !(showAllParts || i===cur)) return;  /* unverified fits only behind "Show all parts" */
      if((lf==='yes' || lf==='mod') && i!==0) nFit++;
      if(!lf){
        /* hidden by default; still shown when "Show all parts" is on, or when it's the part this build already has */
        if(!(showAllParts || i===cur)) return;
        lf = o.hidden ? 'retired' : ((fitLevel(o, b.id)==='no' && ((o.no && o.no.indexOf(b.id)!==-1) || ((fitEvidence(o.pid,b.id)||{}).s==='not_compatible'))) ? 'no' : 'none');
        if(o.hidden && i!==cur) return;
      }
      vis.push({o:o, i:i, fl:lf});
    });
    /* confirmed fits first (stock option stays on top); order is display-only */
    var rank = {yes:0, mod:1, verify:2, none:3, no:4, retired:5};
    vis.sort(function(x,y){ if(x.i===0||y.i===0) return x.i===0?-1:1; return (rank[x.fl]-rank[y.fl]) || (x.i-y.i); });
    var mine = (window.__ux && window.__ux.myBike()===b.id);
    function pick(i){ var prev = state.sel[c.id]||0; state.sel[c.id]=i; if(c.options[i] && c.options[i].pid){ state.keep = state.keep||{}; state.keep[c.options[i].pid]=1; } hidePprev(); render(); saveHash();
      if(window.__ux && prev!==i) window.__ux.changed(c, prev, i); }

    if(!vis.length){
      var nd = document.createElement('div'); nd.className='dd-btn'; nd.setAttribute('aria-disabled','true');
      nd.textContent = 'No parts listed for this bike yet';
      wrap.appendChild(nd);
    } else {
      var dd = document.createElement('div'); dd.className='dd';
      var btn = document.createElement('button'); btn.type='button'; btn.className='dd-btn';
      btn.setAttribute('aria-haspopup','listbox'); btn.setAttribute('aria-expanded','false');
      var list = document.createElement('div'); list.className='dd-list'; list.hidden=true; list.setAttribute('role','listbox');
      function syncBtn(){
        var co = c.options[state.sel[c.id]]||c.options[0], bb = best(co);
        btn.innerHTML='';
        if(co.img){ var t=document.createElement('img'); t.className='dd-thumb'; t.src=co.img; t.alt=''; btn.appendChild(t); }
        var tx=document.createElement('span'); tx.className='dd-cur';
        tx.textContent = co.name+' · '+(bb?money(bb.p):'Included');
        btn.appendChild(tx);
        var ch=document.createElement('span'); ch.className='chev'; ch.textContent='▾'; btn.appendChild(ch);
      }
      function close(){ list.hidden=true; btn.setAttribute('aria-expanded','false'); hidePprev(); }
      vis.forEach(function(v){
        var r = document.createElement('button'); r.type='button'; r.className='dd-opt'+(v.i===cur?' sel':'');
        r.setAttribute('role','option'); r.setAttribute('aria-selected', v.i===cur?'true':'false');
        if(v.o.img){ var t=document.createElement('img'); t.className='dd-thumb'; t.src=v.o.img; t.alt=''; t.loading='lazy'; r.appendChild(t); }
        var tx=document.createElement('span');
        var nm=document.createElement('span'); nm.textContent=v.o.name; tx.appendChild(nm);
        var mt=document.createElement('span'); mt.className='meta'; mt.textContent=optMeta(v.o, v.fl); tx.appendChild(mt);
        battClass(v.o).forEach(function(cls){
          var bdg=document.createElement('span'); bdg.className='battbadge '+cls;
          bdg.textContent = cls==='long-range' ? 'Long range' : 'High output';
          tx.appendChild(bdg);
        });
        if(mine && v.i!==0 && v.o.pid && checkFit(b.id, v.o).status==='confirmed'){
          var fy=document.createElement('span'); fy.className='fyb'; fy.textContent='\u2713 Fits your bike'; tx.appendChild(fy);
        }
        r.appendChild(tx);
        var pr=document.createElement('span'); pr.className='pr';
        var bb=best(v.o); pr.textContent = bb?money(bb.p):'Incl.';
        r.appendChild(pr);
        r.addEventListener('click', function(){ syncBtn(); pick(v.i); });
        armPreview(r, v.o);
        list.appendChild(r);
      });
      btn.addEventListener('click', function(e){
        e.stopPropagation();
        var open = list.hidden;
        document.querySelectorAll('.dd-list').forEach(function(l){ l.hidden=true; });
        document.querySelectorAll('.dd-btn').forEach(function(x){ x.setAttribute('aria-expanded','false'); });
        list.hidden = !open; btn.setAttribute('aria-expanded', String(open));
        if(!open) hidePprev();
      });
      document.addEventListener('keydown', function h(e){ if(e.key==='Escape') close(); });
      syncBtn();
      dd.appendChild(btn); dd.appendChild(list); wrap.appendChild(dd);
    }
    if(!nFit){ var ne = document.createElement('p'); ne.className='nofit-note'; ne.textContent = 'No confirmed-fit parts yet for this bike.'; if(!showAllParts){ var hn = document.createElement('small'); hn.className='nofit-hint'; hn.textContent = ' Tap \u201cShow all parts\u201d above to see unverified options.'; ne.appendChild(hn); } wrap.appendChild(ne); }

    if(vis.length){
    var co = catOption(c), bb = best(co);
    var row = document.createElement('div'); row.className='prow';
    var pl = document.createElement('div'); pl.className='pprice';
    var prChip = document.createElement('span'); prChip.className='pr-chip';
    prChip.textContent = bb ? money(bb.p) : 'Included';
    pl.appendChild(prChip);
    if(bb && bb.v){
      var stChip = document.createElement('span'); stChip.className='store-chip';
      stChip.textContent = bb.v;
      pl.appendChild(stChip);
    }
    if(co.tier){
      var tt = document.createElement('span'); tt.className='tier'; tt.textContent=co.tier;
      pl.appendChild(tt);
    }
    if(co.wtKg!=null){
      var ws = document.createElement('span'); ws.className='tier';
      ws.textContent = 'part: '+(co.wtKg*2.20462).toFixed(1)+' lb';
      pl.appendChild(ws);
    }
    var stk = effectiveStock(co);
    if(stk){
      var sb = document.createElement('span'); sb.className='tier stock-'+stk.replace(/_/g,'-');
      sb.textContent = (stk==='verify' ? 'stock: check' : stk.replace(/_/g,' '))+(co.stockChk ? ' \u00b7 checked '+co.stockChk : '');
      pl.appendChild(sb);
    }
    row.appendChild(pl);
    if(bb && bb.url){
      var a = document.createElement('a'); a.className='buy'; a.href=bb.url;
      a.target='_blank'; a.rel='noopener'+(isAff(bb)?' sponsored':''); a.textContent=(bb.v ? 'Buy at '+bb.v+' →' : 'Buy part →');
      row.appendChild(a);
    }
    wrap.appendChild(row);
    /* fitment explainer: status + why (skip the stock baseline option) */
    if(state.sel[c.id] && co.pid){
      (function(){
        var fr = checkFit(b.id, co);
        var fl = document.createElement('div'); fl.className='fitline fit-'+fr.status;
        var badge = document.createElement('span'); badge.className='fitbadge';
        badge.textContent = FIT_ICON[fr.status]+' '+FIT_LABEL[fr.status];
        fl.appendChild(badge);
        var why = document.createElement('button'); why.type='button'; why.className='fitwhy';
        why.textContent='Why?';
        var det = document.createElement('div'); det.className='fitdetail'; det.hidden=true;
        fr.reasons.forEach(function(rn){
          var p=document.createElement('p'); p.textContent=rn; det.appendChild(p);
        });
        if(fr.evidence && fr.evidence.length){
          var ul=document.createElement('ul');
          fr.evidence.forEach(function(u){
            var li=document.createElement('li'); var ea=document.createElement('a');
            ea.href=u; ea.target='_blank'; ea.rel='noopener';
            try{ ea.textContent=new URL(u).hostname; }catch(e){ ea.textContent=u; }
            li.appendChild(ea); ul.appendChild(li);
          });
          det.appendChild(ul);
        }
        var ck=document.createElement('p'); ck.className='fitchecked';
        ck.textContent='Catalog checked '+fr.checked+'. Fitment is a research snapshot, not live inventory.';
        det.appendChild(ck);
        if(fr.status!=='confirmed'){
          var alts=[]; c.options.forEach(function(o,k){ if(k && o.pid && !o.hidden && o!==co && checkFit(b.id,o).status==='confirmed') alts.push({o:o,k:k}); });
          var ah=document.createElement('p'); ah.className='fitalt-h';
          if(alts.length){
            ah.textContent='Confirmed alternatives for the '+b.name+':'; det.appendChild(ah);
            var al=document.createElement('div'); al.className='fitalts';
            alts.slice(0,3).forEach(function(a){ var bb2=best(a.o);
              var ab=document.createElement('button'); ab.type='button'; ab.className='fitalt';
              ab.textContent=a.o.name+(bb2&&bb2.p!=null?' \u00b7 '+money(bb2.p):'');
              ab.addEventListener('click',function(e){ e.stopPropagation(); var prev=state.sel[c.id]||0; state.sel[c.id]=a.k; render(); saveHash(); if(window.__ux) window.__ux.changed(c,prev,a.k); });
              al.appendChild(ab); });
            det.appendChild(al);
          } else { ah.textContent='No other '+c.name+' option in our catalog is confirmed for the '+b.name+' yet.'; det.appendChild(ah); }
        }
        if(fr.status!=='confirmed') det.hidden=false;
        why.addEventListener('click', function(e){ e.stopPropagation(); det.hidden=!det.hidden; });
        fl.appendChild(why); fl.appendChild(det);
        wrap.appendChild(fl);
      })();
    }
    if(bb && co.prices.length>1){
      var alts = document.createElement('div'); alts.className='alts';
      alts.textContent = 'Also at: '+co.prices.filter(function(p){return p!==bb;})
        .map(function(p){return p.v+' '+(p.p!=null?money(p.p):'price not verified')+(p.chk?'':' (not re-checked)');}).join(' · ')+' — prices checked '+CHECKED;
      wrap.appendChild(alts);
    }
    } /* end if(shown) */
    host.appendChild(wrap);
}
function buildListEl(){
  var b = bike(), t = totals();
  var list = document.createElement('div'); list.className='build-list';
  function row(cat, name, price, url, vendor){
    var r = document.createElement('div'); r.className='brow';
    var l = document.createElement('div');
    if(cat){ var cs=document.createElement('span'); cs.className='c'; cs.textContent=cat; l.appendChild(cs); }
    var n = document.createElement('span'); n.className='n'; n.textContent=name; l.appendChild(n);
    var pr = document.createElement('div');
    var ps = document.createElement('span'); ps.className='p'; ps.textContent=money(price); pr.appendChild(ps);
    if(url){ pr.appendChild(document.createTextNode(' '));
      var a=document.createElement('a'); a.className='rb'; a.href=url; a.target='_blank'; a.rel='noopener'+(isAff(url)?' sponsored':'');
      a.textContent=vendor ? ('Buy at '+vendor) : 'Buy'; pr.appendChild(a); }
    r.appendChild(l); r.appendChild(pr); list.appendChild(r);
  }
  row('', b.name, b.price, '');
  CATEGORIES.forEach(function(c){
    var idx = state.sel[c.id]||0;
    if(idx!==0){ var o=catOption(c), bb=best(o); row(c.name, o.name, bb?bb.p:0, bb?bb.url:'', bb?bb.v:''); }
  });
  var tr = document.createElement('div'); tr.className='brow total';
  tr.innerHTML='<div><span class="n">Total</span></div><div><span class="p">'+(t.tbd?'Not verified':money(t.price))+'</span></div>';
  list.appendChild(tr);
  return list;
}
function renderStep(){
  if(state.step > totalSteps()-1) state.step = totalSteps()-1;
  if(state.step < 0) state.step = 0;
  var host = $('stepBody'); host.innerHTML='';
  var b = bike(), n = GROUPS.length;
  var sb = document.querySelector('#wizard .stepbar');
  if(sb){
    var pills = document.getElementById('stepPills');
    if(!pills){ pills = document.createElement('div'); pills.id = 'stepPills'; pills.className = 'step-pills'; pills.setAttribute('role','tablist'); sb.appendChild(pills); }
    pills.innerHTML = '';
    GROUPS.forEach(function(gr, idx){
      var cnt = 0;
      gr.cats.forEach(function(cid){ if(state.sel && state.sel[cid]) cnt++; });
      var bt = document.createElement('button');
      bt.type = 'button';
      bt.className = 'step-pill' + (idx===state.step ? ' on' : '') + (cnt ? ' has' : '');
      var spn = document.createElement('span'); spn.className='sp-n'; spn.textContent = String(idx+1);
      bt.appendChild(spn);
      bt.appendChild(document.createTextNode(' ' + gr.name));
      if(cnt){ var em = document.createElement('em'); em.className='sp-c'; em.textContent = String(cnt); bt.appendChild(em); }
      bt.addEventListener('click', function(){ state.step = idx; renderStep(); });
      pills.appendChild(bt);
    });
    var rev = document.createElement('button');
    rev.type = 'button';
    rev.className = 'step-pill' + (state.step===n ? ' on' : '');
    rev.textContent = 'Review';
    rev.addEventListener('click', function(){ state.step = n; renderStep(); });
    pills.appendChild(rev);
    var activePill = pills.querySelector('.step-pill.on');
    if(activePill && activePill.scrollIntoView) activePill.scrollIntoView({block:'nearest', inline:'nearest'});
  }
  if(state.step < n){
    var g = GROUPS[state.step];
    var tg = document.createElement('label'); tg.className='showall';
    var cb = document.createElement('input'); cb.type='checkbox'; cb.checked = showAllParts; cb.id='showAllParts';
    cb.addEventListener('change', function(){ showAllParts = cb.checked; renderStep(); });
    tg.appendChild(cb); tg.appendChild(document.createTextNode(' Show all parts (incl. unverified and no-fit-data parts for the '+b.name+')'));
    host.appendChild(tg);
    g.cats.forEach(function(cid){
      var c = catById(cid); if(!c) return;
      var sec = document.createElement('div'); sec.className='csec';
      var head = document.createElement('div'); head.className='chead';
      var nm = document.createElement('div'); nm.className='cname'; nm.textContent = c.name; head.appendChild(nm);
      if(c.blurb){ var bl = document.createElement('div'); bl.className='cblurb'; bl.textContent = c.blurb; head.appendChild(bl); }
      if(c.tips && c.tips.length){
        var det = document.createElement('details'); det.className='ctips-wrap';
        var sum = document.createElement('summary'); sum.textContent = 'Fitment & buying tips ('+c.tips.length+')';
        det.appendChild(sum);
        var ul = document.createElement('ul'); ul.className='ctips';
        c.tips.forEach(function(t){ var li = document.createElement('li'); li.textContent = t; ul.appendChild(li); });
        det.appendChild(ul);
        head.appendChild(det);
      }
      sec.appendChild(head);
      renderPick(c, b, sec);
      host.appendChild(sec);
    });
    $('stepLabel').innerHTML = '<span class="stepnum">STEP '+(state.step+1)+' / '+totalSteps()+'</span> '+g.name;
    $('btnNext').textContent = (state.step===n-1) ? 'Review build' : 'Next';
    $('btnNext').style.display = '';
    $('btnBack').disabled = (state.step===0);
  } else {
    var rb = buyBikeEl(b.id, b.name);
    if(rb){ rb.classList.add('review-buy'); host.appendChild(rb); }
    else { var nb=document.createElement('p'); nb.className='qnote'; nb.textContent='No verified buy link for the '+b.name+' yet.'; host.appendChild(nb); }
    host.appendChild(buildListEl());
    var acts = document.createElement('div'); acts.className='actions';
    [['Reset', doReset], ['Copy', doCopy], ['Share', doShare], ['Export', doExport]].forEach(function(x){
      var btn = document.createElement('button'); btn.className='link'; btn.textContent=x[0];
      btn.addEventListener('click', x[1]); acts.appendChild(btn);
    });
    host.appendChild(acts);
    $('stepLabel').textContent = 'Review your build';
    $('btnNext').style.display = 'none';
    $('btnBack').disabled = false;
  }
  $('stepFill').style.width = ((state.step+1)/totalSteps()*100)+'%';
}

/* ---------- main render ---------- */
function render(){
  hidePprev();
  var b = bike(), t;
  if(state.keepBike !== b.id){ state.keep = {}; state.keepBike = b.id; }
  CATEGORIES.forEach(function(c){
    var i = state.sel[c.id]||0, o = c.options[i];
    if(!o){ state.sel[c.id]=0; return; }
    var lf = listFit(o, b.id);
    if(o.hidden || (lf!=='yes' && lf!=='mod' && !keptPart(o))) state.sel[c.id]=0;
  });
  t = totals();
  syncBikeInputs();
  var bsEl = $('bikeSrc'); bsEl.textContent = bikeSrcText(b);
  if(b.src==='voro' && b.srcUrl){ bsEl.textContent=''; var va=document.createElement('a'); va.href=b.srcUrl; va.target='_blank'; va.rel='noopener sponsored';
    va.textContent='Bike price at Voro Motors (affiliate link)'; bsEl.appendChild(va); bsEl.appendChild(document.createTextNode(' (checked '+CHECKED+(b.msrp?'; MSRP '+money(b.msrp):'')+')')); }

  var img = $('bikeImg'), src = previewSrc();
  setResponsiveBikePhoto(img, src, {eager:true, sizes:'(max-width: 900px) 100vw, 720px'});
  img.alt = b.name + ' e-moto';
  renderPartTray();
  var bbx = $('bikeBuy'); if(bbx){ bbx.innerHTML=''; var be = buyBikeEl(b.id, b.name); if(be) bbx.appendChild(be); }

  var badges = $('badges'); badges.innerHTML='';
  CATEGORIES.forEach(function(c){
    var idx = state.sel[c.id]||0;
    if(idx!==0){
      var o = catOption(c);
      var d = document.createElement('span'); d.className='badge';
      var cat = document.createElement('span'); cat.className='cat'; cat.textContent=c.name;
      d.appendChild(cat); d.appendChild(document.createTextNode(o.badge||o.name));
      badges.appendChild(d);
    }
  });

  $('mTotal').textContent = t.tbd ? 'Not verified' : money(t.price);
  $('mWeight').textContent = t.weight!=null ? (''+t.weight+' lb') : 'Not verified';
  var kwOk = t.kw!=null && !isNaN(t.kw) && t.kw>0;
  $('mKw').textContent = kwOk ? (''+t.kw+' kW') : 'Not verified';
  $('mHp').textContent = kwOk ? (''+Math.round(t.hp)+' hp') : 'Not verified';
  $('mGasEq').textContent = kwOk ? gasEquiv(t.hp) : '';
  renderPtrain();
  renderBuildSum();

  renderStep();
  if(window.__ux) window.__ux.rendered();
  /* real catalog-checked date; if the data has none, drop the dangling "checked" */
  var when = (typeof STOCK_CHECKED!=='undefined' && STOCK_CHECKED) || (typeof CHECKED!=='undefined' && CHECKED) || '';
  var cw = $('checkedWrap');
  if(when){
    ['checkedDate','homeCheckedDate'].forEach(function(id){
      var el = $(id); if(el) el.textContent = when;
    });
  }
  else if(cw){ cw.style.display = 'none'; }
}

/* ---------- builds tab ---------- */
function guideParts(list){
  return list.map(function(p){
    var c = catById(p.cat), o = c.options[p.opt], bb = best(o);
    return {name:o.name, price:bb?bb.p:0, url:bb?bb.url:'', v:bb?bb.v:''};
  });
}
function buildTotal(bikeId, parts, extras){
  var b = bikeById(bikeId), t = b.price||0;
  parts.forEach(function(p){ t += p.price||0; });
  (extras||[]).forEach(function(e){ t += e.price||0; });
  return (bikeById(bikeId).price==null) ? null : t;
}
function copyBuild(bikeId, parts){
  state.bike = bikeId; state.sel = {}; state.step = 0;
  parts.forEach(function(p){ state.sel[p.cat]=p.opt; });
  showTab('builder'); render(); saveHash();
  toast('Build loaded into the builder.');
}
/* public hook for the quiz (quiz.js): open the builder with a bike
   selected and NO parts selected */
window.openBikeInBuilder = function(bikeId){
  if(!bikeById(bikeId)) return;
  $('start').hidden = true; $('app').hidden = false;
  state.bike = bikeId; state.sel = {}; state.step = 0;
  showTab('builder'); render(); saveHash(); window.scrollTo(0,0);
  toast('Bike loaded — pick your parts.');
};
function partCard(opts){
  var host = opts.host, b = bikeById(opts.bikeId);
  var card = document.createElement('div'); card.className='card';
  var img = document.createElement('img'); img.src=opts.img; img.alt=b.name+' electric dirt bike'; img.loading='lazy';
  card.appendChild(img);
  var body = document.createElement('div'); body.className='body';
  var own = document.createElement('div'); own.className='owner'; own.textContent=opts.kicker;
  body.appendChild(own);
  var h = document.createElement('h3'); h.textContent=opts.title; body.appendChild(h);
  if(opts.blurb){ var bl=document.createElement('p'); bl.className='blurb'; bl.textContent=opts.blurb; body.appendChild(bl); }
  var ul = document.createElement('ul');
  var parts = guideParts(opts.parts);
  parts.forEach(function(p){
    var li=document.createElement('li');
    var n=document.createElement('span'); n.textContent=p.name;
    var pr=document.createElement('span'); pr.textContent=money(p.price);
    if(p.url){ var pa=document.createElement('a'); pa.className='rb'; pa.href=p.url; pa.target='_blank'; pa.rel='noopener'+(isAff(p)?' sponsored':'');
      pa.textContent=p.v?('Buy at '+p.v):'Buy'; pr.appendChild(document.createTextNode(' ')); pr.appendChild(pa); }
    li.appendChild(n); li.appendChild(pr); ul.appendChild(li);
  });
  (opts.extras||[]).forEach(function(e){
    var li=document.createElement('li');
    var n=document.createElement('span'); n.textContent=e.name+' (not in catalog)';
    var pr=document.createElement('span'); pr.textContent=money(e.price);
    li.appendChild(n); li.appendChild(pr); ul.appendChild(li);
  });
  var gbb = buyBikeEl(opts.bikeId, b.name, true); if(gbb) body.appendChild(gbb);
  body.appendChild(ul);
  var gt=document.createElement('div'); gt.className='gtotal';
  var gl=document.createElement('span'); gl.textContent='Total';
  var gv=document.createElement('span');
  var tot=buildTotal(opts.bikeId, parts, opts.extras);
  gv.textContent = tot==null ? 'Not verified' : money(tot);
  gt.appendChild(gl); gt.appendChild(gv); body.appendChild(gt);
  var btn=document.createElement('button'); btn.className='copybtn'; btn.textContent='Copy this build';
  btn.addEventListener('click', function(){ copyBuild(opts.bikeId, opts.parts); });
  body.appendChild(btn);
  card.appendChild(body); host.appendChild(card);
}
function renderBuilds(){
  /* guide bike picker: one bike at a time, three tier options */
  var gb = $('guideBikes'); gb.innerHTML='';
  var bikes = [];
  GUIDES.forEach(function(gd){ if(bikes.indexOf(gd.bike)<0) bikes.push(gd.bike); });
  if(!state.guideBike || bikes.indexOf(state.guideBike)<0) state.guideBike = bikes[0];
  bikes.forEach(function(bid){
    var b = bikeById(bid);
    var btn = document.createElement('button');
    btn.className = 'gbike' + (bid===state.guideBike ? ' on' : '');
    var im = document.createElement('img'); im.src=bikeImgSrc(bid,1); im.decoding='async'; im.alt=b.name+' electric dirt bike'; im.loading='lazy';
    var nm = document.createElement('span'); nm.textContent=b.name;
    btn.appendChild(im); btn.appendChild(nm);
    btn.addEventListener('click', function(){ state.guideBike=bid; renderBuilds(); });
    gb.appendChild(btn);
  });
  var g = $('buildGuides'); g.innerHTML='';
  var s2 = document.createElement('div');
  s2.className = 'gstep';
  s2.innerHTML = '<span class="gnum">2</span> Pick one of the 3 options for the '+bikeById(state.guideBike).name;
  g.appendChild(s2);
  var grid = document.createElement('div'); grid.className='ggrid'; g.appendChild(grid);
  GUIDES.forEach(function(gd){
    if(gd.bike!==state.guideBike) return;
    var r = resolveGuide(gd);
    if(r.issues.length){ if(window.console) console.info('Guide hidden ('+gd.bike+'/'+gd.tier+'):', r.issues.join('; ')); return; }
    guideCard(grid, gd, r);
  });
  if(!grid.children.length){
    var em=document.createElement('p'); em.className='blurb';
    em.textContent='No guide for this bike passes our fit and price checks yet.'; g.appendChild(em);
  }
}

/* ---------- build guides: resolve + publish gate ----------
   A guide is shown only when every part is a CONFIRMED fit for the bike,
   has a price that was checked on the retailer page, and the bike has a price. */
function resolveGuide(gd){
  var b = bikeById(gd.bike), issues = [], rows = [], cats = {};
  if(!b) return {issues:['unknown bike'], rows:[]};
  if(b.price==null) issues.push('bike price unknown');
  (gd.pids||[]).forEach(function(pid){
    var hit = null;
    CATEGORIES.forEach(function(c){ c.options.forEach(function(o,i){ if(!hit && o.pid===pid) hit={c:c,o:o,i:i}; }); });
    if(!hit){ issues.push(pid+': not in catalog'); return; }
    if(cats[hit.c.id]){ issues.push(pid+': two parts in '+hit.c.id); return; }
    cats[hit.c.id] = 1;
    var fr = checkFit(b.id, hit.o), bp = best(hit.o);
    if(fr.status!=='confirmed') issues.push(pid+': fit '+fr.status);
    if(!bp || bp.p==null) issues.push(pid+': no price');
    else if(!bp.chk) issues.push(pid+': price not re-checked');
    rows.push({cat:hit.c, opt:hit.o, idx:hit.i, fit:fr, bp:bp});
  });
  return {issues:issues, rows:rows, bike:b};
}
window.resolveGuide = resolveGuide;
function bikePriceTag(b){ return b.src==='msrp' ? ' (MSRP)' : b.src==='voro' ? ' (at Voro Motors)' : ''; }
/* est. system power for a set of rows: min of rated battery/controller/motor, stock kW for the rest */
var PT = {batteries:['battMaxKw','battery'], controller:['ctrlMaxKw','controller'], motor:['motorPeakKw','motor']};
function ptEstimate(b, rows){
  var lim = [];
  Object.keys(PT).forEach(function(cid){
    var x = rows.find(function(y){ return y.cat.id===cid; });
    var kw = x ? x.opt[PT[cid][0]] : b.kw;
    if(kw!=null) lim.push({kw:kw, name:(x?'':'stock ')+PT[cid][1]});
  });
  if(!lim.length) return null;
  return lim.reduce(function(p,q){ return q.kw<p.kw?q:p; });
}
function renderPower(){
  var host = $('powerList'); if(!host) return; host.innerHTML='';
  (window.POWER||[]).forEach(function(pw){
    var r = resolveGuide({bike:pw.bike, pids:pw.pids}), b = r.bike;
    if(!b || r.issues.length){ if(window.console) console.info('Power combo hidden ('+pw.bike+'):', r.issues.join('; ')); return; }
    var sub = r.rows.reduce(function(t,x){ return t+x.bp.p; }, 0), est = ptEstimate(b, r.rows);
    var card = document.createElement('section'); card.className='pcard'; card.id='power-'+b.id;
    var hd = document.createElement('div'); hd.className='pc-head';
    var im = document.createElement('img'); im.src=bikeImgSrc(b.id,1); im.alt=b.name+' electric dirt bike'; im.loading='lazy'; im.width=800; im.height=500;
    var ht = document.createElement('div');
    var k = document.createElement('div'); k.className='owner'; k.textContent=b.name; ht.appendChild(k);
    var h = document.createElement('h3'); h.textContent=pw.title; ht.appendChild(h);
    if(est){ var pe=document.createElement('div'); pe.className='gpower';
      pe.textContent='Est. system power: '+est.kw+' kW, limited by the '+est.name+' rating (stock '+b.kw+' kW)'; ht.appendChild(pe); }
    hd.appendChild(im); hd.appendChild(ht); card.appendChild(hd);
    var ul = document.createElement('ul'); ul.className='gparts';
    r.rows.forEach(function(x){
      var li=document.createElement('li');
      var n=document.createElement('span'); n.className='gp-name';
      var sm=document.createElement('small'); sm.textContent=x.cat.name; n.appendChild(sm);
      n.appendChild(document.createTextNode(x.opt.name));
      var meta=document.createElement('div'); meta.className='feat-meta';
      var chip=document.createElement('span'); chip.className='bsum-fit fit-'+x.fit.status; chip.textContent=FIT_ICON[x.fit.status]+' '+FIT_LABEL[x.fit.status]; meta.appendChild(chip);
      if(x.fit.evidence && x.fit.evidence[0]){ var ev=document.createElement('a'); ev.className='pc-src'; ev.href=x.fit.evidence[0]; ev.target='_blank'; ev.rel='noopener';
        try{ ev.textContent='Fit source: '+new URL(x.fit.evidence[0]).hostname.replace(/^www\./,''); }catch(e){ ev.textContent='Fit source'; } meta.appendChild(ev); }
      n.appendChild(meta);
      var note=document.createElement('p'); note.className='pc-note'; note.textContent=x.fit.reasons[0]; n.appendChild(note);
      if(x.bp.url){ var bw=document.createElement('div'); bw.className='gp-buy'; var pa=document.createElement('a'); pa.className='rb'; pa.href=x.bp.url; pa.target='_blank';
        pa.rel='noopener'+(x.bp.aff?' sponsored':''); if(x.bp.aff) pa.className+=' rb-voro'; pa.textContent='Buy at '+x.bp.v; bw.appendChild(pa); n.appendChild(bw); }
      var pr=document.createElement('span'); pr.className='gp-price'; pr.textContent=money(x.bp.p); var xdb=dropBadge(x.bp); if(xdb) pr.appendChild(xdb);
      li.appendChild(n); li.appendChild(pr); ul.appendChild(li);
    });
    card.appendChild(ul);
    var tot=document.createElement('div'); tot.className='gtotals';
    [['Power parts', money(sub)],[b.name+bikePriceTag(b)+' + power', money(b.price+sub)]].forEach(function(l,i){
      var d=document.createElement('div'); d.className='gtl'+(i===1?' gtl-total':'');
      var x1=document.createElement('span'); x1.textContent=l[0]; var x2=document.createElement('span'); x2.textContent=l[1];
      d.appendChild(x1); d.appendChild(x2); tot.appendChild(d); });
    card.appendChild(tot);
    if(b.src==='voro' && b.srcUrl){ var vb=document.createElement('a'); vb.className='rb rb-voro gvoro'; vb.href=b.srcUrl; vb.target='_blank'; vb.rel='noopener sponsored'; vb.textContent='Buy the '+b.name+' at Voro Motors ('+money(b.price)+')'; card.appendChild(vb); }
    var pc=document.createElement('div'); pc.className='gpc';
    [['Why it works',pw.why,'gpros'],['Watch out',pw.watch,'gcons']].forEach(function(z){
      var col=document.createElement('div'); col.className=z[2]; var hh=document.createElement('strong'); hh.textContent=z[0]; col.appendChild(hh);
      var l=document.createElement('ul'); z[1].forEach(function(t){ var li=document.createElement('li'); li.textContent=t; l.appendChild(li); }); col.appendChild(l); pc.appendChild(col); });
    card.appendChild(pc);
    var nt=document.createElement('p'); nt.className='gnote'; nt.textContent='Prices checked '+CHECKED+' on the retailer pages; shipping, tax and install not included. Power is an estimate from the part ratings, not a dyno number.';
    card.appendChild(nt);
    var btn=document.createElement('button'); btn.className='copybtn'; btn.textContent='Customize this build';
    btn.addEventListener('click', function(){ copyBuild(b.id, r.rows.map(function(x){ return {cat:x.cat.id, opt:x.idx}; })); window.scrollTo(0,0); });
    card.appendChild(btn);
    host.appendChild(card);
  });
}
function openPower(hash){
  $('start').hidden = true; $('app').hidden = false;
  showTab('power');
  var el = hash && hash.length>7 ? document.getElementById(hash.slice(1)) : null;
  if(el) el.scrollIntoView(); else window.scrollTo(0,0);
}
(function(){ var pb=$('powerBack'); if(pb) pb.addEventListener('click', function(e){ e.preventDefault(); history.replaceState(null,'',location.pathname); showTab('builds'); }); })();
window.addEventListener('hashchange', function(){ if(/^#power/.test(location.hash)) openPower(location.hash); });
var TIER_LABEL = {budget:'Budget', smart:'Smart money', dream:'Dream'};
function guideCard(host, gd, r){
  var b = r.bike, sub = 0;
  r.rows.forEach(function(x){ sub += x.bp.p; });
  var card = document.createElement('div'); card.className='card gcard gtier-'+gd.tier;
  var img = document.createElement('img'); img.src=bikeImgSrc(b.id,1); img.alt=b.name+' electric dirt bike';
  img.loading='lazy'; img.decoding='async'; img.width=800; img.height=500; card.appendChild(img);
  var body = document.createElement('div'); body.className='body';
  var k = document.createElement('div'); k.className='owner'; k.textContent=TIER_LABEL[gd.tier]+' \u00b7 '+money(sub)+' in parts';
  body.appendChild(k);
  var h = document.createElement('h3'); h.textContent=gd.name; body.appendChild(h);
  var bl = document.createElement('p'); bl.className='blurb'; bl.textContent=gd.blurb; body.appendChild(bl);
  var conf = document.createElement('div'); conf.className='gconf';
  conf.textContent='\u2713 All '+r.rows.length+' parts: Confirmed fit for the '+b.name;
  conf.title='Each part\u2019s seller listing names this bike. Tap "Why?" in the builder for sources.';
  body.appendChild(conf);
  var ul = document.createElement('ul'); ul.className='gparts';
  r.rows.forEach(function(x){
    var li = document.createElement('li');
    var n = document.createElement('span'); n.className='gp-name';
    var sm = document.createElement('small'); sm.textContent=x.cat.name; n.appendChild(sm);
    n.appendChild(document.createTextNode(x.opt.name));
    if(effectiveStock(x.opt)==='out_of_stock'){ var so=document.createElement('em'); so.className='gp-oos'; so.textContent=' \u00b7 out of stock at last check'; n.appendChild(so); }
    var pr = document.createElement('span'); pr.className='gp-price'; pr.textContent=money(x.bp.p); var xdb2=dropBadge(x.bp); if(xdb2) pr.appendChild(xdb2);
    if(x.bp.url){ var pa=document.createElement('a'); pa.className='rb'; pa.href=x.bp.url; pa.target='_blank';
      pa.rel='noopener'+(x.bp.aff?' sponsored':''); if(x.bp.aff) pa.className+=' rb-voro'; pa.textContent='Buy at '+x.bp.v; var bw=document.createElement('div'); bw.className='gp-buy'; bw.appendChild(pa); n.appendChild(bw); }
    li.appendChild(n); li.appendChild(pr); ul.appendChild(li);
  });
  body.appendChild(ul);
  var tot = document.createElement('div'); tot.className='gtotals';
  [[b.name+bikePriceTag(b), money(b.price)],['Parts', money(sub)],['Total', money(b.price+sub)]].forEach(function(l,i){
    var d=document.createElement('div'); d.className='gtl'+(i===2?' gtl-total':'');
    var x1=document.createElement('span'); x1.textContent=l[0]; var x2=document.createElement('span'); x2.textContent=l[1];
    d.appendChild(x1); d.appendChild(x2); tot.appendChild(d);
  });
  body.appendChild(tot);
  if(b.src==='voro' && b.srcUrl){ var vb=document.createElement('a'); vb.className='rb rb-voro gvoro'; vb.href=b.srcUrl; vb.target='_blank'; vb.rel='noopener sponsored'; vb.textContent='Buy the '+b.name+' at Voro Motors'; body.appendChild(vb); }
  if(gd.power){
    var pwr = (window.POWER||[]).find(function(x){ return x.bike===gd.power; });
    var pr2 = pwr ? resolveGuide({bike:gd.power, pids:pwr.pids}) : null;
    if(pr2 && !pr2.issues.length){
      var psub = pr2.rows.reduce(function(t,x){ return t+x.bp.p; }, 0), est = ptEstimate(b, pr2.rows);
      var pl = document.createElement('div'); pl.className='gpowlink';
      var t1 = document.createElement('span'); t1.textContent = 'With the power upgrade: '+money(b.price+sub+psub)+' (+'+money(psub)+(est?', est. '+est.kw+' kW':'')+')';
      var a1 = document.createElement('a'); a1.href='#power-'+gd.power; a1.textContent='See power upgrades \u2192';
      pl.appendChild(t1); pl.appendChild(a1); body.appendChild(pl);
    }
  }
  var pc = document.createElement('div'); pc.className='gpc';
  [['Pros',gd.pros,'gpros'],['Cons',gd.cons,'gcons']].forEach(function(z){
    if(!z[1] || !z[1].length) return;
    var col=document.createElement('div'); col.className=z[2];
    var hh=document.createElement('strong'); hh.textContent=z[0]; col.appendChild(hh);
    var l=document.createElement('ul'); z[1].forEach(function(t){ var li=document.createElement('li'); li.textContent=t; l.appendChild(li); });
    col.appendChild(l); pc.appendChild(col);
  });
  body.appendChild(pc);
  var note = document.createElement('p'); note.className='gnote';
  note.textContent='Prices checked '+CHECKED+' on the retailer pages; shipping, tax and install not included.';
  body.appendChild(note);
  var btn = document.createElement('button'); btn.className='copybtn'; btn.textContent='Customize this build';
  btn.addEventListener('click', function(){ copyBuild(b.id, r.rows.map(function(x){ return {cat:x.cat.id, opt:x.idx}; })); });
  body.appendChild(btn);
  var gbb = buyBikeEl(b.id, b.name, true); if(gbb) body.appendChild(gbb);
  card.appendChild(body); host.appendChild(card);
}

/* ---------- tabs / start ---------- */
function showTab(which){
  $('tabBuilder').classList.toggle('on', which==='builder');
  $('tabBuilds').classList.toggle('on', which==='builds');
  $('tabUpcoming').classList.toggle('on', which==='upcoming');
  var tu = $('tabUsed'); if(tu) tu.classList.toggle('on', which==='used');
  var tq = $('tabQuiz'); if(tq) tq.classList.toggle('on', which==='quiz');
  var tc = $('tabCompare'); if(tc) tc.classList.toggle('on', which==='compare');
  $('builderPane').hidden = which!=='builder';
  $('buildsPane').hidden = which!=='builds';
  $('upcomingPane').hidden = which!=='upcoming';
  var qp = $('quizPane'); if(qp) qp.hidden = which!=='quiz';
  var cp = $('comparePane'); if(cp) cp.hidden = which!=='compare';
  var up = $('usedPane'); if(up) up.hidden = which!=='used';
  var pp = $('powerPane'); if(pp) pp.hidden = which!=='power';
  if(which==='power'){ $('tabBuilds').classList.add('on'); renderPower(); }
  if(which==='builds') renderBuilds();
  if(which==='upcoming') renderUpcoming();
  if(which==='used' && typeof renderUsed==='function') renderUsed();
}
$('tabBuilder').addEventListener('click', function(){ showTab('builder'); });
$('tabBuilds').addEventListener('click', function(){ showTab('builds'); });
$('tabUpcoming').addEventListener('click', function(){ showTab('upcoming'); });
var tabQuizEl = $('tabQuiz'); if(tabQuizEl) tabQuizEl.addEventListener('click', function(){ if(window.__quiz && window.__quiz.startQuiz) window.__quiz.startQuiz(); });
var tabCompareEl = $('tabCompare'); if(tabCompareEl) tabCompareEl.addEventListener('click', function(){ showTab('compare'); if(window.__compare && window.__compare.renderCompare) window.__compare.renderCompare(); });
var tabUsedEl = $('tabUsed'); if(tabUsedEl) tabUsedEl.addEventListener('click', function(){ showTab('used'); });

/* ---------- upcoming bikes ---------- */
var STATUS_LABEL = {'shipping':'Shipping now','preorder':'Pre-order','announced':'Announced','rumored':'Rumored'};
function renderUpcoming(){
  var host = $('upcomingList'); host.innerHTML='';
  UPCOMING.forEach(function(u){
    if(u.status==='shipping') return; /* released bikes don't belong in Upcoming */
    var card = document.createElement('div'); card.className='card';
    /* never show a different bike's photo: no catalog photo = neutral placeholder */
    if(u.bikeId || u.img){
      var img = document.createElement('img');
      img.src = u.img || bikeImgSrc(u.bikeId,1);
      img.alt = u.name + ' electric dirt bike'; img.loading='lazy'; img.decoding='async';
      img.width = 800; img.height = 500;
      card.appendChild(img);
    } else {
      var ph = document.createElement('div'); ph.className='imgph';
      ph.textContent = 'Official photo not released yet';
      card.appendChild(ph);
    }
    var body = document.createElement('div'); body.className='body';
    var top = document.createElement('div'); top.className='urow';
    var h = document.createElement('h3'); h.textContent = u.name; top.appendChild(h);
    var st = document.createElement('span'); st.className='ustatus '+u.status; st.textContent = STATUS_LABEL[u.status]||u.status;
    top.appendChild(st); body.appendChild(top);
    if(u.date){ var d = document.createElement('div'); d.className='udate'; d.textContent = u.date; body.appendChild(d); }
    if(u.blurb){ var bl = document.createElement('p'); bl.className='blurb'; bl.textContent = u.blurb; body.appendChild(bl); }
    var meta = document.createElement('div'); meta.className='umeta';
    if(u.price){ var pr = document.createElement('span'); pr.textContent = money(u.price)+' MSRP'; meta.appendChild(pr); }
    if(u.source){ var a = document.createElement('a'); a.href=u.source; a.target='_blank'; a.rel='noopener'; a.textContent='Source'; meta.appendChild(a); }
    body.appendChild(meta);
    if(u.bikeId && bikeById(u.bikeId)){
      var btn = document.createElement('button'); btn.className='copybtn'; btn.textContent='Build it';
      (function(bid){ btn.addEventListener('click', function(){
        state.bike = bid; state.sel = {}; state.step = 0;
        showTab('builder'); render(); saveHash();
      }); })(u.bikeId);
      body.appendChild(btn);
    }
    card.appendChild(body); host.appendChild(card);
  });
  $('upcomingNote').textContent = 'Release dates change — checked '+UPCOMING_CHECKED+'.';
}

/* ---------- submit-your-part modal ---------- */
var SUBMIT_EMAIL = 'ebikepartspicker@gmail.com'; /* inbox for vendor part submissions */
var IMGV = '4.5.0'; /* bump when bike images change so browsers refetch */
/* real manufacturer/dealer photos, background removed, standardized 1600x1000 (16:10); small=800x500 */
/* noPhoto bikes (no real photo on file yet) get the neutral "Photo coming soon" placeholder, never a lookalike. */
function bikeImgSrc(id, small){ var b = bikeById(id); return 'img/bikes/'+((b && b.noPhoto) ? 'no-photo' : id)+(small?'-800':'')+'.webp?v='+IMGV; }
window.bikeImgSrc = bikeImgSrc; /* used by quiz.js / compare.js */
/* Responsive bike photo: keep 800w in srcset so the builder LCP is not the 1600px file. */
function setResponsiveBikePhoto(el, fullSrc, opts){
  if(!el || !fullSrc) return;
  opts = opts || {};
  var src800 = fullSrc.indexOf('-800.webp') !== -1 ? fullSrc : fullSrc.replace(/\.webp(\?|$)/, '-800.webp$1');
  var sizes = opts.sizes || '(max-width: 900px) 100vw, 720px';
  var set = src800+' 800w, '+(fullSrc.indexOf('-800.webp')!==-1 ? fullSrc.replace('-800.webp','.webp') : fullSrc)+' 1600w';
  if(el.getAttribute('srcset')!==set || el.getAttribute('src')!==src800){
    el.setAttribute('sizes', sizes);
    el.setAttribute('srcset', set);
    el.src = src800;
  }
  if(opts.eager){ el.loading='eager'; try{ el.fetchPriority='high'; }catch(e){} }
  if(opts.alt) el.alt = opts.alt;
}

(function(){
  var overlay = $('suggestOverlay');
  if(!overlay) return;
  var catSel = $('sgCat');
  CATEGORIES.forEach(function(c){
    var o = document.createElement('option'); o.value = c.name; o.textContent = c.name;
    catSel.appendChild(o);
  });
  /* populate bike multi-select with real bikes */
  var bikeSel = $('sgBikes');
  if(bikeSel && typeof BIKES!=='undefined'){
    BIKES.forEach(function(b){
      var o = document.createElement('option'); o.value = b.name; o.textContent = b.name;
      bikeSel.appendChild(o);
    });
  }
  function open(){ overlay.hidden = false; document.body.style.overflow='hidden'; }
  function close(){ overlay.hidden = true; document.body.style.overflow=''; }
  $('btnSuggest').addEventListener('click', open);
  $('suggestClose').addEventListener('click', close);
  overlay.addEventListener('click', function(e){ if(e.target===overlay) close(); });
  document.addEventListener('keydown', function(e){ if(e.key==='Escape' && !overlay.hidden) close(); });
  function val(id){ return $(id).value.trim(); }
  function selectedBikes(){
    var sel = $('sgBikes');
    if(!sel) return '';
    var out = [];
    for(var i=0; i<sel.options.length; i++){
      if(sel.options[i].selected) out.push(sel.options[i].value);
    }
    return out.join(', ');
  }
  $('sgSubmit').addEventListener('click', function(){
    var err = $('sgErr');
    if(!val('sgName') || !val('sgUrl')){ err.hidden = false; return; }
    err.hidden = true;
    var lines = [
      'Part submission for eBikePartsPicker', '',
      'Brand / company: '+(val('sgBrand')||'—'),
      'Contact email: '+(val('sgEmail')||'—'),
      'Part name: '+val('sgName'),
      'Product URL: '+val('sgUrl'),
      'Price: '+(val('sgPrice')?'$'+val('sgPrice'):'—'),
      'Category: '+(val('sgCat')||'—'),
      'Fits: '+(selectedBikes()||'—'), '',
      'About: '+(val('sgWhy')||'—')
    ];
    var text = lines.join('\n');
    $('sgPreview').textContent = text;
    var subj = 'Part submission: '+val('sgName');
    $('sgMail').href = SUBMIT_EMAIL
      ? 'mailto:'+SUBMIT_EMAIL+'?subject='+encodeURIComponent(subj)+'&body='+encodeURIComponent(text)
      : '#';
    $('sgMail').style.display = SUBMIT_EMAIL ? '' : 'none';
    $('suggestForm').hidden = true;
    $('suggestDone').hidden = false;
    $('sgCopy').onclick = function(){
      (navigator.clipboard ? navigator.clipboard.writeText(text) : Promise.reject())
        .then(function(){ toast('Copied — send it our way!'); },
              function(){ toast('Copy failed — select the text manually.'); });
    };
  });
  $('sgAgain').addEventListener('click', function(){
    $('suggestDone').hidden = true;
    $('suggestForm').hidden = false;
    ['sgBrand','sgEmail','sgName','sgUrl','sgPrice','sgWhy'].forEach(function(id){ $(id).value=''; });
    catSel.value = '';
    var bs = $('sgBikes');
    if(bs){ for(var i=0; i<bs.options.length; i++) bs.options[i].selected = false; }
  });
})();

/* ---------- share / export ---------- */
function summary(){
  var b = bike(), t = totals();
  var lines = ['eBikePartsPicker build — '+b.name,
    'Total: '+(t.tbd?'Not verified':money(t.price)),
    'Weight: '+(t.weight!=null?t.weight+' lb':'Not verified'),
    'Power: '+t.kw+' kW / '+Math.round(t.hp)+' hp',''];
  CATEGORIES.forEach(function(c){
    var idx=state.sel[c.id]||0;
    if(idx!==0) lines.push(c.name+': '+catOption(c).name);
  });
  lines.push('', 'Estimates checked '+CHECKED+' — verify before buying.', 'Build: '+location.origin+'/b/'+state.bike+'/'+location.hash);
  return lines.join('\n');
}
function toast(msg){ var t=$('toast'); t.textContent=msg; t.style.display='block';
  clearTimeout(t._h); t._h=setTimeout(function(){ t.style.display='none'; }, 3200); }
function saveHash(){
  /* save parts by stable part id (pid), not list position, so shared builds survive catalog updates */
  var s = {};
  CATEGORIES.forEach(function(c){
    var i = state.sel[c.id]; if(!i) return;
    var o = c.options[i]; s[c.id] = (o && o.pid) ? o.pid : i;
  });
  history.replaceState(null,'','#'+encodeURIComponent(JSON.stringify({b:state.bike, s:s})));
}
function loadHash(){
  try{
    if(location.hash){
      var h = JSON.parse(decodeURIComponent(location.hash.slice(1)));
      if(h.b && bikeById(h.b)) state.bike = h.b;
      state.keep = {}; state.keepBike = state.bike;
      if(h.s) CATEGORIES.forEach(function(c){
        var v = h.s[c.id], i = v;
        if(typeof v === 'string'){ i = -1; c.options.forEach(function(o,k){ if(o.pid===v) i=k; }); }
        if(Number.isInteger(i) && i>=0 && i<c.options.length){ state.sel[c.id]=i; if(c.options[i].pid) state.keep[c.options[i].pid]=1; }
      });
    }
  }catch(e){}
}

$('btnStart').addEventListener('click', function(){
  $('start').hidden = true; $('app').hidden = false;
  state.step = 0;
  render(); saveHash(); window.scrollTo(0,0);
});
$('btnBack').addEventListener('click', function(){
  if(state.step>0){ state.step--; render(); window.scrollTo(0,0); }
});
$('btnNext').addEventListener('click', function(){
  if(state.step<totalSteps()-1){ state.step++; render(); window.scrollTo(0,0); }
});
/* Notify-me signup (start page): saved via /api/submit (contact type); email app only if storage is down */
(function(){
  var btn = $('notifyBtn'), inp = $('notifyEmail'), err = $('notifyErr');
  if(!btn || !inp) return;
  function mailFallback(v){
    var subj = 'Notify list signup';
    var body = 'Please notify me when new bikes and parts are added.\n\nEmail: '+v;
    location.href = 'mailto:ebikepartspicker@gmail.com?subject='+encodeURIComponent(subj)+'&body='+encodeURIComponent(body);
    toast('Opening your mail app to confirm the signup.');
  }
  function submit(){
    var v = inp.value.trim();
    if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)){ if(err) err.hidden = false; return; }
    if(err) err.hidden = true;
    btn.disabled = true;
    fetch('/api/submit',{method:'POST',headers:{'content-type':'application/json'},
      body:JSON.stringify({type:'contact',name:'Notify list signup',email:v,message:'Notify me when new bikes and parts are added.',page:location.pathname})})
      .then(function(r){ return r.json(); })
      .then(function(j){
        btn.disabled = false;
        if(j && j.ok){ inp.value=''; toast('You\u2019re on the list. We\u2019ll email you when new bikes and parts are added.'); return; }
        if(j && j.error==='bad_email'){ if(err) err.hidden = false; return; }
        mailFallback(v);
      })
      .catch(function(){ btn.disabled = false; mailFallback(v); });
  }
  btn.addEventListener('click', submit);
  inp.addEventListener('keydown', function(e){ if(e.key==='Enter') submit(); });
})();
/* Share my build: same hash format the builder already saves/restores */
var shb = $('btnShareBuild');
if(shb) shb.addEventListener('click', function(){
  saveHash();
  var url = location.origin+'/b/'+state.bike+'/'+location.hash;
  function done(){ toast('Build link copied — share it anywhere.'); }
  if(navigator.clipboard && navigator.clipboard.writeText){
    navigator.clipboard.writeText(url).then(done, function(){ toast('Copy failed — copy the address bar link instead.'); });
  } else {
    toast('Copy this link: '+url);
  }
});
function doReset(){
  CATEGORIES.forEach(function(c){ state.sel[c.id]=0; }); state.step=0; render(); saveHash(); toast('Build reset.');
}
function doCopy(){
  var txt = summary();
  if(navigator.clipboard && navigator.clipboard.writeText){
    navigator.clipboard.writeText(txt).then(function(){ toast('Summary copied.'); }, function(){ toast(txt); });
  } else toast(txt);
}
function doShare(){
  saveHash(); toast('Build saved in this page link. Copy the address to share.');
}
function doExport(){
  var blob = new Blob([summary()],{type:'text/plain'});
  var a = document.createElement('a'); a.href = URL.createObjectURL(blob);
  a.download = 'ebikepartspicker-build.txt'; a.click();
  setTimeout(function(){ URL.revokeObjectURL(a.href); }, 2000);
}

try{ var mb = JSON.parse(localStorage.getItem('ebpp.bike')||'null'); if(mb && bikeById(mb)) state.bike = mb; }catch(e){}
loadHash();
/* one global handler: clicking outside any open part dropdown closes it */
document.addEventListener('click', function(e){
  if(!e.target.closest || !e.target.closest('.dd')){
    hidePprev();
    document.querySelectorAll('.dd-list').forEach(function(l){ l.hidden = true; });
    document.querySelectorAll('.dd-btn[aria-expanded]').forEach(function(x){ x.setAttribute('aria-expanded','false'); });
  }
});
initBikePicker('startBikeInput', 'startBikeList', function(id){
  state.bike = id; syncBikeInputs();
  var hero = $('heroImg'), b = bikeById(id);
  if(hero && b){ setResponsiveBikePhoto(hero, bikeImgSrc(b.id), {eager:true, sizes:'(max-width: 900px) 100vw, 900px', alt:b.name+' electric dirt bike'}); }
});
initBikePicker('bikeSelectInput', 'bikeSelectList', function(id){
  state.bike = id; state.step = 0; syncBikeInputs(); render(); saveHash();
});
initSizeChips('startSizeChips');
/* homepage: popular bikes (real photos) -> one tap into the builder */
(function(){
  var host = $('popGrid'); if(!host) return; host.innerHTML='';
  ['bonnell-805rx','ultrabee','lightbee','ss20','sr','komodo','ventus-plus','altis-sigma'].forEach(function(id){
    var b = bikeById(id); if(!b) return;
    var btn = document.createElement('button'); btn.type='button'; btn.className='pop-card';
    btn.setAttribute('aria-label','Build a '+b.name);
    var im = document.createElement('img'); im.src = bikeImgSrc(id,1); im.alt = b.name+' electric dirt bike';
    im.loading=(host.children.length<4?'eager':'lazy'); im.decoding='async'; im.width=800; im.height=500;
    var nm = document.createElement('strong'); nm.textContent = b.name;
    var meta = document.createElement('small');
    meta.textContent = (b.price!=null ? money(b.price) : 'Price not verified') + (b.kw ? ' \u00b7 '+b.kw+' kW' : '');
    btn.appendChild(im); btn.appendChild(nm); btn.appendChild(meta);
    btn.addEventListener('click', function(){ window.openBikeInBuilder(id); });
    host.appendChild(btn);
  });
})();
/* homepage: featured owner builds. Shows CURRENT fit / price / stock for every
   part and labels anything unconfirmed honestly (no publishing gate: it's a real bike).
   A build shows only with a real owner photo (fb.photo), or stockPhotoOk for the
   original card that uses the stock bike image. Never stock/AI photos as owner photos. */
(function(){
  var host = $('featBuild'); if(!host || typeof BUILDS==='undefined' || !BUILDS.length) return;
  BUILDS.forEach(function(fb){ if(fb && (fb.photo || fb.stockPhotoOk)) renderFeatBuild(host, fb); });
  if(host.children.length){ var sb=document.createElement('p'); sb.className='feat-submit'; sb.innerHTML='Built something? <a href="/submit-build">Submit your build</a> with real photos of your bike.'; host.appendChild(sb); }
})();
function renderFeatBuild(host, fb){
  var b = bikeById(fb.bike); if(!b || !fb.pids) return;
  var rows = [];
  fb.pids.forEach(function(pid){
    CATEGORIES.forEach(function(c){ c.options.forEach(function(o,i){ if(o.pid===pid && !rows.some(function(r){return r.o.pid===pid;})) rows.push({c:c,o:o,i:i}); }); });
  });
  if(!rows.length) return;
  var card = document.createElement('div'); card.className='feat-card';
  var fig = document.createElement('figure'); fig.className='feat-fig';
  var im = document.createElement('img');
  if(fb.photo){ im.src=fb.photo; im.alt=fb.photoAlt || (fb.owner+'\u2019s '+b.name); fig.className+=' feat-fig-owner'; }
  else { im.src=bikeImgSrc(b.id,1); im.alt=b.name+' electric dirt bike'; }
  im.loading=(host.children.length<1?'eager':'lazy'); im.decoding='async'; im.width=800; im.height=500; fig.appendChild(im);
  var cap = document.createElement('figcaption');
  cap.textContent = fb.photo ? (fb.photoCaption || (fb.owner+'\u2019s '+b.name+' (owner photo)'))
    : (b.id==='ventus-plus'?'Studio render of the '+b.name:'Stock '+b.name+' photo');
  fig.appendChild(cap);
  card.appendChild(fig);
  var body = document.createElement('div'); body.className='feat-body';
  var k = document.createElement('div'); k.className='owner'; k.textContent='Featured build \u00b7 '+fb.owner; body.appendChild(k);
  var h = document.createElement('h3'); h.textContent=fb.title; body.appendChild(h);
  if(fb.blurb){ var p=document.createElement('p'); p.className='blurb'; p.textContent=fb.blurb; body.appendChild(p); }
  var ul = document.createElement('ul'); ul.className='gparts';
  var sub = 0, unver = 0, unconf = 0;
  rows.forEach(function(r){
    var fr = checkFit(b.id, r.o), bp = best(r.o);
    if(fr.status!=='confirmed') unconf++;
    var li = document.createElement('li');
    var n = document.createElement('span'); n.className='gp-name';
    var sm = document.createElement('small'); sm.textContent=r.c.name; n.appendChild(sm);
    n.appendChild(document.createTextNode(r.o.name));
    var chip = document.createElement('span'); chip.className='bsum-fit fit-'+fr.status;
    chip.textContent=FIT_ICON[fr.status]+' '+FIT_LABEL[fr.status]; chip.title=fr.reasons[0];
    var meta = document.createElement('div'); meta.className='feat-meta'; meta.appendChild(chip);
    var fst = effectiveStock(r.o);
    if(fst==='out_of_stock' || fst==='unknown' || fst==='verify' || !fst){
      var st=document.createElement('em'); st.className='gp-oos';
      st.textContent = fst==='out_of_stock' ? 'out of stock at last check' : (fst==='verify' ? 'stock: check' : 'stock unknown'); meta.appendChild(st);
    }
    n.appendChild(meta);
    var pr = document.createElement('span'); pr.className='gp-price';
    if(bp && bp.p!=null){
      sub += bp.p; pr.textContent = money(bp.p); var fdb=dropBadge(bp); if(fdb) pr.appendChild(fdb);
      if(!bp.chk){ unver++; var nv=document.createElement('small'); nv.className='feat-nv'; nv.textContent='price not verified'; pr.appendChild(nv); }
      if(bp.url){ var bw=document.createElement('div'); bw.className='gp-buy'; var pa=document.createElement('a'); pa.className='rb';
        pa.href=bp.url; pa.target='_blank'; pa.rel='noopener'+(bp.aff?' sponsored':''); if(bp.aff) pa.className+=' rb-voro'; pa.textContent='Buy at '+bp.v; bw.appendChild(pa); n.appendChild(bw); }
    } else { pr.textContent='Price not verified'; unver++; }
    li.appendChild(n); li.appendChild(pr); ul.appendChild(li);
  });
  body.appendChild(ul);
  var tot = document.createElement('div'); tot.className='gtotals';
  [[b.name+bikePriceTag(b), b.price!=null?money(b.price):'Not verified'],['Parts', money(sub)],['Total', b.price!=null?money(b.price+sub):'Not verified']].forEach(function(l,i){
    var d=document.createElement('div'); d.className='gtl'+(i===2?' gtl-total':'');
    var x1=document.createElement('span'); x1.textContent=l[0]; var x2=document.createElement('span'); x2.textContent=l[1];
    d.appendChild(x1); d.appendChild(x2); tot.appendChild(d);
  });
  body.appendChild(tot);
  if(b.src==='voro' && b.srcUrl){ var vb=document.createElement('a'); vb.className='rb rb-voro gvoro'; vb.href=b.srcUrl; vb.target='_blank'; vb.rel='noopener sponsored'; vb.textContent='Buy the '+b.name+' at Voro Motors'; body.appendChild(vb); }
  var note = document.createElement('p'); note.className='gnote';
  note.textContent = (unconf ? unconf+' of '+rows.length+' parts are not a confirmed fit for the '+b.name+'. ' : '')+
    (unver ? unver+' price'+(unver>1?'s':'')+' not verified. ' : '')+'Prices checked '+CHECKED+'; shipping, tax and install not included.';
  body.appendChild(note);
  var btn = document.createElement('button'); btn.type='button'; btn.className='copybtn'; btn.textContent='Customize this build';
  btn.addEventListener('click', function(){
    $('start').hidden = true; $('app').hidden = false;
    copyBuild(b.id, rows.map(function(r){ return {cat:r.c.id, opt:r.i}; })); window.scrollTo(0,0);
  });
  body.appendChild(btn);
  card.appendChild(body); host.appendChild(card); host.hidden = false;
}
initSizeChips('builderSizeChips');
syncBikeInputs();
/* start-page live stats: real catalog counts, or hide the row — never dashes */
(function(){
  var row = document.querySelector('.stats');
  try{
    if(typeof BIKES==='undefined' || typeof CATEGORIES==='undefined' || !BIKES.length) throw 0;
    var seen = {}, pc = 0;
    CATEGORIES.forEach(function(c){ c.options.forEach(function(o){ if(o && o.pid && !o.hidden && !seen[o.pid]){ seen[o.pid]=1; pc++; } }); });
    var sb=$('statBikes'), sp=$('statParts'), sc=$('statCats');
    if(sb) sb.textContent = BIKES.length;
    if(sp) sp.textContent = pc;
    if(sc) sc.textContent = CATEGORIES.length;
  }catch(e){
    if(row) row.style.display = 'none';
  }
})();
/* shared build link? skip the start page */
if(/^#power/.test(location.hash)){ openPower(location.hash); }
else if(location.hash){
  $('start').hidden = true; $('app').hidden = false;
  render(); window.scrollTo(0,0);
}

/* ---------- selected-part tray: real product photos of non-stock picks ---------- */
function goToCat(cid){
  for(var i=0;i<GROUPS.length;i++){ if(GROUPS[i].cats.indexOf(cid)>=0){ state.step=i; break; } }
  render();
  var p = document.querySelector('.bcol-right'); if(p && window.innerWidth<900) p.scrollIntoView({behavior:'smooth'});
}
function renderPartTray(){
  var tray = $('partTray'); if(!tray) return;
  tray.innerHTML = '';
  var picks = [];
  CATEGORIES.forEach(function(c){
    var idx = state.sel[c.id]||0; if(!idx) return;
    var o = c.options[idx]; if(o && o.img) picks.push({c:c, o:o});
  });
  var MAX = window.innerWidth < 640 ? 3 : 4, shown = picks.length > MAX ? MAX-1 : picks.length;
  picks.slice(0, shown).forEach(function(p){
    var b = document.createElement('button'); b.className='pt'; b.type='button';
    b.setAttribute('aria-label', p.c.name+': '+p.o.name);
    var im = document.createElement('img'); im.src = p.o.img; im.alt = ''; im.loading='lazy';
    var tip = document.createElement('span'); tip.className='tip'; tip.textContent = p.o.name;
    b.appendChild(im); b.appendChild(tip);
    b.addEventListener('click', function(){ goToCat(p.c.id); });
    tray.appendChild(b);
  });
  if(picks.length > shown){
    var m = document.createElement('button'); m.className='pt more'; m.type='button';
    m.textContent = '+'+(picks.length-shown);
    var rest = picks.slice(shown).map(function(p){ return p.o.name; }).join(', ');
    m.setAttribute('aria-label', 'More parts: '+rest); m.title = rest;
    m.addEventListener('click', function(){ state.step = GROUPS.length; render(); });
    tray.appendChild(m);
  }
}
window.addEventListener('resize', function(){ renderPartTray(); });
/* small public surface for ux.js (search, my bike, mobile bar, undo) */
window.__app = {
  state: state, render: render, saveHash: saveHash, checkFit: checkFit, fitLevel: fitLevel, best: best,
  money: money, bikeById: bikeById, catById: catById, totals: totals, showTab: showTab, toast: toast,
  catOption: catOption, groups: GROUPS, goToCat: goToCat,
  inBuilder: function(){ return !$('app').hidden && !$('builderPane').hidden; },
  review: function(){ state.step = GROUPS.length; render(); var r=document.querySelector('.bcol-right'); if(r) r.scrollIntoView({behavior:'smooth'}); },
  setBike: function(id){ /* remembered bike: adopt it only while no parts are picked */
    if(!bikeById(id)) return;
    var any = CATEGORIES.some(function(c){ return state.sel[c.id]; });
    if(any) return;
    state.bike = id; syncBikeInputs();
    var hero = $('heroImg'), b = bikeById(id);
    if(hero && b && !$('start').hidden){ setResponsiveBikePhoto(hero, bikeImgSrc(b.id), {eager:true, sizes:'(max-width: 900px) 100vw, 900px', alt:b.name+' electric dirt bike'}); }
    if(!$('app').hidden){ state.step = 0; render(); saveHash(); }
  }
};
document.dispatchEvent(new Event('ebpp:app'));
})();
