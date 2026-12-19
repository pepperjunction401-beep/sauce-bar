/* PEPPER JUNCTION — LUCY'S CANDLESTICK PHONE ON THE BAR
   Phase 1 (2026-12-18): the phone sits on the bar counter.
   Phase 2 (2026-12-19): Lucy's incoming call.
     - After the bartender greeting ends (once per visit), the phone rings:
       30 s ringing, 30 s quiet, 3 rounds, then it gives up.
     - About 12 s into the first round, the bartender says his kitchen line (only if nobody has answered).
     - Tapping the ringing phone answers it: the close-up fades in, Lucy's intro plays with her words
       on the placard, and the close-up fades away the moment she finishes. Disconnect hangs up early.
     - Not ringing: the phone does nothing yet (the Information line is Phase 4).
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
  var call = null;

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
    if (state === 'ringing' || (TEST_TAP && state === 'idle')) answer();
    // idle: nothing yet — the Information line arrives in Phase 4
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
    phone.tabIndex = -1;
    phone.setAttribute('aria-label', 'Telephone on the bar');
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
    openCloseup();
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
    if (call && call.text.textContent !== text) call.text.textContent = text;
  }

  function openCloseup() {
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
          '<button type="button" class="pj-lucy-hangup">Disconnect</button>' +
        '</div>' +
      '</div></div>';
    document.body.appendChild(el);
    call = { el: el, text: el.querySelector('.pj-lucy-text'), stage: el.querySelector('.pj-lucy-stage'),
             scene: el.querySelector('.pj-lucy-scene'), face: el.querySelector('.pj-lucy-face') };
    call.face.style.transform = quadTransform(FACE_W, FACE_H, FACE_QUAD);
    el.querySelector('.pj-lucy-hangup').addEventListener('click', function () { hangUp(false); });
    document.addEventListener('keydown', onKey);
    window.addEventListener('resize', fitStage);
    fitStage();
    requestAnimationFrame(function () { el.classList.add('is-open'); el.querySelector('.pj-lucy-hangup').focus({ preventScroll: true }); });
  }

  function onKey(e) { if (e.key === 'Escape') hangUp(false); }

  // The close-up takes the better part of the screen and keeps its shape.
  function fitStage() {
    if (!call) return;
    var s = Math.min(window.innerWidth * 0.96 / IMG_W, window.innerHeight * 0.92 / IMG_H);
    call.stage.style.width = Math.round(IMG_W * s) + 'px';
    call.stage.style.height = Math.round(IMG_H * s) + 'px';
    call.scene.style.transform = 'scale(' + s + ')';
  }

  function hangUp(quick) {
    if (state !== 'call') return;
    state = 'idle';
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
    if (TEST_TAP) { phone.classList.add('is-testable'); phone.tabIndex = 0; phone.setAttribute('aria-label', 'Telephone on the bar. Tap to answer.'); }
    if (/[?&]lucyring=1\b/.test(location.search)) setTimeout(startRinging, 1500);   // Dev testing
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
