/* eBikePartsPicker scroll polish v1 (2026-11-29). Tags the sections motion.js/polish.js leave static so
   scroll-polish.css can reveal them as they scroll in. Scroll-driven only; nothing plays on its own.
   No-op for prefers-reduced-motion. Never edits content, links, forms or tracking. */
(function () {
  'use strict';
  var mq = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)');
  if (!document.querySelector || (mq && mq.matches)) return;
  var css = !!(window.CSS && CSS.supports && CSS.supports('animation-timeline', 'view()'));
  var root = document.documentElement, io = null;
  if (!css && 'IntersectionObserver' in window) {
    root.classList.add('sp-io');
    io = new IntersectionObserver(function (es) {
      es.forEach(function (e) { if (e.isIntersecting) { e.target.classList.add('sp-in'); io.unobserve(e.target); } });
    }, { rootMargin: '0px 0px -8% 0px', threshold: 0.08 });
  }
  /* revealable groups: [container selector, child selector]. Items share a stagger index per row. */
  var GROUPS = [
    ['.home-faq', ':scope > h2, :scope > details'],
    ['.home-about', ':scope > *'],
    ['#buildGuides', ':scope > *'],
    ['#usedGrid', ':scope > *'],
    ['#uxShelf', ':scope > *'],
    ['.sitefoot', ':scope > nav']
  ];
  var PX = '#popGrid .pop-card img, #guideBikes img, #upcomingList img';
  function tag(n, i) {
    if (n.__sp) return; n.__sp = 1;
    n.style.setProperty('--sp-i', String(i % 4));
    if (css) { n.classList.add('sp-rv'); return; }
    if (!io) return;
    if (n.getBoundingClientRect().top < window.innerHeight * 0.92) return; /* never hide what is on screen */
    n.classList.add('sp-pre'); io.observe(n);
  }
  function scan() {
    GROUPS.forEach(function (g) {
      [].forEach.call(document.querySelectorAll(g[0]), function (c) {
        if (c.offsetParent === null && c.tagName !== 'FOOTER') return;
        [].forEach.call(c.querySelectorAll(g[1]), tag);
      });
    });
    if (css) [].forEach.call(document.querySelectorAll(PX), function (im) { if (!im.__sp) { im.__sp = 1; im.classList.add('sp-px'); } });
  }
  function later() { (window.requestIdleCallback || function (f) { return setTimeout(f, 120); })(scan); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', later); else later();
  /* grids that app.js fills later (guides, used parts) and tab switches */
  var mo = new MutationObserver(function () { clearTimeout(mo.t); mo.t = setTimeout(scan, 80); });
  ['buildGuides', 'usedGrid', 'uxShelf', 'guideBikes', 'upcomingList', 'app', 'start'].forEach(function (id) {
    var n = document.getElementById(id); if (!n) return;
    mo.observe(n, (id === 'app' || id === 'start') ? { attributes: true, attributeFilter: ['hidden'] } : { childList: true });
  });
  if (mq && mq.addEventListener) mq.addEventListener('change', function (e) {
    if (!e.matches) return; mo.disconnect(); if (io) io.disconnect();
    [].forEach.call(document.querySelectorAll('.sp-rv,.sp-px,.sp-pre'), function (n) { n.classList.remove('sp-rv', 'sp-px', 'sp-pre'); });
    root.classList.remove('sp-io');
  });
})();
