/* eBikePartsPicker UI polish v1 (2026-11-29): calmer part picker. DISPLAY ONLY.
   app.js still builds every step, option, price, fit badge and buy link exactly as before; this file
   only regroups what it rendered: each category becomes an accordion row (name, current pick, count of
   confirmed fits), the category tips fold behind a "Tips" toggle, and long part lists get a filter box
   plus "Show N more". It never changes fitment data, prices, statuses, links or tracking attributes,
   and it never changes which parts are listed (that is still app.js + the "Show all parts" switch). */
(function () {
  'use strict';
  var body = document.getElementById('stepBody');
  if (!body || !window.MutationObserver) return;
  var LIMIT = 8;            /* options shown before "Show N more" */
  var open = {};            /* category id -> true/false (this visit only) */
  var lastStep = null, uid = 0;

  function el(tag, cls, txt) { var n = document.createElement(tag); if (cls) n.className = cls; if (txt != null) n.textContent = txt; return n; }
  function A() { return window.__app; }

  /* confirmed fits that the list shows for this bike (same rules app.js uses; read-only) */
  function confirmedCount(cat) {
    var a = A(); if (!a || !window.listFit) return null;
    var c = a.catById(cat), b = a.state && a.state.bike; if (!c || !b) return null;
    var n = 0;
    c.options.forEach(function (o, i) {
      if (!i || !o.pid || o.hidden) return;
      try { if (window.listFit(o, b) === 'yes' && a.checkFit(b, o).status === 'confirmed') n++; } catch (e) {}
    });
    return n;
  }
  function picked(cat) { var a = A(); return !!(a && a.state && a.state.sel && a.state.sel[cat]); }

  function enhanceList(dd) {
    var list = dd.querySelector('.dd-list'); if (!list || list.__pk) return; list.__pk = 1;
    var opts = [].slice.call(list.querySelectorAll('.dd-opt'));
    if (opts.length <= LIMIT) return;
    var f = el('div', 'pk-filter'), inp = el('input');
    inp.type = 'search'; inp.placeholder = 'Filter ' + opts.length + ' parts'; inp.setAttribute('aria-label', 'Filter parts in this list'); inp.autocomplete = 'off';
    f.appendChild(inp); list.insertBefore(f, list.firstChild);
    var more = el('button', 'pk-more'); more.type = 'button';
    var none = el('div', 'pk-none', 'No parts match. Clear the filter to see them all.'); none.hidden = true;
    list.appendChild(none); list.appendChild(more);
    var all = opts.length <= LIMIT + 3;  /* never hide just one to three parts behind a button */
    function apply() {
      var q = inp.value.trim().toLowerCase(), shown = 0, hiddenN = 0;
      opts.forEach(function (o, i) {
        var hit = !q || o.textContent.toLowerCase().indexOf(q) !== -1;
        var keep = hit && (q || all || i < LIMIT || o.classList.contains('sel'));
        o.classList.toggle('pk-x', !keep);
        if (keep) shown++; else if (hit) hiddenN++;
      });
      none.hidden = shown > 0;
      more.hidden = !hiddenN;
      more.textContent = 'Show ' + hiddenN + ' more';
    }
    inp.addEventListener('input', apply);
    inp.addEventListener('click', function (e) { e.stopPropagation(); });
    more.addEventListener('click', function (e) { e.stopPropagation(); all = true; apply(); var nx = opts[LIMIT]; if (nx && nx.focus) nx.focus(); });
    apply();
  }

  function setOpen(sec, tog, bd, on) {
    tog.setAttribute('aria-expanded', on ? 'true' : 'false');
    bd.hidden = !on; sec.classList.toggle('open', on);
  }

  function enhance() {
    var secs = [].slice.call(body.children).filter(function (n) { return n.classList && n.classList.contains('csec') && !n.__pk; });
    if (!secs.length) return;
    var lab = document.getElementById('stepLabel'), step = lab ? lab.textContent : '';
    var newStep = step !== lastStep; lastStep = step;
    var all = [].slice.call(body.querySelectorAll(':scope > .csec'));
    var few = all.length <= 2;  /* short steps stay fully open */
    var anyOpen = all.some(function (s) { var p = s.querySelector('.ppick'); return p && open[p.getAttribute('data-cat')]; });
    var nPicked = 0;
    secs.forEach(function (sec, idx) {
      sec.__pk = 1;
      var pick = sec.querySelector('.ppick'); if (!pick) return;
      var cat = pick.getAttribute('data-cat');
      var head = sec.querySelector('.chead'), nameEl = head && head.querySelector('.cname');
      var name = nameEl ? nameEl.textContent : cat;
      var cur = pick.querySelector('.dd-cur'), isPicked = picked(cat);
      if (isPicked) nPicked++;
      sec.classList.add('pk'); sec.classList.toggle('picked', isPicked);

      var id = 'pk' + (++uid);
      var tog = el('button', 'pk-tog'); tog.type = 'button'; tog.setAttribute('aria-controls', id);
      var dot = el('span', 'pk-dot', isPicked ? '\u2713' : ''); dot.setAttribute('aria-hidden', 'true');
      var txt = el('span', 'pk-txt');
      txt.appendChild(el('span', 'pk-name', name));
      txt.appendChild(el('span', 'pk-cur', cur ? cur.textContent : (pick.textContent || '').trim()));
      tog.appendChild(dot); tog.appendChild(txt);
      var n = confirmedCount(cat);
      if (n != null) { var badge = el('span', 'pk-n' + (n ? '' : ' zero'), n + ' confirmed'); tog.appendChild(badge); }
      var ch = el('span', 'pk-chev'); ch.setAttribute('aria-hidden', 'true');
      ch.innerHTML = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="m6 9 6 6 6-6"/></svg>';
      tog.appendChild(ch);

      var bd = el('div', 'pk-body'); bd.id = id;
      /* blurb + tips fold behind one small toggle */
      if (head) {
        var extra = [].slice.call(head.children).filter(function (c) { return c !== nameEl; });
        if (extra.length) {
          var det = el('details', 'pk-tips'); det.appendChild(el('summary', null, 'Buying tips'));
          extra.forEach(function (c) { det.appendChild(c); });
          head.appendChild(det);
        }
      }
      while (sec.firstChild) bd.appendChild(sec.firstChild);
      sec.appendChild(tog); sec.appendChild(bd);

      if (newStep && !(cat in open)) open[cat] = false;
      var on = few || !!open[cat] || (!anyOpen && idx === 0 && newStep);
      if (on && !few) open[cat] = true;
      setOpen(sec, tog, bd, on);
      tog.addEventListener('click', function () {
        var now = tog.getAttribute('aria-expanded') !== 'true';
        if (now && !few) {   /* one open at a time keeps the step short */
          [].slice.call(body.querySelectorAll(':scope > .csec.pk.open')).forEach(function (s) {
            if (s === sec) return; var t = s.querySelector(':scope > .pk-tog'), b2 = s.querySelector(':scope > .pk-body');
            var p2 = s.querySelector('.ppick'); if (p2) open[p2.getAttribute('data-cat')] = false;
            if (t && b2) setOpen(s, t, b2, false);
          });
        }
        open[cat] = now; setOpen(sec, tog, bd, now);
        if (now && tog.getBoundingClientRect().top < 60) tog.scrollIntoView({ block: 'start', behavior: 'smooth' });
      });
      var dd = pick.querySelector('.dd'); if (dd) enhanceList(dd);
    });
    /* step summary under the step progress bar */
    var bar = document.querySelector('#wizard .stepbar');
    if (bar) {
      var s = bar.querySelector('.pk-stepsum'); if (!s) { s = el('p', 'pk-stepsum'); s.setAttribute('aria-live', 'polite'); bar.appendChild(s); }
      var tot = all.length, np = all.filter(function (x) { var p = x.querySelector('.ppick'); return p && picked(p.getAttribute('data-cat')); }).length;
      s.innerHTML = ''; var bb = el('b', null, String(np)); s.appendChild(bb);
      s.appendChild(document.createTextNode(' of ' + tot + ' upgraded in this step \u00b7 the rest stay stock'));
      s.hidden = false;
    }
  }
  function clearSum() { var s = document.querySelector('#wizard .pk-stepsum'); if (s && !body.querySelector(':scope > .csec')) s.hidden = true; }

  /* app.js re-renders the whole step on every pick; regroup in the same microtask, before paint */
  var mo = new MutationObserver(function () { if (!A()) return; enhance(); clearSum(); });
  mo.observe(body, { childList: true });
  document.addEventListener('ebpp:app', function () { enhance(); clearSum(); });
  if (A()) enhance();

  /* tapping a part photo on the bike opens that category's row */
  document.addEventListener('click', function (e) {
    var t = e.target.closest && e.target.closest('#partTray .pt'); if (!t || !A()) return;
    var nm = (t.getAttribute('aria-label') || '').split(': ')[0];
    (typeof CATEGORIES !== 'undefined' ? CATEGORIES : []).forEach(function (c) { if (c.name === nm) { Object.keys(open).forEach(function (k) { open[k] = false; }); open[c.id] = true; } });
  }, true);
})();
