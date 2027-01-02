/* Pepper Junction Wing Line — owner-only prototype.
   The page holds no stops, grades or notes of its own: everything comes from
   pj-wing-tour after the server confirms the owner. Grades are set by the server. */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var client = window.PJAuth && window.PJAuth.client;
  var stops = [], visits = {}, form = null, map = null, trackLayer = null, pinLayer = null, open = null, opener = null;

  function el(tag, attrs, kids) {
    var n = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) {
      if (k === 'text') n.textContent = attrs[k];
      else if (k === 'on') Object.keys(attrs.on).forEach(function (e) { n.addEventListener(e, attrs.on[e]); });
      else if (attrs[k] === true) n.setAttribute(k, '');
      else if (attrs[k] !== false && attrs[k] != null) n.setAttribute(k, attrs[k]);
    });
    (kids || []).forEach(function (c) { if (c) n.appendChild(c); });
    return n;
  }
  async function call(body) {
    var s = await client.auth.getSession(), t = s.data && s.data.session && s.data.session.access_token;
    if (!t) throw { code: 'SIGN_IN_REQUIRED' };
    var r = await client.functions.invoke('pj-wing-tour', { body: body, headers: { Authorization: 'Bearer ' + t } });
    if (r.error) {
      var detail = null;
      try { detail = await r.error.context.json(); } catch (e) { /* no reply body */ }
      throw Object.assign({ code: (detail && detail.error) || 'NO_CONNECTION' }, detail || {});
    }
    return r.data;
  }
  function gate(text, signIn) {
    $('gate').hidden = false; $('gate-text').textContent = text; $('gate-link').hidden = !signIn;
    $('count').textContent = 'Private line';
  }

  /* ── Track: connect every stop to its closest neighbors with one continuous
     railroad (shortest total track). Each stop lights halfway to each neighbor. ── */
  function buildLinks(list) {
    var placed = list.slice(0, 1), rest = list.slice(1), links = [];
    var dist = function (a, b) { var x = (a.lng - b.lng) * Math.cos(a.lat * Math.PI / 180), y = a.lat - b.lat; return x * x + y * y; };
    while (rest.length) {
      var best = null;
      placed.forEach(function (a) { rest.forEach(function (b) { var d = dist(a, b); if (!best || d < best.d) best = { a: a, b: b, d: d }; }); });
      links.push([best.a, best.b]); placed.push(best.b); rest.splice(rest.indexOf(best.b), 1);
    }
    return links;
  }
  function rail(from, to, lit) {
    var color = lit ? '#8a1f26' : '#6f6a5c', o = lit ? 1 : .38, pts = [from, to];
    L.polyline(pts, { color: color, opacity: o, weight: lit ? 4 : 2.5, interactive: false, lineCap: 'butt' }).addTo(trackLayer);
    L.polyline(pts, { color: color, opacity: o, weight: lit ? 13 : 10, dashArray: '2.5 8', lineCap: 'butt', interactive: false }).addTo(trackLayer);
  }
  function pinText(v) { return v && v.grade ? v.grade : v ? '✓' : '🍗'; }
  function stateText(v) {
    if (!v) return 'Not yet';
    if (v.card && v.card.bone === 'Boneless') return 'Boneless – Not Graded';
    return v.grade ? 'Checked-In · ' + v.grade : 'Checked-In';
  }
  function draw() {
    var done = Object.keys(visits).length;
    $('count').textContent = done + ' of ' + stops.length + ' stops checked in';
    trackLayer.clearLayers(); pinLayer.clearLayers();
    var fixed = stops.filter(function (s) { return !s.roaming; });
    var halves = [];
    buildLinks(fixed).forEach(function (p) {
      var mid = [(p[0].lat + p[1].lat) / 2, (p[0].lng + p[1].lng) / 2];
      halves.push([p[0], mid], [p[1], mid]);
    });
    // Lit track is drawn last so it always sits on top.
    [false, true].forEach(function (lit) { halves.forEach(function (h) { if (!!visits[h[0].slug] === lit) rail([h[0].lat, h[0].lng], h[1], lit); }); });
    fixed.forEach(function (s) {
      var v = visits[s.slug];
      L.marker([s.lat, s.lng], { title: s.name, alt: s.name + ', ' + stateText(v), keyboard: true, riseOnHover: true, zIndexOffset: v ? 1000 : 0,
        icon: L.divIcon({ className: '', iconSize: [34, 34], html: '<div class="pin' + (v ? ' done' : '') + (v && v.grade ? ' graded' : '') + '">' + pinText(v) + '</div>' })
      }).on('click', function () { show(s); }).addTo(pinLayer);
    });
    drawList();
  }
  function drawList() {
    var box = $('list'), towns = {}; box.replaceChildren();
    stops.forEach(function (s) { var t = s.roaming ? 'On the move' : s.town + (s.state === 'MA' ? ', MA' : ''); (towns[t] = towns[t] || []).push(s); });
    Object.keys(towns).sort().forEach(function (t) {
      box.appendChild(el('h2', { text: t }));
      towns[t].forEach(function (s) {
        var v = visits[s.slug];
        box.appendChild(el('button', { type: 'button', 'class': v ? 'done' : '', on: { click: function (e) { opener = e.currentTarget; show(s); } } },
          [el('span', { text: s.name }), el('span', { 'class': 'state', text: stateText(v) })]));
      });
    });
  }

  /* ── Stop box ── */
  function choice(name, label, options, value, hint, multi) {
    var f = el('fieldset', { 'data-q': name }, [el('legend', { text: label }), hint && el('p', { 'class': 'hint', text: hint })]);
    f.appendChild(el('div', { 'class': 'opts' + (options.length === 4 ? ' four' : '') }, options.map(function (o) {
      var on = multi ? (value || []).indexOf(o) > -1 : value === o;
      var input = el('input', { type: multi ? 'checkbox' : 'radio', name: name, value: o });
      input.checked = on;
      return el('label', {}, [input, el('span', { text: o })]);
    })));
    return f;
  }
  function read(box) {
    var card = {};
    box.querySelectorAll('fieldset[data-q]').forEach(function (f) {
      if (f.closest('[hidden]')) return;
      var name = f.getAttribute('data-q'), on = Array.prototype.slice.call(f.querySelectorAll('input:checked'));
      if (name === 'offers') card.offers = on.map(function (i) { return i.value; });
      else if (on[0]) card[name] = on[0].value;
    });
    if (card.wingNight === 'Yes') { card.wingNightDay = $('wn-day').value; card.wingNightPrice = $('wn-price').value; }
    return card;
  }
  function gradeBox(v) {
    if (v.card && v.card.bone === 'Boneless') return el('div', { 'class': 'gradebox plain' }, [el('strong', { text: 'Boneless – Not Graded' })]);
    if (!v.grade) return null;
    return el('div', { 'class': 'gradebox' }, [el('strong', { text: v.grade }), el('p', { text: v.score + ' out of 100' })]);
  }
  function close() { open = null; $('sheet').hidden = true; if (opener && opener.isConnected) opener.focus(); opener = null; }
  function show(s, note) {
    open = s;
    var v = visits[s.slug], box = $('sheet'), c = (v && v.card) || {};
    var msg = el('p', { 'class': 'msg', role: 'status', 'aria-live': 'polite', text: note || '' });
    var addr = s.address + ', ' + s.town + ', ' + s.state, q = encodeURIComponent(s.name.split(' @ ')[0] + ', ' + addr);
    box.replaceChildren(
      el('div', { 'class': 'head' }, [el('h2', { id: 'stop-name', text: s.name }), el('button', { type: 'button', 'class': 'close', 'aria-label': 'Close', text: '×', on: { click: close } })]),
      el('p', { 'class': 'where', text: s.roaming ? 'Food truck' : addr }),
      el('p', { 'class': 'rule', text: (s.coupon_rule ? 'Coupon: ' + s.coupon_rule + '.' : 'Coupon: any day in January.') + (s.roaming ? '' : ' Dine-in only.') }),
      el('div', { 'class': 'links' }, [
        !s.roaming && el('a', { 'class': 'btn', target: '_blank', rel: 'noopener', href: 'https://www.google.com/maps/dir/?api=1&destination=' + q, text: 'Google Maps' }),
        !s.roaming && el('a', { 'class': 'btn', target: '_blank', rel: 'noopener', href: 'https://waze.com/ul?navigate=yes&ll=' + s.lat + ',' + s.lng, text: 'Waze' }),
        s.phone && el('a', { 'class': 'btn', href: 'tel:+1' + s.phone.replace(/\D/g, ''), text: 'Call' }),
        s.instagram && el('a', { 'class': 'btn', target: '_blank', rel: 'noopener', href: 'https://www.instagram.com/' + encodeURIComponent(s.instagram) + '/', text: 'Instagram' })
      ].filter(Boolean)));
    if (!v) {
      var b = el('button', { type: 'button', 'class': 'btn gold wide', text: 'Check In' });
      b.addEventListener('click', function () { checkIn(s, b, msg); });
      box.append(b, msg);
    } else {
      box.append(el('p', { 'class': 'where', text: 'Checked in ' + new Date(v.checked_in_at).toLocaleString([], { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) + (v.location_verified ? ' · ' + v.distance_ft + ' feet away' : '') }));
      var g = gradeBox(v); if (g) box.append(g);
      box.append(cardForm(s, v, c, msg));
    }
    box.hidden = false; box.scrollTop = 0; box.focus({ preventScroll: true });
  }
  function cardForm(s, v, c, msg) {
    var rest = el('div', {}), graded = el('div', {});
    form.graded.forEach(function (q) { var f = choice(q.id, q.label, q.options, c[q.id], q.hint); f.dataset.only = (q.only || []).join('|'); graded.appendChild(f); });
    var night = el('div', { 'class': 'pair' }, [
      el('label', {}, [el('span', { 'class': 'lab', text: 'Which day' }), el('select', { id: 'wn-day' }, [''].concat(form.days).map(function (d) { var o = el('option', { value: d, text: d || 'Pick a day' }); o.selected = c.wingNightDay === d; return o; }))]),
      el('label', {}, [el('span', { 'class': 'lab', text: 'What price' }), el('input', { id: 'wn-price', type: 'text', maxlength: 60, placeholder: '50¢ a wing', value: c.wingNightPrice || '' })])]);
    rest.append(choice('cook', 'How was it cooked?', form.cook, c.cook), el('h3', { 'class': 'part', text: 'The grade' }), graded,
      el('h3', { 'class': 'part', text: 'Not graded' }), choice('offers', 'What do they offer?', form.offers, c.offers, 'Tap one or both.', true),
      choice('count', 'How many selections?', form.count, c.count), choice('wingNight', 'Wing night?', form.wingNight, c.wingNight), night);
    var notes = el('textarea', { id: 'notes', maxlength: 2000 }); notes.value = v.notes || '';
    var save = el('button', { type: 'submit', 'class': 'btn gold wide', text: 'Save' });
    var f = el('form', {}, [choice('bone', 'Bone in or boneless?', form.bone, c.bone), rest,
      el('label', { 'for': 'notes', 'class': 'part', text: 'Your notes' }), el('p', { 'class': 'hint', text: 'Only you can see these.', style: 'margin-top:4px' }), notes,
      el('div', { 'class': 'save' }, [msg, save]),
      el('button', { type: 'button', 'class': 'quiet', text: 'Remove this check-in', on: { click: function (e) { remove(s, e.currentTarget, msg); } } })]);
    function sync() {
      var now = {}; ['bone', 'cook', 'wingNight'].forEach(function (k) { var i = f.querySelector('input[name=' + k + ']:checked'); now[k] = i && i.value; });
      rest.hidden = now.bone !== 'Bone in'; night.hidden = now.wingNight !== 'Yes';
      graded.hidden = !now.cook;
      graded.querySelectorAll('fieldset').forEach(function (x) { x.hidden = !!x.dataset.only && x.dataset.only.split('|').indexOf(now.cook) < 0; });
    }
    f.addEventListener('change', sync); sync();
    f.addEventListener('submit', async function (e) {
      e.preventDefault(); save.disabled = true; msg.textContent = 'Saving…';
      try {
        var r = await call({ action: 'save', slug: s.slug, card: read(f), notes: notes.value });
        visits[s.slug] = r.visit; draw();
        var cd = r.visit.card, text = r.visit.grade ? 'Saved. ' + s.name + ' gets ' + (/^A/.test(r.visit.grade) ? 'an ' : 'a ') + r.visit.grade + '.'
          : cd.bone === 'Boneless' ? 'Saved. Boneless doesn’t get a grade.' : 'Saved. The grade appears once every graded question is answered.';
        if (open === s) show(s, text);
      } catch (x) { msg.textContent = explain(x); save.disabled = false; }
    });
    return f;
  }
  // Two taps, no pop-up: the first one asks.
  async function remove(s, b, msg) {
    if (!b.dataset.sure) { b.dataset.sure = '1'; b.textContent = 'Tap again to remove the check-in, grade and notes'; return; }
    b.disabled = true;
    try { await call({ action: 'remove', slug: s.slug }); delete visits[s.slug]; draw(); if (open === s) show(s, 'Check-in removed.'); }
    catch (x) { msg.textContent = explain(x); b.disabled = false; }
  }
  function explain(x) {
    var far = x.distanceFt > 5280 ? (x.distanceFt / 5280).toFixed(1) + ' miles' : (x.distanceFt || 0).toLocaleString() + ' feet';
    return ({
      TOO_FAR: 'Your phone says you’re ' + far + ' away. You need to be within ' + x.checkInFeet + ' feet to check in.',
      LOCATION_TOO_VAGUE: 'Your phone isn’t sure where you are. Turn on Precise Location or step near a window, then try again.',
      LOCATION_REQUIRED: 'Your phone didn’t send a location. Try again.',
      DENIED: 'Location is turned off for this site. Allow it in your phone’s settings, then try again.',
      NO_FIX: 'Your phone couldn’t find your location. Try again near a window.',
      SIGN_IN_REQUIRED: 'You’ve been signed out. Sign in again, then come back to this stop.',
      CHECK_IN_FIRST: 'Check in first, then fill out the card.'
    })[x.code] || 'That didn’t go through. Check your connection and try again.';
  }
  function locate() {
    return new Promise(function (ok, no) {
      if (!navigator.geolocation) return no({ code: 'NO_FIX' });
      navigator.geolocation.getCurrentPosition(function (p) { ok({ lat: p.coords.latitude, lng: p.coords.longitude, accuracy: p.coords.accuracy }); },
        function (e) { no({ code: e.code === 1 ? 'DENIED' : 'NO_FIX' }); }, { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 });
    });
  }
  async function checkIn(s, b, msg) {
    b.disabled = true; msg.textContent = s.roaming ? 'Checking in…' : 'Finding your location…';
    try {
      var at = s.roaming ? {} : await locate();
      var r = await call(Object.assign({ action: 'checkin', slug: s.slug }, at));
      visits[s.slug] = r.visit; draw(); if (open === s) show(s, 'You’re checked in.');
    } catch (x) { msg.textContent = explain(x); b.disabled = false; }
  }

  $('toggle').addEventListener('click', function () {
    var list = $('list').hidden; $('list').hidden = !list; $('map').hidden = list;
    this.textContent = list ? 'Map' : 'List'; this.setAttribute('aria-pressed', String(list));
    if (!list) map.invalidateSize();
  });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && open) close(); });

  (async function start() {
    if (!client) return gate('This page only works on pepperjunction401.com.');
    try {
      var d = await call({ action: 'load' });
      stops = d.stops; form = d.form; d.visits.forEach(function (v) { visits[v.stop_slug] = v; });
    } catch (x) {
      if (x.code === 'SIGN_IN_REQUIRED') return gate('This line is private. Sign in with your Pepper Junction account, then come back.', true);
      return gate(x.code === 'FORBIDDEN' ? 'This line is private.' : 'The Wing Line isn’t answering. Refresh to try again.');
    }
    $('gate').hidden = true; $('map').hidden = false; $('toggle').hidden = false;
    map = L.map('map', { zoomControl: false }); L.control.zoom({ position: 'topright' }).addTo(map);
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>' }).addTo(map);
    trackLayer = L.layerGroup().addTo(map); pinLayer = L.layerGroup().addTo(map);
    map.fitBounds(stops.filter(function (s) { return !s.roaming; }).map(function (s) { return [s.lat, s.lng]; }), { padding: [24, 24] });
    map.attributionControl.setPrefix('Leaflet');
    // Pins shrink when zoomed out so neighbors and the track stay visible.
    var size = function () { $('map').classList.toggle('far', map.getZoom() < 11); };
    map.on('zoomend', size); size();
    draw();
  })();
})();
