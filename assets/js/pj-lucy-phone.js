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
     - The operator is the pj-lucy Supabase function (Supabase's built-in model). If it isn't reachable,
       the page picks the answer itself by keywords, so the line never goes dead.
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
  var RING_AFTER_GREETING = false;
  var TEST_TAP = /[?&]lucytest=1\b/.test(location.search);
  var INFO_LINE = true;                                   // tap the idle phone for the Information line
  var OPERATOR_URL = 'https://cdbenwthxhypuuipyjlv.supabase.co/functions/v1/pj-lucy';
  var OPERATOR_KEY = 'sb_publishable_1VOvjHvVLszMI_Rrb-tfig_Ox_EitKr';   // public (publishable) key, same as the rest of the site
  var OPERATOR_WAIT = 2500;                               // ms before the page stops waiting and matches the question itself
  var GREETING_END = 4.1;                                 // the Information line plays only the first line of lucy-intro.mp3

  // Lucy's intro, with when each line is spoken (seconds into lucy-intro.mp3)
  var INTRO = [
    [0.0, 'Pepper Junction Operator, Lucy speakin\u2019. What can I do for yas?'],
    [4.2, '\u2026Oh, wait. I called you.'],
    [6.3, 'Look, honey, if you got any questions, I\u2019m here for yas. It\u2019s that simple. I know everything about this place.'],
    [12.6, 'And if I don\u2019t know the answer, I\u2019ll just make one up. Byyyye!']
  ];

  // The blank placard's face in the close-up image (1624 x 969): top-left, top-right, bottom-left, bottom-right
  var IMG_W = 1624, IMG_H = 969, FACE_W = 560, FACE_H = 280;
  var FACE_QUAD = [846, 409, 1380, 409, 866, 680, 1425, 677];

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
    if (round === 1) kitchenTimer = setTimeout(kitchenLine, KITCHEN_AT);
    roundTimer = setTimeout(function () {
      quietRing();
      roundTimer = setTimeout(nextRound, RING_OFF);
    }, RING_ON);
  }

  function quietRing() {
    state = 'resting';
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
    state = 'call';
    openCloseup('call');
    callAudio = new Audio(A + 'audio/lucy-intro.mp3');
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
    // emails Lucy mentions become tap-to-email links
    text.split(/([A-Za-z]+@pepperjunction401\.com)/).forEach(function (part, i) {
      if (i % 2) { var a = document.createElement('a'); a.href = 'mailto:' + part; a.textContent = part; call.text.appendChild(a); }
      else call.text.appendChild(document.createTextNode(part));
    });
  }

  function openCloseup(mode) {
    var el = document.createElement('div');
    el.className = 'pj-lucy-call';
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-modal', 'true');
    el.setAttribute('aria-label', 'On the phone with Lucy, the Pepper Junction operator');
    el.innerHTML =
      '<div class="pj-lucy-stage"><div class="pj-lucy-scene">' +
        '<img class="pj-lucy-closeup" src="' + A + 'pj-lucy-closeup.webp" alt="" width="1624" height="969" draggable="false">' +
        '<div class="pj-lucy-face">' +
          '<div class="pj-lucy-who">Pepper Junction Operator \u00b7 Lucy</div>' +
          '<div class="pj-lucy-text" aria-live="polite"></div>' +
          '<div class="pj-lucy-email"></div>' +
          (mode === 'info'
            ? '<form class="pj-lucy-ask" autocomplete="off"><input class="pj-lucy-q" type="text" maxlength="300" enterkeyhint="send" ' +
              'placeholder="Ask Lucy\u2026 (no personal info, please)" aria-label="Ask Lucy a question">' +
              '<button type="submit" class="pj-lucy-send">Ask</button><button type="button" class="pj-lucy-hangup">Disconnect</button></form>'
            : '<button type="button" class="pj-lucy-hangup">Disconnect</button>') +
        '</div>' +
      '</div></div>';
    document.body.appendChild(el);
    if (mode === 'info') el.classList.add('is-info');
    call = { el: el, mode: mode, text: el.querySelector('.pj-lucy-text'), email: el.querySelector('.pj-lucy-email'),
             form: el.querySelector('.pj-lucy-ask'), input: el.querySelector('.pj-lucy-q'), stage: el.querySelector('.pj-lucy-stage'),
             scene: el.querySelector('.pj-lucy-scene'), face: el.querySelector('.pj-lucy-face') };
    call.face.style.transform = quadTransform(FACE_W, FACE_H, FACE_QUAD);
    el.querySelector('.pj-lucy-hangup').addEventListener('click', function () { hangUp(false); });
    document.addEventListener('keydown', onKey);
    window.addEventListener('resize', fitStage);
    fitStage();
    if (call.form) call.form.addEventListener('submit', function (e) { e.preventDefault(); ask(call.input.value); });
    requestAnimationFrame(function () { el.classList.add('is-open'); if (mode !== 'info') el.querySelector('.pj-lucy-hangup').focus({ preventScroll: true }); });
  }

  function onKey(e) { if (e.key === 'Escape') hangUp(false); }

  /* ── The Information line ───────────────────────────────── */
  function loadCatalog() {
    if (catalog) return Promise.resolve(catalog);
    return fetch(A + 'lucy-clips.json?v=20261220b').then(function (r) { return r.json(); })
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
    var greet = new Audio(A + 'audio/lucy-intro.mp3');
    callAudio = greet;
    greet.addEventListener('timeupdate', function () { if (greet.currentTime >= GREETING_END) greet.pause(); });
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
  }

  function ask(question) {
    question = String(question || '').replace(/\s+/g, ' ').trim();
    if (!call || asking || question.length < 2) return;
    setAsking(false);
    call.input.value = '';
    if (call.input) call.input.blur();
    var myCall = call;
    var routed = loadCatalog().then(function () { return route(question); })
      .catch(function () { return { id: 'pay-grade' }; });
    // "Don't touch that dial" plays while the operator connects
    playClip('connecting', function () {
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
    if (callAudio) callAudio.pause();
    var audio = new Audio(A + 'audio/' + clip.file);
    callAudio = audio;
    showLine(clip.lines[0][1]);
    showEmail(clip.email && clip.lines.every(function (l) { return l[1].indexOf(clip.email) === -1; }) ? clip.email : '');
    audio.addEventListener('timeupdate', function () {
      if (callAudio !== audio) return;
      var line = clip.lines[0][1];
      clip.lines.forEach(function (l) { if (audio.currentTime >= l[0]) line = l[1]; });
      showLine(line);
    });
    var finished = false, finish = function () { if (finished || callAudio !== audio) return; finished = true; if (done) done(); };
    audio.addEventListener('ended', finish);
    audio.addEventListener('error', finish);
    audio.play().catch(finish);
  }

  function showEmail(addr) {
    if (!call || !call.email) return;
    call.email.innerHTML = addr ? '<a href="mailto:' + addr + '">' + addr + '</a>' : '';
  }

  // The close-up takes the better part of the screen and keeps its shape.
  function fitStage() {
    if (!call) return;
    var dockRoom = Math.min(window.innerWidth * 0.96 / IMG_W, window.innerHeight * 0.92 / IMG_H) < 0.75 ? (call.form ? 150 : 110) : 0;
    var s = Math.min(window.innerWidth * 0.96 / IMG_W, (window.innerHeight - dockRoom) * 0.92 / IMG_H);
    call.stage.style.width = Math.round(IMG_W * s) + 'px';
    call.stage.style.height = Math.round(IMG_H * s) + 'px';
    call.scene.style.transform = 'scale(' + s + ')';
    // On small screens the placard is too small to read or type on, so Lucy's words and the
    // typing line (or Disconnect) move into a full-size panel under the close-up.
    var small = s < 0.75;
    var parts = [call.text, call.email, call.form || call.el.querySelector('.pj-lucy-hangup')];
    if (small && !call.dock) {
      call.dock = document.createElement('div');
      call.dock.className = 'pj-lucy-dock';
      parts.forEach(function (n) { call.dock.appendChild(n); });
      call.el.appendChild(call.dock);
    } else if (!small && call.dock) {
      parts.forEach(function (n) { call.face.appendChild(n); });
      call.dock.remove(); call.dock = null;
    }
    call.el.classList.toggle('has-dock', small);
  }

  function hangUp(quick) {
    if (state !== 'call' && state !== 'info') return;
    state = 'idle';
    asking = false;
    if (callAudio) { callAudio.pause(); callAudio = null; }
    document.removeEventListener('keydown', onKey);
    window.removeEventListener('resize', fitStage);
    var el = call && call.el;
    call = null;
    if (!el) return;
    el.classList.add(quick ? 'is-closing-quick' : 'is-closing');
    el.classList.remove('is-open');
    setTimeout(function () { el.remove(); }, quick ? 180 : 350);
  }

  /* ── Perspective: lays the flat text box onto the tilted placard ── */
  function adj(m) { return [m[4]*m[8]-m[5]*m[7], m[2]*m[7]-m[1]*m[8], m[1]*m[5]-m[2]*m[4], m[5]*m[6]-m[3]*m[8], m[0]*m[8]-m[2]*m[6], m[2]*m[3]-m[0]*m[5], m[3]*m[7]-m[4]*m[6], m[1]*m[6]-m[0]*m[7], m[0]*m[4]-m[1]*m[3]]; }
  function mul(a, b) { var c = []; for (var i = 0; i < 3; i++) for (var j = 0; j < 3; j++) { var s = 0; for (var k = 0; k < 3; k++) s += a[3*i+k] * b[3*k+j]; c[3*i+j] = s; } return c; }
  function mv(m, v) { return [m[0]*v[0]+m[1]*v[1]+m[2]*v[2], m[3]*v[0]+m[4]*v[1]+m[5]*v[2], m[6]*v[0]+m[7]*v[1]+m[8]*v[2]]; }
  function basis(x1, y1, x2, y2, x3, y3, x4, y4) { var m = [x1, x2, x3, y1, y2, y3, 1, 1, 1], v = mv(adj(m), [x4, y4, 1]); return mul(m, [v[0], 0, 0, 0, v[1], 0, 0, 0, v[2]]); }
  function quadTransform(w, h, q) {
    var s = basis(0, 0, w, 0, 0, h, w, h), d = basis(q[0], q[1], q[2], q[3], q[4], q[5], q[6], q[7]);
    var t = mul(d, adj(s)); t = t.map(function (x) { return x / t[8]; });
    return 'matrix3d(' + [t[0], t[3], 0, t[6], t[1], t[4], 0, t[7], 0, 0, 1, 0, t[2], t[5], 0, t[8]].join(',') + ')';
  }

  /* ── When to ring: right after the bartender greeting ends ── */
  function watchGreeting() {
    ['bartender-gate', 'video-gate'].forEach(function (id) {
      var g = document.getElementById(id);
      if (!g) return;
      var wasActive = g.classList.contains('active');
      new MutationObserver(function () {
        var now = g.classList.contains('active');
        if (wasActive && !now && session(SESSION_KEY) !== '1') setTimeout(startRinging, 1500);
        wasActive = now;
      }).observe(g, { attributes: true, attributeFilter: ['class'] });
    });
  }

  function init() {
    if (!placePhone()) return;
    if (RING_AFTER_GREETING) watchGreeting();
    if (INFO_LINE || TEST_TAP) { phone.classList.add('is-testable'); phone.tabIndex = 0; phone.setAttribute('aria-label', 'Telephone on the bar: Pepper Junction Information. Tap to call Lucy.'); }
    if (/[?&]lucyring=1\b/.test(location.search)) setTimeout(startRinging, 1500);   // Dev testing
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
