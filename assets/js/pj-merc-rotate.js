/* PEPPER JUNCTION — MERCANTILE "TURN YOUR PHONE" PROMPT (added 2026-12-17)
   Websites can't rotate a phone (iPhone doesn't allow it at all), so when the Mercantile
   is open on a phone held upright, this shows an animated phone tipping sideways.
   It disappears as soon as the phone is turned. The X (or a tap outside the card) hides it
   until the visitor leaves the Mercantile. Add-on only: watches the Mercantile layers. */
(function () {
  'use strict';
  var IDS = ['pj-merc-cabinet', 'pj-merc-shelf', 'pj-merc-detail'];
  var portraitQ = window.matchMedia('(orientation:portrait)');
  var coarseQ = window.matchMedia('(pointer:coarse)');
  var dismissed = false, box = null, prevFocus = null;

  var ICON = '<svg class="pj-rot-icon" viewBox="0 0 96 96" aria-hidden="true">' +
    '<path d="M70 22a26 26 0 0 1 8 22" fill="none" stroke="#6b0f1a" stroke-width="3" stroke-linecap="round"/>' +
    '<path d="M73 41l5 4 3-6" fill="none" stroke="#6b0f1a" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>' +
    '<g class="pj-rot-phone"><rect x="34" y="20" width="28" height="52" rx="5" fill="#2a170c" stroke="#d4ab55" stroke-width="3"/>' +
    '<rect x="38" y="27" width="20" height="36" rx="1.5" fill="#e9c477" opacity=".35"/>' +
    '<circle cx="48" cy="67" r="2" fill="#d4ab55"/></g></svg>';

  function layers() { return IDS.map(function (id) { return document.getElementById(id); }).filter(Boolean); }
  function mercOpen() { return layers().some(function (l) { return l.classList.contains('is-visible'); }); }
  function isPhone() { return coarseQ.matches && Math.min(window.innerWidth, window.innerHeight) <= 650; }

  function build() {
    box = document.createElement('div');
    box.className = 'pj-rot';
    box.hidden = true;
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-label', 'Turn your phone sideways');
    box.innerHTML = '<div class="pj-rot-card">' + ICON + '<b>Turn your phone sideways</b>' +
      '<button type="button" class="pj-rot-close" aria-label="Keep it upright">\u00d7</button></div>';
    box.addEventListener('click', function (e) {
      if (e.target === box || e.target.closest('.pj-rot-close')) { dismissed = true; update(); }
    });
    document.body.appendChild(box);
  }

  function update() {
    if (!box) return;
    var open = mercOpen();
    if (!open) dismissed = false;               // leaving the Mercantile resets the X
    var show = open && !dismissed && isPhone() && portraitQ.matches;
    if (box.hidden === !show) return;
    box.hidden = !show;
    if (show) { prevFocus = document.activeElement; box.querySelector('.pj-rot-close').focus({ preventScroll: true }); }
    else if (prevFocus && prevFocus.focus && document.contains(prevFocus)) { prevFocus.focus({ preventScroll: true }); prevFocus = null; }
  }

  function init() {
    if (!layers().length) return;
    build();
    var mo = new MutationObserver(update);
    layers().forEach(function (l) { mo.observe(l, { attributes: true, attributeFilter: ['class'] }); });
    if (portraitQ.addEventListener) portraitQ.addEventListener('change', update); else portraitQ.addListener(update);
    window.addEventListener('resize', update);
    update();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
