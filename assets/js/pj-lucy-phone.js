/* PEPPER JUNCTION — LUCY'S CANDLESTICK PHONE ON THE BAR (Phase 1, added 2026-12-18)
   Places the phone on the bar counter. Phase 1 is placement only: no ring, no tap action yet.
   Later phases (Lucy's panel, incoming calls, the Information line) build on this element. */
(function () {
  'use strict';
  var BASE = (document.currentScript && document.currentScript.src || '').replace(/assets\/js\/pj-lucy-phone\.js.*$/, '');

  function init() {
    var wrap = document.querySelector('.bartender-panorama-wrap');
    if (!wrap || wrap.querySelector('.pj-lucy-phone')) return;
    var phone = document.createElement('div');
    phone.className = 'pj-lucy-phone';
    phone.id = 'pj-lucy-phone';
    phone.innerHTML = '<img src="' + BASE + 'assets/lucy/pj-lucy-bar-phone.webp" alt="" width="251" height="320" draggable="false">';
    wrap.appendChild(phone);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
