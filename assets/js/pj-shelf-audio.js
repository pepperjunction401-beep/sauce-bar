/* PEPPER JUNCTION — MERCANTILE SHELF AUDIO
   Adds the gramophone "Listen" buttons to the Mercantile shelves.
   Add-on only: it watches the existing shelf (#pj-merc-products) and draws on top of it.
   It never edits the shelf code, the catalog or the cart.
   Clips and captions live in assets/audio/shelf/shelf-audio.json:
     - an item with one slug   -> gramophone under that bottle
     - an item with many slugs -> one gramophone under that group of bottles
     - an item with "shelf"    -> plays from the Listen legend under that shelf (matched by shelf title) */
(function () {
  'use strict';
  var MANIFEST = 'assets/audio/shelf/shelf-audio.json';
  var LINGER_MS = 4000; // caption stays this long after a line ends
  var ICON = '<svg viewBox="0 0 64 64" fill="none" stroke="#D4AB55" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">' +
    '<circle cx="32" cy="32" r="31.1" stroke="#7A1E2C" stroke-width="1.2"/><circle cx="32" cy="32" r="29" stroke-width="3"/>' +
    '<g transform="translate(8.03 9.53) scale(.7)" stroke-width="4.1"><path d="M9 50 H41 V58 H9 Z"/><path d="M12 58 V60.5 M38 58 V60.5"/>' +
    '<ellipse cx="25" cy="46.5" rx="14" ry="3.2"/><path d="M35 45.5 V40 Q35 36.5 31 35.8 L28.2 35.3"/><path d="M27.5 35.7 Q41.0 26.4 54.9 27.4"/>' +
    '<path d="M25.5 33.3 Q36.8 21.5 38.1 7.6"/><ellipse cx="46.5" cy="17.5" rx="6.0" ry="13.0" transform="rotate(-40.4 46.5 17.5)"/></g></svg>';

  var slots = document.getElementById('pj-merc-products');
  var shelf = document.getElementById('pj-merc-shelf');
  var detail = document.getElementById('pj-merc-detail');
  if (!slots || !shelf) return;
  var stage = slots.parentElement;
  var frame = shelf.querySelector('.pj-merc-frame');

  var bySlug = {}, byShelf = {}, ready = null;
  var layer = null, bar = null, card = null, legendBtn = null;
  var audio = new Audio(); audio.preload = 'none';
  var current = null, lingerTimer = 0;

  function load() {
    if (!ready) ready = fetch(MANIFEST, { cache: 'no-cache' }).then(function (r) { return r.ok ? r.json() : { items: [] }; })
      .then(function (m) {
        (m.items || []).forEach(function (it) {
          if (it.shelf) byShelf[it.shelf] = it;
          (it.slugs || []).forEach(function (s) { bySlug[s] = it; });
        });
      }).catch(function () {});
    return ready;
  }

  function el(tag, cls, html) { var e = document.createElement(tag); if (cls) e.className = cls; if (html) e.innerHTML = html; return e; }

  /* ---------- playback ---------- */
  function stop(hideCard) {
    audio.pause();
    if (current) current.buttons.forEach(function (b) { b.classList.remove('is-playing'); b.setAttribute('aria-pressed', 'false'); });
    current = null;
    clearTimeout(lingerTimer);
    if (hideCard && card) card.hidden = true;
  }
  function play(item, buttons) {
    if (current && current.item === item) { stop(true); return; }
    stop(false);
    current = { item: item, buttons: buttons };
    buttons.forEach(function (b) { b.classList.add('is-playing'); b.setAttribute('aria-pressed', 'true'); });
    showCard(item);
    audio.src = item.src;
    var p = audio.play(); if (p && p.catch) p.catch(function () { stop(true); });
  }
  audio.addEventListener('timeupdate', function () {
    if (!card || !audio.duration) return;
    card.querySelector('.pj-sa-progress i').style.width = (100 * audio.currentTime / audio.duration).toFixed(1) + '%';
  });
  audio.addEventListener('ended', function () {
    var done = current; if (!done) return;
    done.buttons.forEach(function (b) { b.classList.remove('is-playing'); b.setAttribute('aria-pressed', 'false'); });
    current = null;
    lingerTimer = setTimeout(function () { if (!current && card) card.hidden = true; }, LINGER_MS);
  });

  function showCard(item) {
    if (!card) return;
    card.querySelector('h3 span').textContent = item.title;
    card.querySelector('p').textContent = item.caption;
    card.querySelector('.pj-sa-progress i').style.width = '0';
    card.hidden = false;
  }

  /* ---------- drawing ---------- */
  function bottleButtons() { return Array.prototype.slice.call(slots.querySelectorAll('.pj-merc-bottle[data-pj-merc-slug]')); }

  // Base of the bottle picture, measured from layout (not from the hover lift), in % of the stage.
  function basePoint(b) {
    var img = b.querySelector('img'); if (!img) return null;
    var w = stage.offsetWidth || 1, h = stage.offsetHeight || 1;
    var x = slots.offsetLeft + b.offsetLeft + img.offsetLeft + img.offsetWidth / 2;
    var y = slots.offsetTop + b.offsetTop + img.offsetTop + img.offsetHeight;
    return { x: 100 * x / w, y: 100 * y / h, row: b.offsetTop };
  }

  function makeBtn(item) {
    var b = el('button', 'pj-sa-btn', ICON);
    b.type = 'button';
    b.setAttribute('aria-label', 'Listen to ' + item.title);
    b.setAttribute('aria-pressed', 'false');
    b.title = 'Listen: ' + item.title;
    b.addEventListener('click', function (e) { e.stopPropagation(); play(item, [b]); });
    return b;
  }

  function place() {
    if (!layer) return;
    layer.querySelectorAll('.pj-sa-btn').forEach(function (btn) {
      var pts = btn._pjBottles.map(basePoint).filter(Boolean);
      if (!pts.length) return;
      // Groups: use the row holding most of the group, centered under that run of bottles.
      var rows = {}; pts.forEach(function (p) { (rows[p.row] = rows[p.row] || []).push(p); });
      var best = Object.keys(rows).map(function (k) { return rows[k]; }).sort(function (a, b) { return b.length - a.length; })[0];
      var xs = best.map(function (p) { return p.x; });
      btn.style.left = ((Math.min.apply(null, xs) + Math.max.apply(null, xs)) / 2) + '%';
      btn.style.top = Math.max.apply(null, best.map(function (p) { return p.y; })) + '%';
    });
  }

  function render() {
    stop(true);
    if (layer) layer.remove(); if (bar) bar.remove(); if (card) card.remove();
    layer = bar = card = legendBtn = null;
    var title = ((document.getElementById('pj-merc-title') || {}).textContent || '').trim();
    var buttons = bottleButtons();
    if (!buttons.length) return;

    // Gramophones on the shelf lip.
    layer = el('div', 'pj-sa-layer');
    var seen = [];
    buttons.forEach(function (b) {
      var item = bySlug[b.dataset.pjMercSlug];
      if (!item || seen.indexOf(item) > -1) return;
      seen.push(item);
      var g = makeBtn(item);
      g._pjBottles = buttons.filter(function (x) { return bySlug[x.dataset.pjMercSlug] === item; });
      layer.append(g);
    });
    var shelfItem = byShelf[title];
    if (!seen.length && !shelfItem) { layer = null; return; }
    stage.append(layer);
    place();

    // Listen legend under the shelf; caption card floats at the bottom of the screen while a line plays.
    bar = el('div', 'pj-sa-bar');
    card = el('div', 'pj-sa-card', '<h3>' + ICON + '<span></span></h3><p></p><div class="pj-sa-progress"><i></i></div>');
    card.hidden = true;
    card.setAttribute('aria-live', 'polite');
    var close = el('button', 'pj-sa-close', '&times;'); close.type = 'button'; close.setAttribute('aria-label', 'Close');
    close.addEventListener('click', function () { stop(true); });
    card.append(close);

    var hint = seen.length ? 'Tap the gramophone under a bottle to hear the Head Pepper describe it.' : '';
    var legend;
    if (shelfItem) {
      legend = legendBtn = el('button', 'pj-sa-legend', ICON + '<div><b>Listen</b><span></span></div>');
      legend.type = 'button';
      legend.setAttribute('aria-pressed', 'false');
      legend.setAttribute('aria-label', 'Listen: the Head Pepper on ' + shelfItem.title);
      legend.querySelector('span').textContent = 'Hear the Head Pepper on ' + shelfItem.title + (seen.length ? ', or tap the gramophone under a bottle.' : '.');
      legend.addEventListener('click', function () { play(shelfItem, [legend]); });
    } else {
      legend = el('div', 'pj-sa-legend', ICON + '<div><b>Listen</b><span></span></div>');
      legend.querySelector('span').textContent = hint;
    }
    bar.append(legend);
    (frame || stage.parentElement).append(bar);
    shelf.append(card);
  }

  /* ---------- wiring ---------- */
  new MutationObserver(function () { load().then(function () { requestAnimationFrame(render); }); })
    .observe(slots, { childList: true });
  if ('ResizeObserver' in window) new ResizeObserver(function () { place(); }).observe(stage);
  var stopWhenHidden = new MutationObserver(function () {
    if (!shelf.classList.contains('is-visible') || (detail && detail.classList.contains('is-visible'))) stop(true);
  });
  stopWhenHidden.observe(shelf, { attributes: true, attributeFilter: ['class'] });
  if (detail) stopWhenHidden.observe(detail, { attributes: true, attributeFilter: ['class'] });
  load();
})();
