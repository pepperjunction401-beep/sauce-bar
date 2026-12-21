/* PEPPER JUNCTION — LUCY'S CANDLESTICK PHONE ON THE BAR
   Phase 1 (2026-12-18): the phone sits on the bar counter.
   Phase 2 (2026-12-19): Lucy's incoming call.
     - After the bartender greeting ends (once per visit), the phone rings:
       30 s ringing, 30 s quiet, 3 rounds, then it gives up.
     - About 12 s into the first round, the bartender says his kitchen line (only if nobody has answered).
     - Tapping the ringing phone answers it: the close-up fades in, Lucy's intro plays with her words
       on the placard, and the close-up fades away the moment she finishes. Disconnect hangs up early.
   Phase 4 (2026-12-20): the Information line.
     - Tap the phone when it isn't ringing: the close-up fades in, Lucy says "Pepper Junction Operator,
       Lucy speakin'. What can I do for yas?", and the placard gets a typing line.
     - Type a question: Lucy says "Don't touch that dial…", her operator picks the recorded answer that fits,
       and it plays with her words on the placard (emails become tap-to-email links). Nothing fits ->
       her "above my pay grade" line with HeadPepper@ on the placard. Ask again, or Disconnect.
     - The operator is the pj-lucy Supabase function (now Claude Haiku). If it isn't reachable,
       the page picks the answer itself by keywords, so the line never goes dead.
   Lucy's screen (2026-12-20, Pepper's approved mockup): the phone picture on the left and a flat
     screen covering the right half (on portrait phones the screen sits under the picture).
     Top row: Hours · Location · History · About (play those clips directly). Middle: Lucy's words.
     Then the question box, and Disconnect · Contact the Head Pepper (asks before dialing).
     The operator is now Claude Haiku inside the pj-lucy function; "not my department" answers show
     the department's name and email when Lucy finishes.
   Add-on only. Test on Dev without the greeting: add ?lucyring=1 to main.html. */
(function () {
  'use strict';
  var BASE = (document.currentScript && document.currentScript.src || '').replace(/assets\/js\/pj-lucy-phone\.js.*$/, '');
  var A = BASE + 'assets/lucy/';
  var RING_ON = 30000, RING_OFF = 30000, ROUNDS = 3, KITCHEN_AT = 12000;
  var RING_WINDOWS = [[0.05, 2.45], [3.55, 6.05]];        // when the bell is sounding inside lucy-ring.mp3
  var RING_LEN = 6.48;
  var SESSION_KEY = 'pj_lucy_rang';
  var VOICE_DELAY = 500;                                  // ms between the close-up appearing and Lucy speaking
  // Testing switches (2026-12-19). The ring after the greeting stays OFF until Pepper approves it.
  //   main.html?lucytest=1  -> tap the phone anytime to answer Lucy's call (no ringing)
  //   main.html?lucyring=1  -> the phone rings right away, as it will after the greeting
  var RING_AFTER_GREETING = true;                         // LIVE 2026-12-21: rings for first-time visitors after the welcome video
  var TEST_TAP = /[?&]lucytest=1\b/.test(location.search);
  var INFO_LINE = true;                                   // LIVE 2026-12-21: anyone can tap the phone for the Information line
  var OPERATOR_URL = 'https://cdbenwthxhypuuipyjlv.supabase.co/functions/v1/pj-lucy';
  var OPERATOR_KEY = 'sb_publishable_1VOvjHvVLszMI_Rrb-tfig_Ox_EitKr';   // public (publishable) key, same as the rest of the site
  var OPERATOR_WAIT = 2500;                               // ms before the page stops waiting and matches the question itself

  // Lucy's intro, with when each line is spoken (seconds into lucy-intro-v2.mp3, Pepper's 2026-12-21 recording)
  var INTRO = [
    [0.0, 'Pepper Junction operator, Lucy speakin\u2019, what can I do for yas?'],
    [3.8, 'Oh wait, I called you. Look honey, if you got any questions, I\u2019m here for yas.'],
    [8.84, 'It\u2019s that simple. I know everything about this place.'],
    [12.06, 'So if ya need answers to general questions, I\u2019m basically the 4-1-1 around here.'],
    [16.66, 'Also, see our new phone on the bar? Tap it any time to reach me.'],
    [20.8, 'And if you see a phone icon while exploring, tap it. It means I have something to tell ya.'],
    [25.5, 'And as always, if I don\u2019t know the answer, I\u2019ll just make one up. Byyyye!']
  ];

  // The screen's top-row shortcuts: label -> Lucy's clip
  var QUICK = [['Hours', 'hours'], ['Location', 'location'], ['History', 'why-the-train'], ['About', 'about']];
  var QUICK2 = [['Sign Up', 'signup'], ['[gramophone] ?', 'gramophone'], ['Loyalty Program', 'loyalty'], ['Earn Badges', 'earn-badges']];
  var HEAD_PEPPER_TEL = ['401', '300', '1474'];           // put together only when someone asks to call
  // iPhones only let sound play right after a tap, so each call keeps one speaker and switches it on
  // (silently) the moment Ask or a button is tapped; Lucy's answer then plays through it.
  var SILENCE = 'data:audio/wav;base64,UklGRrQBAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YZABAACAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICA';

  var phone, state = 'idle', ringAudio = null, kitchenAudio = null, callAudio = null;
  var roundTimer = null, kitchenTimer = null, shakeRaf = 0, ringClock0 = 0, round = 0, soundBlocked = false;
  var call = null, catalog = null, asking = false;

  function session(k, v) {
    try { if (v === undefined) return sessionStorage.getItem(k); sessionStorage.setItem(k, v); } catch (e) { return null; }
  }

  /* ── The phone on the bar ───────────────────────────────── */
  function placePhone() {
    var wrap = document.querySelector('.bartender-panorama-wrap');
    if (!wrap || wrap.querySelector('.pj-lucy-phone')) return false;
    phone = document.createElement('button');
    phone.type = 'button';
    phone.className = 'pj-lucy-phone';
    phone.id = 'pj-lucy-phone';
    phone.setAttribute('aria-label', 'Telephone on the bar');
    phone.tabIndex = -1;
    phone.innerHTML = '<img src="' + A + 'pj-lucy-bar-phone.webp" alt="" width="251" height="320" draggable="false">';
    phone.addEventListener('click', onPhoneTap);
    wrap.appendChild(phone);
    return true;
  }

  function onPhoneTap() {
    if (state === 'ringing') answer();
    else if ((state === 'idle' || state === 'resting') && (INFO_LINE || TEST_TAP)) {
      if (state === 'resting') stopRinging();               // Lucy gave up calling; they're calling her now
      openInfoLine();
    }
  }

  /* ── Ringing ────────────────────────────────────────────── */
  function startRinging() {
    if (state !== 'idle' || !phone) return;
    session(SESSION_KEY, '1');
    round = 0;
    nextRound();
  }

  function nextRound() {
    round += 1;
    if (round > ROUNDS) { stopRinging(); return; }
    state = 'ringing';
    phone.classList.add('is-ringing');
    phone.tabIndex = 0;
    phone.setAttribute('aria-label', 'The phone on the bar is ringing. Tap to answer.');
    ringClock0 = performance.now();
    ringAudio = ringAudio || new Audio(A + 'audio/lucy-ring.mp3');
    ringAudio.loop = true;
    ringAudio.volume = 1;
    ringAudio.currentTime = 0;
    playOrWait(ringAudio);
    shakeLoop();
    showBanner();
    if (round === 1) kitchenTimer = setTimeout(kitchenLine, KITCHEN_AT);
    roundTimer = setTimeout(function () {
      quietRing();
      roundTimer = setTimeout(nextRound, RING_OFF);
    }, RING_ON);
  }

  function quietRing() {
    state = 'resting';
    hideBanner();
    if (ringAudio) ringAudio.pause();
    cancelAnimationFrame(shakeRaf);
    phone.classList.remove('is-ringing', 'is-shaking');
    idleLabel();
  }

  function idleLabel() {
    var live = INFO_LINE || TEST_TAP;
    phone.tabIndex = live ? 0 : -1;
    phone.setAttribute('aria-label', live ? 'Telephone on the bar: Pepper Junction Information. Tap to call Lucy.' : 'Telephone on the bar');
  }

  function stopRinging() {
    clearTimeout(roundTimer); clearTimeout(kitchenTimer);
    quietRing();
    if (kitchenAudio) kitchenAudio.pause();
    state = 'idle';
  }

  function shakeLoop() {
    cancelAnimationFrame(shakeRaf);
    (function tick() {
      if (state !== 'ringing') return;
      var t = (ringAudio && !ringAudio.paused) ? ringAudio.currentTime % RING_LEN
                                             : ((performance.now() - ringClock0) / 1000) % RING_LEN;
      var on = RING_WINDOWS.some(function (w) { return t >= w[0] && t <= w[1]; });
      phone.classList.toggle('is-shaking', on);
      shakeRaf = requestAnimationFrame(tick);
    })();
  }

  /* ── Incoming-call banner (2026-12-21): Answer / Decline, so nobody has to hunt for a tiny phone ── */
  var banner = null;
  function showBanner() {
    if (!banner) {
      banner = document.createElement('div');
      banner.className = 'pj-lucy-banner';
      banner.setAttribute('role', 'alertdialog');
      banner.setAttribute('aria-label', 'Lucy, the Pepper Junction operator, is calling');
      banner.innerHTML = '<img src="' + BASE + 'assets/icons/pj-lucy-phone-disc.png" alt="" width="46" height="46">' +
        '<div class="pj-lucy-banner-t"><b>Lucy is calling\u2026</b><small>Pepper Junction Operator</small></div>' +
        '<button type="button" class="pj-lucy-banner-answer">Answer</button>' +
        '<button type="button" class="pj-lucy-banner-decline">Decline</button>';
      banner.querySelector('.pj-lucy-banner-answer').addEventListener('click', function () { if (state === 'ringing' || state === 'resting') answer(); });
      banner.querySelector('.pj-lucy-banner-decline').addEventListener('click', decline);
      document.body.appendChild(banner);
    }
    requestAnimationFrame(function () { if (banner) banner.classList.add('is-up'); });
  }
  function hideBanner() { if (banner) banner.classList.remove('is-up'); }
  function decline() {
    session(SESSION_KEY, '1');                // she won't call again this visit
    stopRinging();
    hideBanner();
  }

  function kitchenLine() {
    if (state !== 'ringing') return;
    kitchenAudio = new Audio(A + 'audio/bartender-kitchen-lucy.mp3');
    if (ringAudio) ringAudio.volume = 0.45;               // the bell drops under his voice
    kitchenAudio.addEventListener('ended', function () { if (ringAudio) ringAudio.volume = 1; });
    playOrWait(kitchenAudio);
  }

  // Browsers block sound until the visitor has touched the page. If that happens,
  // the phone still rattles, and the sound starts on their first tap or key press.
  function playOrWait(audio) {
    var p = audio.play();
    if (p && p.catch) p.catch(function () {
      if (soundBlocked) return;
      soundBlocked = true;
      var resume = function () {
        soundBlocked = false;
        document.removeEventListener('pointerdown', resume, true);
        document.removeEventListener('keydown', resume, true);
        if (state === 'ringing' && ringAudio) ringAudio.play().catch(function () {});
      };
      document.addEventListener('pointerdown', resume, true);
      document.addEventListener('keydown', resume, true);
    });
  }

  /* ── Answering: the close-up ────────────────────────────── */
  function answer() {
    stopRinging();
    hideBanner();
    state = 'call';
    openCloseup('call');
    callAudio = new Audio(A + 'audio/lucy-intro-v2.mp3');
    callAudio.addEventListener('timeupdate', syncCaption);
    callAudio.addEventListener('ended', function () { hangUp(true); });
    callAudio.addEventListener('error', function () { hangUp(false); });
    var thisCall = callAudio;
    // Let the close-up finish fading in, then Lucy starts talking (Pepper, 2026-12-19)
    setTimeout(function () {
      if (callAudio !== thisCall) return;                 // hung up before she started
      showLine(INTRO[0][1]);
      callAudio.play().catch(function () { /* opened by a tap, so this should play; Disconnect still works */ });
    }, VOICE_DELAY);
  }

  function syncCaption() {
    if (!callAudio || !call) return;
    var t = callAudio.currentTime, line = INTRO[0][1];
    INTRO.forEach(function (l) { if (t >= l[0]) line = l[1]; });
    showLine(line);
  }

  function showLine(text) {
    if (!call || call.text.getAttribute('data-line') === text) return;
    call.text.setAttribute('data-line', text);
    call.text.textContent = '';
    // emails Lucy mentions become tap-to-email links; [gramophone] shows the gramophone icon
    text.split(/([A-Za-z]+@pepperjunction401\.com|\[gramophone\])/).forEach(function (part, i) {
      if (i % 2 && part === '[gramophone]') {
        var img = document.createElement('img');
        img.src = BASE + 'assets/icons/pj-gramophone-disc.svg'; img.alt = 'gramophone symbol'; img.className = 'pj-lucy-icon';
        call.text.appendChild(img);
      } else if (i % 2) { var a = document.createElement('a'); a.href = 'mailto:' + part; a.textContent = part; call.text.appendChild(a); }
      else call.text.appendChild(document.createTextNode(part));
    });
  }

  function openCloseup(mode) {
    var el = document.createElement('div');
    el.className = 'pj-lucy-call' + (mode === 'info' ? ' is-info' : '');
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-modal', 'true');
    el.setAttribute('aria-label', 'On the phone with Lucy, the Pepper Junction operator');
    var info = mode === 'info';
    el.innerHTML =
      '<div class="pj-lucy-box">' +
        '<img class="pj-lucy-desk" src="' + A + 'pj-lucy-desk.webp" alt="" width="802" height="479" draggable="false">' +
        '<div class="pj-lucy-screen">' +
          '<div class="pj-lucy-hd"><span>Pepper Junction \u00b7 Information</span><span>Operator: Lucy</span></div>' +
          (info ? [QUICK, QUICK2].map(function (row) { return '<div class="pj-lucy-quick">' + row.map(function (b) {
              var label = b[0].replace('[gramophone]', '<img class="pj-lucy-icon" src="' + BASE + 'assets/icons/pj-gramophone-disc.svg" alt="Gramophone">');
              return '<button type="button" class="pj-lucy-btn" data-clip="' + b[1] + '">' + label + '</button>'; }).join('') + '</div>'; }).join('') : '') +
          '<div class="pj-lucy-talk"><div class="pj-lucy-who">Lucy</div><div class="pj-lucy-text" aria-live="polite"></div>' +
            '<div class="pj-lucy-email"></div></div>' +
          (info ? '<form class="pj-lucy-ask" autocomplete="off"><input class="pj-lucy-q" type="text" maxlength="300" enterkeyhint="send" ' +
              'placeholder="Type your question\u2026" aria-label="Ask Lucy a question"><button type="submit" class="pj-lucy-send">Ask</button></form>' +
              '<div class="pj-lucy-hint">or tap \uD83C\uDFA4 on your keyboard to talk</div>' : '') +
          '<div class="pj-lucy-bottom"><button type="button" class="pj-lucy-btn pj-lucy-hangup">Disconnect</button>' +
            (info ? '<button type="button" class="pj-lucy-btn pj-lucy-boss">Contact the Head Pepper</button>' : '') + '</div>' +
          '<div class="pj-lucy-confirm" hidden></div>' +
        '</div>' +
      '</div>';
    document.body.appendChild(el);
    call = { el: el, mode: mode, text: el.querySelector('.pj-lucy-text'), email: el.querySelector('.pj-lucy-email'),
             form: el.querySelector('.pj-lucy-ask'), input: el.querySelector('.pj-lucy-q'), confirm: el.querySelector('.pj-lucy-confirm') };
    el.querySelector('.pj-lucy-hangup').addEventListener('click', function () { hangUp(false); });
    if (info) {
      el.querySelectorAll('.pj-lucy-quick .pj-lucy-btn').forEach(function (b) {
        b.addEventListener('click', function () { quick(b.getAttribute('data-clip')); });
      });
      el.querySelector('.pj-lucy-boss').addEventListener('click', askToCall);
    }
    document.addEventListener('keydown', onKey);
    if (call.form) call.form.addEventListener('submit', function (e) { e.preventDefault(); ask(call.input.value); });
    requestAnimationFrame(function () { el.classList.add('is-open'); if (!info) el.querySelector('.pj-lucy-hangup').focus({ preventScroll: true }); });
  }

  // Top-row shortcuts play Lucy's clip straight away (no operator needed).
  function quick(id) {
    if (!call || asking) return;
    setAsking(false);
    primeSpeaker();
    var myCall = call;
    loadCatalog().then(function () {
      if (call !== myCall) return;
      playClip(id, function () { if (call === myCall) setAsking(true); });
    }).catch(function () { if (call === myCall) setAsking(true); });
  }

  function primeSpeaker() {
    if (!call) return;
    if (!call.player) call.player = new Audio();
    if (callAudio && callAudio !== call.player) callAudio.pause();
    call.player.src = SILENCE;
    var p = call.player.play(); if (p && p.catch) p.catch(function () {});
  }

  // "Contact the Head Pepper": confirm before dialing (phones), or show the number (computers).
  function askToCall() {
    if (!call) return;
    var num = HEAD_PEPPER_TEL.join('-'), canDial = matchMedia('(pointer:coarse)').matches;
    call.confirm.innerHTML =
      '<div class="pj-lucy-confirm-card"><p>Call the Head Pepper at Pepper Junction?</p>' +
      (canDial ? '' : '<p class="pj-lucy-num">' + num + '</p>') +
      '<div class="pj-lucy-confirm-row">' +
        (canDial ? '<a class="pj-lucy-btn pj-lucy-dial" href="tel:+1' + HEAD_PEPPER_TEL.join('') + '">Call</a>' : '') +
        '<button type="button" class="pj-lucy-btn pj-lucy-nevermind">' + (canDial ? 'Never mind' : 'Close') + '</button>' +
      '</div></div>';
    call.confirm.hidden = false;
    var close = function () { if (call) { call.confirm.hidden = true; call.confirm.innerHTML = ''; } };
    call.confirm.querySelector('.pj-lucy-nevermind').addEventListener('click', close);
    var dial = call.confirm.querySelector('.pj-lucy-dial');
    if (dial) dial.addEventListener('click', function () { setTimeout(close, 300); });
    call.confirm.querySelector('.pj-lucy-btn').focus({ preventScroll: true });
  }

  function onKey(e) {
    if (e.key !== 'Escape') return;
    if (call && call.confirm && !call.confirm.hidden) { call.confirm.hidden = true; call.confirm.innerHTML = ''; return; }
    hangUp(false);
  }

  /* ── The Information line ───────────────────────────────── */
  function loadCatalog() {
    if (catalog) return Promise.resolve(catalog);
    return fetch(A + 'lucy-clips.json?v=20261221').then(function (r) { return r.json(); })
      .then(function (d) { catalog = d; return d; });
  }

  function clipById(id) {
    if (!catalog) return null;
    if (catalog.special[id]) return catalog.special[id];
    for (var i = 0; i < catalog.clips.length; i++) if (catalog.clips[i].id === id) return catalog.clips[i];
    return null;
  }

  function deptById(id) {
    var list = (catalog && catalog.departments) || [];
    for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i];
    return null;
  }

  function openInfoLine() {
    state = 'info';
    openCloseup('info');
    setAsking(true);
    loadCatalog().catch(function () {});
    var greet = new Audio(A + 'audio/lucy-greeting.mp3');   // just her first line, cut cleanly before "Oh, wait"
    callAudio = greet;
    setTimeout(function () {
      if (callAudio !== greet) return;
      showLine(INTRO[0][1]);
      greet.play().catch(function () {});
      if (call && call.input && !matchMedia('(pointer:coarse)').matches) call.input.focus({ preventScroll: true });
    }, VOICE_DELAY);
  }

  function setAsking(on) {
    asking = !on;
    if (!call || !call.form) return;
    call.input.disabled = !on;
    call.form.querySelector('.pj-lucy-send').disabled = !on;
    call.el.querySelectorAll('.pj-lucy-quick .pj-lucy-btn').forEach(function (b) { b.disabled = !on; });
  }

  function ask(question) {
    question = String(question || '').replace(/\s+/g, ' ').trim();
    if (!call || asking || question.length < 2) return;
    setAsking(false);
    primeSpeaker();
    call.input.value = '';
    if (call.input) call.input.blur();
    var myCall = call;
    var routed = loadCatalog().then(function () { return route(question); })
      .catch(function () { return { id: 'pay-grade' }; });
    // Straight to Lucy's answer (Pepper, 2026-12-20: no more "don't touch that dial" before every answer)
    routed.then(function (r) {
      if (call !== myCall) return;
      var dept = r.dept ? deptById(r.dept) : null;
      playClip(dept ? 'not-my-department' : (r.id || 'pay-grade'), function () {
        if (call !== myCall) return;
        // "Not my department": once she's done, the screen shows who to contact.
        if (dept) { showLine(dept.name); showEmail(dept.email); }
        setAsking(true);
        if (call.input && !matchMedia('(pointer:coarse)').matches) call.input.focus({ preventScroll: true });
      });
    });
  }

  // Ask the operator; if it's slow or unreachable, match the question here.
  function route(q) {
    var local = localRoute(q);
    if (!window.fetch || !window.AbortController) return Promise.resolve({ id: local });
    var ctl = new AbortController(), timer = setTimeout(function () { ctl.abort(); }, OPERATOR_WAIT);
    return fetch(OPERATOR_URL, { method: 'POST', signal: ctl.signal, credentials: 'omit', cache: 'no-store',
                                 headers: { 'Content-Type': 'application/json', apikey: OPERATOR_KEY },
                                 body: JSON.stringify({ q: q }) })
      .then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); })
      .then(function (d) {
        clearTimeout(timer);
        if (d && d.dept && deptById(d.dept) && clipById('not-my-department')) return { id: 'not-my-department', dept: d.dept };
        return { id: clipById(d && d.clip) ? d.clip : local };
      })
      .catch(function () { clearTimeout(timer); return { id: local }; });
  }

  function localRoute(q) {
    var t = ' ' + q.toLowerCase().replace(/[^a-z0-9@' -]+/g, ' ').replace(/\s+/g, ' ') + ' ';
    var best = null, bestScore = 0;
    catalog.clips.forEach(function (c) {
      var score = 0;
      (c.kw || []).forEach(function (k) {
        if (t.indexOf(' ' + k.toLowerCase()) !== -1) score += k.indexOf(' ') !== -1 ? 2 : 1;   // phrases count double
      });
      if (score > bestScore) { bestScore = score; best = c.id; }
    });
    return bestScore >= 1 ? best : 'pay-grade';
  }

  // Plays one of Lucy's clips with its words on the placard, then calls done().
  function playClip(id, done) {
    var clip = clipById(id);
    if (!clip || !call) { if (done) done(); return; }
    if (callAudio && callAudio !== call.player) callAudio.pause();
    var audio = call.player || new Audio();
    var token = {};
    audio._pjToken = token;
    audio.pause();
    audio.src = A + 'audio/' + clip.file;
    callAudio = audio;
    showLine(clip.lines[0][1]);
    showEmail(clip.email && clip.lines.every(function (l) { return l[1].indexOf(clip.email) === -1; }) ? clip.email : '');
    var mine = function () { return callAudio === audio && audio._pjToken === token; };
    var onTime = function () {
      if (!mine()) return;
      var line = clip.lines[0][1];
      clip.lines.forEach(function (l) { if (audio.currentTime >= l[0]) line = l[1]; });
      showLine(line);
    };
    var finished = false, finish = function () {
      audio.removeEventListener('timeupdate', onTime);
      audio.removeEventListener('ended', finish);
      audio.removeEventListener('error', finish);
      if (finished || !mine()) return; finished = true; if (done) done();
    };
    audio.addEventListener('timeupdate', onTime);
    audio.addEventListener('ended', finish);
    audio.addEventListener('error', finish);
    var p = audio.play(); if (p && p.catch) p.catch(finish);
  }

  function showEmail(addr) {
    if (!call || !call.email) return;
    call.email.innerHTML = addr ? '<a href="mailto:' + addr + '">' + addr + '</a>' : '';
  }

  function hangUp(quick) {
    if (state !== 'call' && state !== 'info') return;
    state = 'idle';
    asking = false;
    if (callAudio) { callAudio.pause(); callAudio = null; }
    document.removeEventListener('keydown', onKey);
    var el = call && call.el;
    call = null;
    if (!el) return;
    el.classList.add(quick ? 'is-closing-quick' : 'is-closing');
    el.classList.remove('is-open');
    setTimeout(function () { el.remove(); }, quick ? 180 : 350);
  }

  /* ── When to ring: right after the welcome video (first-time visitors only, Pepper 2026-12-21) ── */
  function watchGreeting() {
    // Came in from the entrance page right after its welcome video
    var pending = session('pj_lucy_call_pending') === '1';
    if (pending) { try { sessionStorage.removeItem('pj_lucy_call_pending'); } catch (e) {} }
    if (pending && session(SESSION_KEY) !== '1') { setTimeout(startRinging, 1500); return; }
    // Or watched the welcome video here on main.html
    var g = document.getElementById('video-gate');
    if (!g) return;
    var wasActive = g.classList.contains('active');
    new MutationObserver(function () {
      var now = g.classList.contains('active');
      if (wasActive && !now && session(SESSION_KEY) !== '1') setTimeout(startRinging, 1500);
      wasActive = now;
    }).observe(g, { attributes: true, attributeFilter: ['class'] });
  }

  function init() {
    if (!placePhone()) return;
    if (RING_AFTER_GREETING) watchGreeting();
    if (INFO_LINE || TEST_TAP) { phone.classList.add('is-testable'); phone.tabIndex = 0; phone.setAttribute('aria-label', 'Telephone on the bar: Pepper Junction Information. Tap to call Lucy.'); }
    if (/[?&]lucyring=1\b/.test(location.search)) setTimeout(startRinging, 1500);   // Dev testing
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
