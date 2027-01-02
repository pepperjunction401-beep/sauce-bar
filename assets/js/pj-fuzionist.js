/* PEPPER JUNCTION — THE FUZIONIST AT THE MERCANTILE (added 2026-12-31)
   He stands beside the open Mercantile. A visitor shops alone (BROWSE) or asks him (CONSULT).
   TEST ONLY for now: he appears when the page is opened with ?fuzionist=1 and stays for that tab.
   ?fuzionist=0 sends him home. Without the link this file does nothing at all.
   Add-on only: it uses the Mercantile's own shelves, bottles, price and cart through window.PJMerc. */
(function () {
  'use strict';
  var KEY = 'pj_fuzionist', TALK = 'pj_fuzionist_talk';
  /* His connection. Testing only until Pepper says he goes live. */
  var ENDPOINT = 'https://slubpfmpjgoupujptayy.supabase.co/functions/v1/pj-fuzionist';

  var store = { get: function (k) { try { return sessionStorage.getItem(k); } catch (e) { return null; } }, set: function (k, v) { try { v === null ? sessionStorage.removeItem(k) : sessionStorage.setItem(k, v); } catch (e) { /* private window */ } } };
  var flag = new URLSearchParams(location.search).get('fuzionist');
  if (flag === '0') { store.set(KEY, null); store.set(TALK, null); return; }
  if (flag !== '1' && store.get(KEY) !== '1') return;
  store.set(KEY, '1');
  var M = window.PJMerc;
  if (!M) { console.warn('Fuzionist: the Mercantile is not ready'); return; }

  /* ---- his set lines, from Pepper's approved script ---- */
  var HELLO = 'Would you like to shop on your own, or would you like the Fuzionist, that\u2019s me, to assist you?';
  var WELCOME = 'Welcome to the Fuzion Bar.';
  var ASK = 'Are you here for a hot sauce or a dry rub or something else? Tap the category to begin.';
  var OFFER = 'Tap the gramophone under the sauce for a description, or you can tell me which type of food you like to add your sauce on, and I can narrow the selection.';
  var OTHER = 'Tap the gramophone, and I\u2019ll tell you about it.';
  var BUSY = 'Give me a minute, I\u2019ve got a full bar tonight. Try me again shortly.';
  var LOST = 'I lost my train of thought there. Say that one more time?';
  var SHELF = {
    'MILD & MEDIUM': 'So you\u2019re thinking about sauces with jalape\u00f1os, cayenne, lemon drop, and mild habaneros. Generally speaking, these sauces hit with a gradual, comfortable warmth that builds without an aggressive burn. We call that Jacuzzi Heat. And the heat and flavor finish together, nice and simple. That\u2019s a Mutual Split.',
    'HOT & VERY HOT': 'So you\u2019re thinking about sauces with habaneros, scotch bonnets, and chipotle. Generally speaking, these sauces go one of two ways. Some build with a gradual, comfortable warmth. That\u2019s Jacuzzi Heat. With others, the flavor arrives first, then the heat rips your legs right out from under you. That\u2019s a Rip Current. Most of them finish easy: either the heat and flavor leave together, a Mutual Split, or the heat winds down gently, like an old friend leaving. We call that Thanks for Stopping By.',
    'SUPER HOT SAUCES': 'Right on, we\u2019ll start with the ghost and scorpion pepper sauces. Their heat won\u2019t let ya down. Innocent flavor first, then the heat drags you under like a rip current.',
    'BUFFALO & WING': 'You can\u2019t beat this nationally award-winning Buffalo sauce line. Tap the gramophone, and I\u2019ll walk you through all four, from a true mild to melt-your-face-off.'
  };
  var HOT = { 'MILD & MEDIUM': [1, 4], 'HOT & VERY HOT': [5, 7], 'SUPER HOT SAUCES': [8, 8] };
  var KINDS = { 'WING SAUCE': 'BUFFALO', 'HOT SAUCE': 'HOT SAUCE', 'SEASONINGS/DRY RUBS': 'SEASONINGS', 'BBQ SAUCE': 'BBQ SAUCE', 'CONDIMENTS': 'CONDIMENTS', 'SNACKS': 'SNACKS', 'Olive Oil/Vinegar': 'OILS & VINEGARS' };

  var $ = function (id) { return document.getElementById(id); };
  var cabinet = $('pj-merc-cabinet'), shelf = $('pj-merc-shelf'), detail = $('pj-merc-detail'), slots = $('pj-merc-products'), spots = $('pj-merc-spots'), caseSpots = $('pj-merc-cabinet-hotspots');
  if (!cabinet || !shelf || !detail || !slots || !spots || !caseSpots) return;
  var fresh = function () { return { mode: 'hello', title: '', out: [], heat: null, talk: [], line: '', links: [], fresh: 0, given: [], pass: null }; };
  var S = fresh(), busy = null, where = '', restoring = false;
  var step = function (p) { return Number(p['Heat Level']) || 0; };
  var bySlug = function (s) { return M.data().find(function (p) { return p.slug === s && M.art[p.slug]; }); };
  var sorted = function (l) { return l.slice().sort(function (a, b) { return step(a) - step(b) || a['Product Name'].localeCompare(b['Product Name']); }); };
  var save = function () { store.set(TALK, where ? JSON.stringify(Object.assign({ where: where }, S)) : null); };

  /* ---- his panel ---- */
  var panel = document.createElement('section');
  panel.id = 'pj-fuz'; panel.hidden = true; panel.setAttribute('aria-label', 'The Fuzionist');
  panel.innerHTML = '<div class="pj-fuz-say" aria-live="polite"><b>The Fuzionist</b><small>Your AI Fuzionist</small><p></p></div><div class="pj-fuz-recipes"></div><div class="pj-fuz-acts"></div>' +
    '<form class="pj-fuz-ask" hidden><input autocomplete="off" enterkeyhint="go" maxlength="300" aria-label="Talk to the Fuzionist" placeholder="Tell me what you\u2019re after"><button type="submit" class="pj-fuz-gold">TELL HIM</button></form><div class="pj-fuz-recipes pj-fuz-older"></div>';
  var call = document.createElement('button');
  call.id = 'pj-fuz-call'; call.type = 'button'; call.className = 'pj-fuz-gold pj-fuz-wine'; call.hidden = true; call.textContent = 'CONSULT';
  document.body.append(panel, call);
  var bubble = panel.querySelector('.pj-fuz-say'), line = bubble.querySelector('p'), notes = panel.querySelector('.pj-fuz-recipes'), older = panel.querySelector('.pj-fuz-older'), acts = panel.querySelector('.pj-fuz-acts'), form = panel.querySelector('form'), input = form.querySelector('input');

  function say() {
    S.line = Array.prototype.filter.call(arguments, Boolean).join(' ');
    line.textContent = S.line; panel.scrollTop = 0; save();
  }
  /* Every link he hands over stays until the visit ends: the newest above the text box, earlier ones below it. */
  function hand(list) {
    list = list.filter(function (r) { return r.store ? /^https?:\/\//.test(r.url) : /^https:\/\/recipekeeperonline\.com\//.test(r.url); });
    if (!list.length) return;
    S.links = list.concat(S.links.filter(function (o) { return !list.some(function (n) { return n.url === o.url; }); }));
    S.fresh = list.length; links(); save();
  }
  function links() {
    var all = S.links.map(function (r) {
      var a = document.createElement('a'), s = document.createElement('small');
      a.href = r.url; a.target = '_blank'; a.rel = 'noopener nofollow'; a.className = 'pj-fuz-recipe'; s.textContent = r.store ? (/^https:\/\/www\.google\.com\/maps\//.test(r.url) ? 'Nearby stores on Google' : 'Nearby store. Search the site for availability.') : 'From Pepper\u2019s recipes'; a.append(s, r.title); return a;
    });
    notes.replaceChildren.apply(notes, all.slice(0, S.fresh)); older.replaceChildren.apply(older, all.slice(S.fresh));
  }
  function buttons(list) {
    acts.replaceChildren.apply(acts, list.map(function (x) { var b = document.createElement('button'); b.type = 'button'; b.className = 'pj-fuz-gold' + (x[2] ? ' pj-fuz-wine' : ''); b.textContent = x[0]; b.addEventListener('click', x[1]); return b; }));
  }
  function open(l) { return l.classList.contains('is-visible'); }
  function hush() { if (busy) { busy.abort(); busy = null; } bubble.classList.remove('is-thinking'); }

  /* What is showing now: the case, a shelf, one bottle or nothing. */
  function look() {
    var now = open(detail) ? 'bottle' : open(shelf) ? 'shelf' : open(cabinet) ? 'case' : '';
    var beside = now === 'case' || now === 'shelf', talks = S.mode !== 'browse';
    panel.hidden = !(beside && talks); call.hidden = !(beside && !talks);
    form.hidden = S.mode !== 'consult';
    document.body.classList.toggle('pj-fuz-on', beside && talks);
    caseSpots.classList.toggle('pj-fuz-pick', now === 'case' && S.mode === 'consult');
    if (now === where) return;
    var was = where; where = now;
    if (!now) { hush(); S = fresh(); line.textContent = ''; links(); buttons([]); save(); return; }  // he left the Mercantile: next visit starts clean
    if (now === 'case' && !restoring) {
      if (!was && S.mode === 'hello') hello();
      else if (was === 'shelf' && S.mode === 'consult') { hush(); S.out = []; S.title = ''; say(ASK); }
    }
    save();
  }
  function hello() { say(HELLO); buttons([['BROWSE', browse], ['CONSULT', consult, true]]); }
  function browse() { hush(); S.mode = 'browse'; buttons([]); look(); save(); }
  function consult() {
    var at = open(shelf) ? Number(slots.dataset.dept) : -1;
    S.mode = 'consult'; buttons([]); look();
    if (at >= 0 && M.groups[at]) stand(at, WELCOME); else say(WELCOME, ASK);
  }

  /* ---- a shelf, drawn the way the Mercantile draws its own ---- */
  function draw(title, items, near) {
    var two = items.length > 6, half = Math.ceil(items.length / 2);
    S.title = title; S.out = items.map(function (p) { return p.slug; });
    $('pj-merc-title').textContent = title;
    $('pj-merc-shelf-art').src = 'assets/mercantile/' + (two ? 'Pullman_Expanded_2_Shelves.jpg' : 'Pullman_Expanded_1_Shelves.jpg');
    slots.className = 'pj-merc-bottles ' + (two ? 'two' : 'one');
    slots.style.setProperty('--pj-merc-columns', two ? half : Math.max(items.length, 3));
    slots.replaceChildren.apply(slots, items.map(function (p, i) {
      var b = document.createElement('button'), im = document.createElement('img');
      b.type = 'button'; b.className = 'pj-merc-bottle' + (two && i < half ? ' pj-merc-upper' : '') + (near && near.indexOf(p) > -1 ? ' pj-fuz-near' : '');
      b.dataset.pjMercSlug = p.slug; b.title = p['Product Name']; b.setAttribute('aria-label', 'Inspect ' + p['Product Name']);
      if (items.length === 1) b.style.gridColumn = '2';
      im.src = M.art[p.slug]; im.alt = ''; b.append(im);
      b.addEventListener('click', function () { slots.dataset.dept = String(M.groups.findIndex(function (g) { return g[1](p); })); M.openBottle(p, b); });
      return b;
    }));
    if (!open(detail)) { M.show(cabinet, false); M.show(shelf, true); }
    save();
  }
  function stand(i, lead) {
    hush();
    var title = M.groups[i][0], range = HOT[title], kept = '', near = null;
    var items = sorted(M.data().filter(M.groups[i][1]).filter(function (p) { return M.art[p.slug]; }));
    if (range) { items = items.filter(function (p) { return step(p) >= range[0] && step(p) <= range[1]; }); S.heat = range; }
    else if (title === 'BUFFALO & WING' && S.heat) {
      var off = function (p) { return Math.max(0, S.heat[0] - step(p), step(p) - S.heat[1]); }, best = Math.min.apply(null, items.map(off));
      near = items.filter(function (p) { return off(p) === best; });
      if (best > 2 || near.length === items.length) near = null;
      else kept = 'You hopped on board with ' + ({ 4: 'Medium', 7: 'Very Hot', 8: 'Super Hot' })[S.heat[1]] + 's, so let\u2019s peek at these first.';
    }
    slots.dataset.dept = String(i);
    draw(title, items, near); say(lead, kept, SHELF[title] || OTHER, range && OFFER);
  }

  /* ---- talking to him ---- */
  function tell(text) {
    hush();
    var me = busy = new AbortController(), late = setTimeout(function () { me.abort('late'); }, 50000);
    var send = { text: text, talk: S.talk.slice(-40), given: S.given, out: S.out, heat: S.heat, pass: S.pass };
    say('Hmm\u2026'); bubble.classList.add('is-thinking');
    fetch(ENDPOINT, { method: 'POST', headers: { 'Content-Type': 'application/json' }, cache: 'no-store', credentials: 'omit', signal: me.signal, body: JSON.stringify(send) })
      .then(function (r) { return r.json(); })
      .then(function (r) {
        if (busy !== me) return;
        if (!r || !r.say) throw new Error(r && r.error || 'empty');
        if ('pass' in r) S.pass = r.pass;
        var set = 'shelf' in r;                                   // a real answer, not a set line
        if (set && r.shelf) { var items = r.shelf.map(bySlug).filter(Boolean); if (items.length) { var k = Array.from(new Set(items.map(function (p) { return p.Category; }))); draw(k.length === 1 ? KINDS[k[0]] : 'THE FUZIONIST\u2019S PICKS', items); } }
        if (set && !r.forget) S.talk = S.talk.concat({ me: false, text: text }, { me: true, text: r.say }).slice(-40);   // the last 20 back-and-forths
        say(r.say);
        (r.recipes || []).forEach(function (x) { if (S.given.indexOf(x.title) < 0) S.given.push(x.title); });
        hand((r.recipes || []).map(function (x) { return { title: x.title, url: x.url }; }).concat((r.stores || []).map(function (x) { return { title: x.title, url: x.url, store: true }; })));
      })
      .catch(function (e) { if (busy !== me) return; console.warn('Fuzionist', e); say(LOST); })
      .finally(function () { clearTimeout(late); if (busy === me) { busy = null; bubble.classList.remove('is-thinking'); } });
  }

  /* ---- wiring ---- */
  /* Any tap on the Mercantile brings the whole case forward, on a computer too. */
  spots.addEventListener('click', function (e) { var b = e.target.closest('[data-pj-dept]'); if (!b) return; e.stopPropagation(); M.openCabinet(b); }, true);
  /* A shelf picked in the case: with him it gets his words; alone it opens as it always has. */
  caseSpots.addEventListener('click', function (e) {
    var b = e.target.closest('[data-pj-cabinet-dept]'); if (!b) return;
    if (S.mode === 'hello') { S.mode = 'browse'; buttons([]); return; }
    if (S.mode !== 'consult') return;
    e.stopPropagation(); M.from(b); stand(Number(b.dataset.pjCabinetDept));
  }, true);
  call.addEventListener('click', consult);
  form.addEventListener('submit', function (e) { e.preventDefault(); var t = input.value.trim(); if (!t || !M.data().length) return; input.value = ''; input.blur(); tell(t); });
  /* Phones: while they type, his panel fills what the keyboard leaves and the shelf waits behind it.
     When the keyboard goes, everything is back where it was. Computers never get this. */
  var touch = window.matchMedia('(pointer: coarse)'), vv = window.visualViewport, typing = false, left = 0, was = 0;
  function fit() {
    if (!typing) return;
    panel.style.setProperty('--fuz-top', (vv ? vv.offsetTop : 0) + 'px');
    panel.style.setProperty('--fuz-high', (vv ? vv.height : window.innerHeight) + 'px');
  }
  function type(on) {
    clearTimeout(left);
    if (on === typing) return;
    typing = on; document.body.classList.toggle('pj-fuz-typing', on);
    if (on) { was = window.scrollY; fit(); panel.scrollTop = 0; } else { window.scrollTo(0, was); panel.scrollTop = 0; }
  }
  input.addEventListener('focus', function () { if (touch.matches) type(true); });
  input.addEventListener('blur', function () { clearTimeout(left); left = setTimeout(function () { type(false); }, 120); });   // a moment, so a tap on a link still lands
  form.querySelector('button').addEventListener('mousedown', function (e) { e.preventDefault(); });                        // keeps the box still while TELL HIM is tapped
  if (vv) { vv.addEventListener('resize', fit); vv.addEventListener('scroll', fit); }
  var mo = new MutationObserver(look);
  [cabinet, shelf, detail].forEach(function (l) { mo.observe(l, { attributes: true, attributeFilter: ['class'] }); });

  /* Back from a bottle's own page: the shelf he set and the conversation are still there. */
  var kept = null; try { kept = JSON.parse(store.get(TALK) || 'null'); } catch (e) { kept = null; }
  store.set(TALK, null);
  if (kept && kept.where && /[?&]pjMercBottle=/.test(location.search)) {
    restoring = true;
    var tries = 0, wait = setInterval(function () {
      if (++tries > 100) { clearInterval(wait); restoring = false; return; }
      if (!M.data().length || !open(detail)) return;
      clearInterval(wait);
      Object.keys(S).forEach(function (k) { if (k in kept) S[k] = kept[k]; });
      var l = S.line, items = S.out.map(bySlug).filter(Boolean);
      M.from(caseSpots.querySelector('[data-pj-cabinet-dept]'));
      if (S.mode === 'consult' && items.length) draw(S.title, items);
      say(l); links(); look(); save(); restoring = false;
    }, 100);
  }
  look();
})();
