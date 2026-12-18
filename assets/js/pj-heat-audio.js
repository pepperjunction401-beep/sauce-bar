/* PEPPER JUNCTION — LUCY HEAT ONE-LINERS ON PRODUCT PAGES (added 2026-12-18)
   Puts a small Lucy phone button next to the "How it Hits™" and "Heat Finish™" values.
   Tapping it plays Lucy's one-liner for that term. Add-on only: it waits for the page's own
   script to fill in the values, then adds the button. Unknown or empty values get no button. */
(function () {
  'use strict';
  var BASE = (document.currentScript && document.currentScript.src || '').replace(/assets\/js\/pj-heat-audio\.js.*$/, '');
  var CLIPS = {
    'water park': 'water-park', 'jacuzzi heat': 'jacuzzi-heat', 'bonfire': 'bonfire',
    'rip current': 'rip-current', 'rogue wave': 'rogue-wave', 'tsunami': 'tsunami',
    'mutual split': 'mutual-split', 'thanks for stopping by': 'thanks-for-stopping-by',
    'no hard feelings': 'no-hard-feelings', 'stays for coffee': 'stays-for-coffee',
    'escorted out': 'escorted-out', 'say goodnight': 'say-goodnight'
  };
  var IDS = ['class-how-hits', 'class-heat-finish'];
  var audio = null, playingBtn = null;

  function key(t) { return String(t || '').toLowerCase().replace(/[\u2122\u00ae]/g, '').replace(/\s+/g, ' ').trim(); }

  function stop() {
    if (audio) { audio.pause(); audio = null; }
    if (playingBtn) { playingBtn.classList.remove('is-playing'); playingBtn.setAttribute('aria-pressed', 'false'); playingBtn = null; }
  }

  function play(btn) {
    var wasThis = playingBtn === btn;
    stop();
    if (wasThis) return;                       // second tap stops it
    audio = new Audio(BASE + 'assets/audio/lucy/heat/' + btn.dataset.clip + '.mp3');
    playingBtn = btn;
    btn.classList.add('is-playing');
    btn.setAttribute('aria-pressed', 'true');
    audio.addEventListener('ended', stop);
    audio.addEventListener('error', stop);
    var p = audio.play();
    if (p && p.catch) p.catch(stop);
  }

  function sync(valEl) {
    var label = valEl.childNodes.length ? (valEl.firstChild.nodeType === 3 ? valEl.firstChild.nodeValue : valEl.textContent) : '';
    var clip = CLIPS[key(label)];
    var btn = valEl.parentNode.querySelector('.pj-ha-btn');
    if (!clip) { if (btn) btn.remove(); return; }
    if (btn && btn.dataset.clip === clip) return;
    if (!btn) {
      btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'pj-ha-btn';
      btn.setAttribute('aria-pressed', 'false');
      btn.innerHTML = '<img src="' + BASE + 'assets/icons/pj-lucy-phone-disc.png" alt="" width="32" height="32">';
      btn.addEventListener('click', function () { play(btn); });
      valEl.insertAdjacentElement('afterend', btn);
    }
    btn.dataset.clip = clip;
    btn.setAttribute('aria-label', 'Hear Lucy explain ' + key(label).replace(/\b\w/g, function (c) { return c.toUpperCase(); }));
    btn.title = 'Hear what this means';
  }

  function init() {
    IDS.forEach(function (id) {
      var el = document.getElementById(id);
      if (!el) return;
      el.parentNode.classList.add('pj-ha-item');
      sync(el);
      new MutationObserver(function () { sync(el); }).observe(el, { childList: true, characterData: true, subtree: true });
    });
    document.addEventListener('visibilitychange', function () { if (document.hidden) stop(); });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
