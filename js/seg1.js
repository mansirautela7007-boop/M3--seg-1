/* Module 3 · Segment 1 · The New Notice — eight stages from the "Module 3 Debrief sheet" (Seg 1, stages 1.1 to 1.8),
   built on the Segment 5 app (same screens, controls and feedback rules).
   Every spoken / shown line comes from js/lines.js (window.S1_LINES). With HAS_VO = true each line plays assets/vo/<ID>.mp4;
   until those recordings exist the device voice reads the lines. Sound effects: assets/sfx/<name>.wav. Pictures: assets/img/.
   Ungraded practice (Segments 1-9 are not graded). Only which stages are finished is kept (sent to the platform with SAA.saveState). */
'use strict';

/* ---------------- helpers ---------------- */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
const esc = t => String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const shuffle = a => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const announce = m => { const l = $('#live'); l.textContent = ''; requestAnimationFrame(() => { l.textContent = m; }); };
const LOCK_STAGES = false;   // all stages open for now; set to true to play them one by one
const REVIEW = /[?&]review\b/.test(location.search);
const LINES = window.S1_LINES || {};
const L = id => LINES[id] !== undefined ? LINES[id] : id;               // text for a line ID (or the text itself)
const plain = html => String(html).replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/[‘’]/g, "'");
const IMG = 'assets/img/';
const HAS_VO = false;   // set to true once assets/vo/<line ID>.mp4 recordings are added
const NOTO = n => `<img class="noto" src="assets/icons/${n}.svg" alt="">`;   // Noto Emoji icons (Apache 2.0)
const FB_ICON = { good: 'tick', fix: 'bulb', reveal: 'bulb', info: 'speaker' };   // simple status icons (no character faces);

/* ---------------- sound effects ---------------- */
const Sfx = {
  on: true, pool: {},
  play(n) {
    if (!this.on || (window.S5Sound && S5Sound.muted)) return;
    try {
      const list = this.pool[n] || (this.pool[n] = [0, 1].map(() => { const a = new Audio(`assets/sfx/${n}.wav`); a.preload = 'auto'; a.volume = .55; return a; }));
      const a = list.find(x => x.paused) || list[0]; a.currentTime = 0; a.play().catch(() => {});
    } catch (e) { /* no audio */ }
  }
};

/* ---------------- voice: recorded clips by line ID, device speech as fallback ---------------- */
const Voice = {
  on: true, last: [], lastAny: [], audio: new Audio(), token: 0,
  pick() {
    if (!('speechSynthesis' in window)) return null;
    const vs = speechSynthesis.getVoices();
    return vs.find(v => /en[-_]IN/i.test(v.lang)) || vs.find(v => /en[-_]GB/i.test(v.lang)) || vs.find(v => /^en/i.test(v.lang)) || null;
  },
  /* ids: a line ID, a list of IDs, or plain text */
  play(ids, keep = true) {
    ids = [].concat(ids).filter(Boolean);
    if (keep) this.last = ids;
    this.lastAny = ids;
    this.stop();
    if (!this.on || !ids.length) return;
    if (window.S5Sound) S5Sound.apply();
    // a stage is opening behind the dark title screen: speak only once that screen has gone
    if (typeof Motion !== 'undefined' && Motion.busy) { this.pending = [ids, keep]; return; }
    const tok = ++this.token;
    const step = i => {
      if (tok !== this.token) return;
      if (i >= ids.length) { Cap.hide(); const f = this.after; this.after = null; if (f) f(); return; }
      const id = ids[i];
      Cap.show(id);
      if (LINES[id] === undefined || !HAS_VO) { this.tts(plain(L(id)), () => step(i + 1), LINES[id] !== undefined ? id : undefined); return; }
      const a = this.audio;
      a.onended = () => { Karaoke.stop(); step(i + 1); };
      a.onerror = () => { if (tok === this.token) this.tts(plain(LINES[id]), () => step(i + 1), id); };
      a.src = `assets/vo/${id}.mp4`;
      try { if (window.NarrLevel && NarrLevel.ctx && NarrLevel.ctx.state !== 'running') NarrLevel.ctx.resume(); } catch (e) { /* none */ }
      a.play().then(() => { if (tok === this.token) Karaoke.start(id, a); })
        .catch(() => { if (tok === this.token) this.tts(plain(LINES[id]), () => step(i + 1), id); });
    };
    step(0);
  },
  tts(text, done, id) {
    if (!('speechSynthesis' in window)) { done && done(); return; }
    try {
      speechSynthesis.cancel();
      this.ttsAt = Date.now(); this.ttsMax = 4000 + text.length * 110;   // a generous length for the line (see voiceBusy)
      const u = new SpeechSynthesisUtterance(text); u.volume = window.S5Sound && S5Sound.muted ? 0 : 1;
      const v = this.pick(); if (v) { u.voice = v; u.lang = v.lang; } else u.lang = 'en-IN';
      if (id) { Karaoke.prepare(id); u.onboundary = e => Karaoke.at(id, e.charIndex / Math.max(1, text.length)); }
      u.rate = .92; u.onend = () => { Karaoke.stop(); done && done(); };
      speechSynthesis.speak(u);
    } catch (e) { done && done(); }
  },
  replay() { if (this.last.length) this.play(this.last); },
  again() { const t = this.lastAny.length ? this.lastAny : this.last; if (t.length) this.play(t, false); },
  stop() { this.pending = null; this.token++; this.after = null; Karaoke.stop(); Cap.hide(); try { this.audio.pause(); } catch (e) { /* none */ } try { speechSynthesis.cancel(); } catch (e) { /* none */ } }
};


/* ---------------- read-along: the word being spoken lights up in blue ----------------
   Any element with data-vo="<line ID>" follows its clip. Words are timed from where they sit in the
   spoken line (the clips have no word timings), which keeps the highlight close to the voice. */
const Karaoke = {
  raf: 0, cur: null,
  words(el) {
    if (!el.dataset.kar) {
      const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT, { acceptNode: n => n.nodeValue.trim() && !n.parentElement.closest('.sico, .steps b, svg') ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT });
      const nodes = []; while (walk.nextNode()) nodes.push(walk.currentNode);
      nodes.forEach(n => {
        const frag = document.createDocumentFragment();
        n.nodeValue.split(/(\s+)/).forEach(part => {
          if (!part) return;
          if (/^\s+$/.test(part)) { frag.appendChild(document.createTextNode(part)); return; }
          const w = document.createElement('span'); w.className = 'kw8'; w.textContent = part; frag.appendChild(w);
        });
        n.parentNode.replaceChild(frag, n);
      });
      el.dataset.kar = '1';
    }
    return $$('.kw8', el);
  },
  prepare(id) {
    const spoken = plain(L(id)).toLowerCase();
    const els = $$(`[data-vo="${id}"]`).filter(e => e.offsetParent !== null);
    this.cur = els.map(el => {
      let from = 0;
      const ws = this.words(el).map(w => {
        const key = w.textContent.toLowerCase().replace(/[^a-z0-9':]/g, '');
        let pos = key ? spoken.indexOf(key, from) : -1;
        if (pos < 0) pos = from; else from = pos + key.length;
        return { w, f: pos / Math.max(1, spoken.length) };
      });
      return ws;
    });
    return this.cur;
  },
  at(id, frac) {
    if (!this.cur) return;
    this.cur.forEach(ws => {
      let on = null;
      ws.forEach(x => { if (x.f <= frac + 0.005) on = x; });
      ws.forEach(x => x.w.classList.toggle('speaking', x === on));
    });
  },
  start(id, audio) {
    cancelAnimationFrame(this.raf);
    if (!this.prepare(id).length) return;
    const lead = 0.12, tail = 0.15;
    const tick = () => {
      const d = audio.duration;
      if (audio.paused || !isFinite(d) || d <= 0) { if (!audio.ended) this.raf = requestAnimationFrame(tick); return; }
      this.at(id, Math.max(0, (audio.currentTime - lead) / Math.max(0.1, d - lead - tail)));
      this.raf = requestAnimationFrame(tick);
    };
    this.raf = requestAnimationFrame(tick);
  },
  stop() { cancelAnimationFrame(this.raf); $$('.kw8.speaking').forEach(w => w.classList.remove('speaking')); this.cur = null; }
};
const LV = id => `<span class="vo" data-vo="${id}">${L(id)}</span>`;   // text that follows its voice clip
/* captions: while the narrator is on screen, what she says shows at the bottom of the screen
   (not while the feedback sheet is up: it already shows the words) */
/* When the narrator speaks (not feedback): she comes up at the bottom left, the screen goes a little blurry,
   the part she is talking about stays sharp and highlighted, and her words show as a caption at the bottom. */
const FOCUS = {};   // lines that are about something other than the panel that shows their words
const Focus = {
  els: [],
  on(id) {
    this.off();
    let t = FOCUS[id] ? FOCUS[id]() : null;
    t = [].concat(t || []).filter(e => e && e.offsetParent !== null);
    if (!t.length) {   // the words on screen that she is reading out
      const v = $$(`#stageView [data-vo="${id}"]`).find(e => e.offsetParent !== null && !e.closest('#cap, #fb'));
      const c = v && v.closest('.instr, .lay .box, .notice-pop, .popcard, .scene-wrap');
      if (c) t = [c];
    }
    t = [...new Set(t.map(e => e.closest('.lay.place, .kw-scene') || e))];   // a picture scene keeps its cards inside: lift the whole scene
    t.forEach(e => e.classList.add('nar-focus')); this.els = t;
    document.body.classList.add('nar-talk');
  },
  off() { this.els.forEach(e => e.classList.remove('nar-focus')); this.els = []; document.body.classList.remove('nar-talk'); }
};
const Presenter = {
  el: null,
  show() {
    if (!this.el) {
      const el = document.createElement('div'); el.className = 'presenter'; el.setAttribute('aria-hidden', 'true');
      document.body.appendChild(el); this.el = el;
      if (window.VNarr) this.n = new VNarr(el, { src: 'assets/vid/narrator-v3.webm', idle: 0, mouth: NARR_MOUTH });   // the narrator video used inside the stages
    }
    // a little wave each time she comes up after a while away
    if (!this.el.classList.contains('on') && this.n && (!this.offAt || performance.now() - this.offAt > 3000)) this.n.gesture('wave', 900);
    this.el.classList.add('on');
  },
  hide() { if (this.el && this.el.classList.contains('on')) { this.el.classList.remove('on'); this.offAt = performance.now(); } }
};
const Cap = {
  show(id) {
    const el = $('#cap'); if (!el) return;
    clearTimeout(this.t);
    if ($('#stageView').hidden || !$('#modal').hidden) { this.hideNow(); return; }
    if (!$('#fb').hidden) {   // feedback: she says it too; the sheet already shows the words, so no caption and no blur
      el.classList.remove('on'); Focus.off();
      return;   // feedback: only her voice (no narrator on screen)
    }
    document.body.classList.remove('fb-nar');
    el.classList.remove('on');   // no caption bar: the opening scene shows her words under the picture
    if ($('#stBody .scene-wrap.nar-on .narr-host')) { Focus.off(); return; }   // the opening scene has its own narrator
    Focus.on(id);   // inside the stages: only her voice and the highlight (no narrator on screen)
  },
  // she stays on screen between lines that follow one another (e.g. the four steps): hide only after a short pause
  hide() { clearTimeout(this.t); this.t = setTimeout(() => this.hideNow(), 1600); },
  hideNow() { clearTimeout(this.t); const el = $('#cap'); if (el) el.classList.remove('on'); Presenter.hide(); Focus.off(); document.body.classList.remove('fb-nar'); }
};

/* ---------------- progress (stage done flags only) ---------------- */
const Store = {
  // Progress lives in memory and is saved to the platform with SAA.saveState (no browser storage).
  data: {},
  get() { return this.data; },
  set(d) { this.data = d; try { window.SAA && SAA.saveState(d); } catch (e) { /* not in the player */ } },
  done(i) { const d = this.get(); d.done = Array.from(new Set([...(d.done || []), i])); this.set(d); },
  isDone(i) { return (this.get().done || []).includes(i); },
  reset() { this.set({}); }
};

/* ---------------- timer ---------------- */
const Clock = {
  // One half-ring over the time: it fills left to right as the stage's time is used up.
  t: 0, left: 0, total: 0, cb: null,
  start(sec, onEnd) { this.stop(); this.total = this.left = sec; this.cb = onEnd; $('#clock').hidden = false; $('#clock').classList.remove('paused'); this.render(); this.run(); },
  run() { $('#clock').classList.remove('paused'); this.t = setInterval(() => { this.left--; this.render(); if (this.left > 0 && this.left <= 5) Sfx.play('tick'); if (this.left <= 0) { this.stop(); const cb = this.cb; this.cb = null; if (cb) cb(); } }, 1000); },
  stop() { clearInterval(this.t); this.t = 0; },
  pause() { this.stop(); $('#clock').classList.add('paused'); },
  resume() { if (!this.t && this.left > 0 && this.cb) this.run(); },
  hide() { this.stop(); this.cb = null; $('#clock').hidden = true; },
  render() {
    const l = Math.max(0, this.left), used = 1 - l / (this.total || 1);
    $('#clockTxt').textContent = `${Math.floor(l / 60)}:${String(l % 60).padStart(2, '0')}`;
    const fill = $('#clock .lv-fill'); fill.style.strokeDasharray = '1 1'; fill.style.strokeDashoffset = String(1 - used); fill.style.opacity = used > 0.001 ? '1' : '0';
    $('#clock').classList.toggle('warn', l > 0 && l <= 30);
    $('#clock').classList.toggle('over', l <= 0);
  }
};


/* ---------------- Pause ⇄ Replay ----------------
   While a question is open the header shows Pause. Once it is answered (or the stage is finished)
   the same button turns into Replay: it starts that question (or the whole stage) again. */
const ICON_PAUSE = '<svg viewBox="0 0 24 24" fill="currentColor"><rect x="6.5" y="5" width="4" height="14" rx="1.3"/><rect x="13.5" y="5" width="4" height="14" rx="1.3"/></svg>';
const ICON_REPLAY = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 12a8 8 0 1 0 2.4-5.7"/><path d="M4 4v4.5h4.5"/></svg>';
const Replay = {
  fn: null, mode: 'pause',
  set(fn) { this.fn = fn; this.show('pause'); },          // a new question starts
  ready(fn) { if (fn) this.fn = fn; if (this.fn) this.show('replay'); Hint.off(); },   // it is answered
  show(m) {
    this.mode = m; const b = $('#pauseBtn'); if (!b) return;
    b.innerHTML = m === 'replay' ? ICON_REPLAY : ICON_PAUSE;
    b.title = m === 'replay' ? 'Try this again' : 'Pause';
    b.setAttribute('aria-label', b.title);
    b.classList.toggle('is-replay', m === 'replay');
  },
  run() { const fn = this.fn; if (!fn) return; FB.hide(); Modal.close(); Voice.stop(); Sfx.play('whoosh'); this.show('pause'); fn(); }
};


/* ---------------- Swiftee hint button ----------------
   Each question sets its own hint: Swiftee plays an animation that fits the task (reading a list, writing,
   thinking...), and tapping it shows a gentle clue in the notification and points at the key part. */
const Hint = {
  cfg: null,
  // Questions: no hint before the first try. The button stays hidden until unlock() (the 1st wrong try),
  // and then shows the same text as the 2nd-wrong hint. now = true: show at once (screens with nothing to answer).
  set(anim, text, act, now = false) {
    this.cfg = { anim, text, act };
    const b = $('#hintBtn'); b.classList.remove('used'); b.hidden = true;
    if (now) this.unlock();
  },
  unlock() {
    const c = this.cfg, b = $('#hintBtn'); if (!c || !b || !b.hidden) return;
    b.hidden = false; Swiftee.mount($('#fb .hint-sw') || $('#hintBtn .hint-sw'), c.anim); FB.align();
  },
  off() { this.cfg = null; const b = $('#hintBtn'); if (b) b.hidden = true; },
  show() {
    const c = this.cfg; if (!c) return;
    Sfx.play('pop'); $('#hintBtn').classList.add('used');
    FB.show('info', c.text, { sfx: false });
    if (c.act) c.act();
  }
};

/* ---------------- Swiftee break: after every 2 answered questions ----------------
   A short, friendly pause: Swiftee does something fun, the timer waits, and the learner taps on. */
const Break = {
  n: 0, k: 0,
  moments: [
    ['playful', 'Two down!', 'Swiftee is doing a little dance for you.'],
    ['proud', "You're on a roll!", 'Swiftee is proud of you.'],
    ['celebrating', 'Great going!', 'Take a breath, then keep going.'],
    ['love', 'Careful reading!', 'Swiftee loves how closely you look.'],
    ['happy', 'Nice work!', 'Ready for the next one?'],
    ['waving', 'Swiftee says hi!', 'Two more done. Keep going.']
  ],
  count() { return false; },   // no Swiftee break pop-ups between questions
  show(next) {
    const [anim, title, sub] = this.moments[this.k++ % this.moments.length];
    Clock.pause(); Voice.stop(); Sfx.play('celebrate');
    const el = document.createElement('div');
    el.className = 'break'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-label', title);
    el.innerHTML = `<div class="break-card"><div class="break-sw"></div><h3>${title}</h3><p>${sub}</p><button class="btn primary" type="button">Keep going</button></div>`;
    document.body.appendChild(el);
    Swiftee.mount($('.break-sw', el), anim);
    Voice.play(`${title} ${sub}`, false);
    const go = () => { if (!el.isConnected) return; el.remove(); Voice.stop(); Clock.resume(); next(); };
    $('button', el).onclick = () => { Sfx.play('tap'); go(); };
    setTimeout(go, 2600);
    setTimeout(() => $('button', el).focus(), 50);
  }
};

/* ---------------- feedback bar ----------------
   kind: good | fix | reveal | info. ids: line ID(s) from lines.js. */
const FB = {
  show(kind, ids, opts = {}) {
    ids = [].concat(ids);
    // A small tip never replaces an answer that is waiting for its Next / Continue button.
    if (kind === 'info' && !opts.next && !$('#fb').hidden && !$('#fbNext').hidden) return;
    const fb = $('#fb');
    Cap.hide(); fb.hidden = false; fb.className = `fb ${kind}`; document.body.classList.add('notif-on');
    try { Fit.later(); } catch (e) { /* none */ }   // the panel floats over the stage; nothing is squeezed
    // sit in the free space of the header: between Back + dots (left) and Hint / Pause / Listen / timer (right)
    try {
      const vis = e => e && !e.hidden && e.offsetParent !== null;
      const leftEl = vis($('#stDots')) && $('#stDots').children.length ? $('#stDots') : $('#backBtn');
      const rightEl = [$('#hintBtn'), $('#pauseBtn')].find(vis);
      if (false && vis(leftEl) && rightEl) {   // the panel now sits at the bottom: width comes from the CSS
        // centred on the screen; as wide as the free space allows on both sides of the centre
        const mid = innerWidth / 2;
        const half = Math.min(mid - (leftEl.getBoundingClientRect().right + 14), (rightEl.getBoundingClientRect().left - 14) - mid);
        fb.style.left = '50%'; fb.style.width = `${Math.max(280, Math.min(760, half * 2))}px`;
      } else { fb.style.left = ''; fb.style.width = ''; }
    } catch (e) { /* default centring */ }
    const BADGE = {
      good: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.2 4.2L19 7"/></svg>',
      fix: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M9 18h6M10 21h4M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2.1h5c0-.9.4-1.6 1-2.1A6 6 0 0 0 12 3z"/></svg>',
      info: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z"/><path d="M15.5 9a4 4 0 0 1 0 6"/></svg>' };
    BADGE.reveal = BADGE.fix;
    const TITLE = {};   // no titles: the colour and the icon already say right / not quite
    $('#fbIco').innerHTML = `<i class="fb-badge3">${BADGE[kind] || BADGE.info}</i>`;
    const sw = document.createElement('span');
    if (kind === 'fix' && ids[0] !== 'fb.fix') ids = ['fb.fix'].concat(ids);   // the title is spoken too, so the voice matches the words
    const lead = (id, i) => {   // "That's right!" / "Here it is." at the start of the line: shown as the title
      const t = L(id), m = i === 0 && /^(good|reveal)$/.test(kind) ? t.match(/^(Here it is\.|[^<.!?]{2,28}!)(\s+|$)/) : null;
      return m ? `<span class="vo" data-vo="${id}"><b class="fb-title">${m[1]}</b>${m[2]}${t.slice(m[0].length)}</span>` : LV(id);
    };
    const html = ids.map((id, i) => id === 'fb.fix' ? `<b class="fb-title">${LV(id)}</b>` : LINES[id] !== undefined ? lead(id, i) : L(id)).join(' ');
    $('#fbMsg').innerHTML = `${TITLE[kind] ? `<b class="fb-title">${TITLE[kind]}</b>` : ''}<span class="fb-text">${html}</span>`;
    const btn = $('#fbNext');
    const breakNow = opts.next && !/^Finish/.test(opts.label || '') && Break.count();
    if (opts.next) {   // no Next button: move on by itself once the message has been heard
      btn.hidden = true; Replay.ready();
      const tok = (FB.tok = (FB.tok || 0) + 1);
      whenQuiet(() => { if (FB.tok !== tok) return; FB.hide(); if (breakNow) Break.show(opts.next); else opts.next(); }, kind === 'good' ? 700 : 1400);
    }
    else { btn.hidden = true; btn.onclick = null; }
    if (opts.sfx !== false) Sfx.play(kind === 'good' ? 'correct' : kind === 'fix' ? 'wrong' : kind === 'reveal' ? 'reveal' : 'pop');
    if (opts.speak !== false) Voice.play(ids, false);
    announce(plain(html));
    fb.classList.remove('pop'); void fb.offsetWidth; fb.classList.add('pop');
    FB.align(); requestAnimationFrame(() => FB.align());
  },
  // the message starts where the stage's content starts (left edge of the instruction panel / containers)
  align() {
    const fb = $('#fb'); if (!fb || fb.hidden) return;
    const ref = [$('#instr'), $('#stBody > *')].find(e => e && !e.hidden && e.offsetParent !== null); if (!ref) { FB.lift(); return; }
    const r = ref.getBoundingClientRect(), f = fb.getBoundingClientRect();
    const sw = $('#fb .fb-sw'), hb = $('#hintBtn'), swOn = sw && hb && !hb.hidden;
    let pl = Math.max(24, r.left - f.left);
    if (swOn) { const w = sw.getBoundingClientRect().width; pl = Math.max(pl, w + 30); sw.style.setProperty('left', `${Math.max(8, pl - w - 14)}px`, 'important'); }
    fb.style.setProperty('padding-left', `${pl}px`, 'important');
    fb.style.setProperty('padding-right', `${Math.max(24, f.right - r.right)}px`, 'important');
    FB.lift();
  },
  lift() {
    const fb = $('#fb'); if (!fb || fb.hidden) return;
    document.body.style.setProperty('--fbLift', `${Math.max(0, Math.round(innerHeight - fb.getBoundingClientRect().top))}px`);
  },
  hide() { $('#fb').hidden = true; document.body.classList.remove('notif-on'); try { Fit.later(); } catch (e) { /* none */ } }
};

/* ---------------- modal ---------------- */
const Modal = {
  open({ title, text, img = '', pauseIcon = false, swiftee = '', buttons }) {
    $('#modalTitle').textContent = title; $('#modalText').innerHTML = text;
    $('#modalText').hidden = !text;
    $('#modalArt').innerHTML = img ? `<img src="${IMG}${img}" alt="">` : pauseIcon ? '<span class="mi pause"><svg viewBox="0 0 24 24" fill="currentColor"><rect x="6.5" y="5" width="4" height="14" rx="1.3"/><rect x="13.5" y="5" width="4" height="14" rx="1.3"/></svg></span>' : '';
    if (swiftee) { $('#modalArt').innerHTML = '<span class="modal-sw"></span>'; Swiftee.mount($('#modalArt .modal-sw'), swiftee); }   // Swiftee cheers instead of a picture
    const box = $('#modalBtns'); box.innerHTML = '';
    buttons.forEach(b => { const el = document.createElement('button'); el.type = 'button'; el.className = `btn ${b.kind || 'primary'}`; el.textContent = b.label; el.onclick = () => { Modal.close(); Sfx.play('tap'); b.go(); }; box.appendChild(el); });
    $('#modal').hidden = false; setTimeout(() => box.lastChild && box.lastChild.focus(), 50);
  },
  close() { $('#modal').hidden = true; }
};

// time up: a gentle note, nothing is lost — the learner keeps their answers and finishes the stage
function timeUp(id) {
  FB.hide(); Sfx.play('timeup'); Voice.play(id, false);
  const t = L(id), cut = t.indexOf('. ');
  Modal.open({ title: t.slice(0, cut), text: esc(t.slice(cut + 2)), img: '../icons/hourglass.svg', buttons: [{ label: 'Keep going', go: () => {} }] });
}

function dots(n, at) {
  $('#stDots').innerHTML = n ? Array.from({ length: n }, (_, i) => `<i class="${i < at ? 'ok' : i === at ? 'cur' : ''}"></i>`).join('') : '';
  $('#stDots').hidden = !n;
}
const narrate = ids => Voice.play(ids);
const readBtn = () => '';   // one speaker button only: the one in the stage header plays the current line
document.addEventListener('click', e => { const b = e.target.closest('.read-btn'); if (b) { e.stopPropagation(); Voice.play(b.dataset.vo.split(','), false); } });

/* A tap-one-option question with the shared hint rule:
   Hint ladder (3 choices): 1st wrong: that option's line + hint() (a glow); 2nd wrong: the answer with the reason, and move on.
   A wrong option is greyed out, so it can't be tapped again. */
function choice(host, { q, options, right, reveal, hint, onDone, nextLabel = 'Continue', big = false, speak = true, keep = false }) {
  const wrap = document.createElement('div');
  wrap.className = 'choice' + (big ? ' big' : '');
  wrap.innerHTML = `<div class="opts"></div>`;
  if (q) Instr.set(LV(q));
  const box = $('.opts', wrap);
  let tries = 0, over = false;
  (keep ? options : shuffle(options)).forEach(o => {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'opt' + (o.img ? ' has-pic' : ''); b.innerHTML = (o.h || esc(o.t)) + (o.img ? `<img class="opt-pic" src="${IMG}${o.img}" alt="">` : ''); b.dataset.ok = o.ok ? '1' : '';
    b.onclick = () => {
      if (over || b.disabled) return;
      if (o.ok) {
        over = true; b.classList.add('right'); $$('.opt', box).forEach(x => { x.disabled = true; });
        FB.show('good', right, { next: onDone, label: nextLabel });
      } else {
        tries++; b.classList.add('wrong'); b.disabled = true; wobble(b); setTimeout(() => b.classList.add('out'), 650);
        Hint.unlock();
        if (tries >= 2) {
          over = true; $$('.opt', box).forEach(x => { x.disabled = true; });
          const r = $('.opt[data-ok="1"]', box); if (r) r.classList.add('reveal');
          FB.show('reveal', reveal, { next: onDone, label: nextLabel });
        } else { FB.show('fix', o.w); if (hint) hint(); }
      }
    };
    box.appendChild(b);
  });
  host.appendChild(wrap);
  sweep(wrap);
  if (q && speak) Voice.play(q);
  return wrap;
}
function attention(el) { if (el) sweep(el); }
/* a blue highlight passes over each answer option in turn, so the learner sees where to tap */
function sweep(root) {
  if (!root) return;
  $$('.opt', root).forEach((o, i) => { o.classList.remove('sweep'); void o.offsetWidth; o.style.setProperty('--d', `${0.45 + i * 0.4}s`); o.classList.add('sweep'); });
}
function wobble(el) { el.classList.remove('wob'); void el.offsetWidth; el.classList.add('wob'); }
function pulse(el) { if (!el) return; el.classList.remove('pulse'); void el.offsetWidth; el.classList.add('pulse'); }
const pulseKw = root => $$('.kw', root).forEach(pulse);

/* tap-a-word bubbles (the glossary words in the passage) */
const GLOSS = { idcard: 'ID card' };
const tw = k => `<button type="button" class="tw" data-g="${k}">${GLOSS[k]}</button>`;
/* The meaning shows in a pop-up just above the word, pointing at it. It sits on top of the page (not inside the passage,
   which scrolls and would crop it), follows the word while the passage scrolls, flips under the word if there is no room
   above, and closes when the word scrolls out of sight, another word is tapped, or the screen changes. */
const GlossPop = {
  el: null, word: null, raf: 0,
  close() { cancelAnimationFrame(this.raf); if (this.el) this.el.remove(); if (this.word) this.word.classList.remove('open'); this.el = this.word = null; },
  open(t) {
    this.close();
    const id = 'g.' + t.dataset.g, txt = L(id), cut = txt.indexOf('. ');
    const b = this.el = document.createElement('div');
    b.className = 'gloss-pop'; b.setAttribute('role', 'note');
    b.innerHTML = `<b>${esc(GLOSS[t.dataset.g])}</b><span>${esc(txt.slice(cut + 2))}</span><i class="gp-tail"></i>`;
    document.body.appendChild(b); this.word = t; t.classList.add('open');
    const place = () => {
      if (this.el !== b) return;
      if (!t.isConnected || $('#stageView').hidden) { this.close(); return; }
      const r = t.getClientRects()[0] || t.getBoundingClientRect(), box = t.closest('.passage'), br = box ? box.getBoundingClientRect() : { top: 0, bottom: innerHeight };
      b.style.visibility = r.bottom < br.top + 4 || r.top > br.bottom - 4 ? 'hidden' : '';   // the word has scrolled out of sight
      const w = b.offsetWidth, h = b.offsetHeight, gap = 12, cx = r.left + r.width / 2;
      const left = Math.max(8, Math.min(innerWidth - w - 8, cx - w / 2));
      const below = r.top - h - gap < 8;
      b.classList.toggle('below', below);
      b.style.left = `${left}px`; b.style.top = `${below ? r.bottom + gap : r.top - h - gap}px`;
      b.style.setProperty('--tail', `${Math.max(16, Math.min(w - 16, cx - left))}px`);
      this.raf = requestAnimationFrame(place);
    };
    place();
    Sfx.play('bubble'); Voice.play(id, false);
  }
};
document.addEventListener('click', e => {
  const t = e.target.closest('.tw');
  if (e.target.closest('.gloss-pop')) return;
  if (!t) { GlossPop.close(); return; }
  e.stopPropagation();
  if (GlossPop.word === t) { GlossPop.close(); return; }
  GlossPop.open(t);
}, true);
document.addEventListener('keydown', e => { if (e.key === 'Escape') GlossPop.close(); });

/* a picture of the place, with the board on top of it */
const scene = (img, inner, cls = '') => `<div class="board-scene ${cls}" style="background-image:url('${IMG}${img}')">${inner}</div>`;

/* no drag ghosts of text or pictures */
document.addEventListener('dragstart', e => e.preventDefault());

/* ---------------- content standards (team, Dec 2026) ----------------
   1 · everything sits in containers · 2 · the instruction panel is its own container at the top, never merged
   3 · containers resize to the content · 4 · left = what the learner looks at, right = where they answer
   5 · 120 px side margins; content shrinks inside them · 6 · no Next button: a correct answer moves on by itself */
const Instr = {
  set(html) { const el = $('#instr'); if (!el) return; $('#instrText').innerHTML = html; el.hidden = false; el.classList.remove('in'); void el.offsetWidth; el.classList.add('in'); Fit.later(); },
  clear() { const el = $('#instr'); if (el) { el.hidden = true; $('#instrText').innerHTML = ''; } }
};
// left (visual) and right (answer) containers under the instruction panel
const lay = (left, right, cls = '') => `<div class="lay ${cls}"><section class="box lay-l" id="layL">${left}</section><section class="box lay-r" id="layR">${right}</section></div>`;
// once the voice is quiet (or after `wait` ms if it never starts), run fn
// is the voice still going? A clip that has stopped moving for 4 s, or a speech voice running far past the length of
// its line (Chrome's speech can hang and never say it ended), counts as finished, so a screen never waits for ever
const VoiceWatch = { src: '', t: -1, at: 0 };
function voiceBusy() {
  try {
    if (Voice.pending) return typeof Motion !== 'undefined' && !!Motion.busy;   // held until the stage title screen has gone
    const a = Voice.audio, now = Date.now();
    if (!a.paused && !a.ended) {
      if (a.src !== VoiceWatch.src || a.currentTime !== VoiceWatch.t) { VoiceWatch.src = a.src; VoiceWatch.t = a.currentTime; VoiceWatch.at = now; }
      return now - VoiceWatch.at < 4000;
    }
    if (window.speechSynthesis && speechSynthesis.speaking) return now - (Voice.ttsAt || 0) < (Voice.ttsMax || 0);
    return false;
  } catch (e) { return false; }
}
/* lip-sync for the narrator: while the voice plays, the mouth flips between closed, half open and open */
/* the course narrator, small, bottom-left, shown whenever she speaks (lip-sync, blinks, nods: js/narrator.js) */
const NarChip = { el: null, attach() {}, detach() {} };
function whenQuiet(fn, after = 900) {
  let quiet = 0, t0 = Date.now();
  const busy = voiceBusy;
  const tick = () => {
    if (!document.body.contains($('#stBody'))) return;
    quiet = busy() ? 0 : quiet + 1;
    if ((quiet >= 3 && Date.now() - t0 > 600) || Date.now() - t0 > 20000) setTimeout(fn, after); else setTimeout(tick, 200);
  };
  setTimeout(tick, 250);
}

const ICON_SPEAKER = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z"/><path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11"/></svg>';
const ICON_MIC = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/></svg>';
const ICON_STOP = '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="6" y="6" width="12" height="12" rx="2.5"/></svg>';
// after the voice has finished (and while the stage is still open and not paused), run fn
function afterVoice(live, fn, gap = 350) {
  let quiet = 0;
  const tick = () => {
    if (!live()) return;
    if (!$('#modal').hidden || voiceBusy()) quiet = 0; else quiet++;
    if (quiet * 150 >= gap) fn(); else setTimeout(tick, 150);
  };
  setTimeout(tick, 400);
}
// a picture screen (the story's end, the bridges): the picture, her words under it and what comes next; on by itself after
function pictureScreen(S, { img, alt, line, next, contain = false, live, then, mine = '' }) {
  const capHTML = `${mine}<p class="scene-cap">${LV(line)}</p>`;
  S.body.innerHTML = contain
    ? `<div class="scene-wrap s5 still"><div class="photo contain"><img class="bg" src="${IMG}${img}" alt="${esc(alt)}"></div>${capHTML}</div>`
    : `<div class="scene-wrap s5 still full"><div class="photo"><img class="bg" src="${IMG}${img}" alt="${esc(alt)}">${capHTML}</div></div>`;
  const wrap = S.body.firstElementChild;   // this screen only: a restart or a jump replaces it
  Instr.clear(); Voice.play(line);
  afterVoice(() => live() && wrap.isConnected, then, 1200);
}
// a short, quiet line at the top of the answer area: how to answer (tap, type, drag)
const actHint = html => `<p class="act-hint">${html}</p>`;
const qn = (n, of, html) => `<span class="qn">${n} of ${of}</span> ${html}`;
const sleep = ms => new Promise(r => setTimeout(r, ms));

/* ---------------- stages ---------------- */
// the part of the stage now on screen (the numbers of JUMP_PARTS): the previous / next buttons step from it
const at = k => { App.part = k; if (window.S5Nav) S5Nav.sync(); };

/* ================= Module 3 · Segment 1 · The New Notice: content ================= */

/* ---------- shared pieces ---------- */
// a picture of the place with something on top of it (a notice paper, a board)
const onBoard = (img, inner = '', cls = '') => `<div class="s1-scene ${cls}"${img ? ` style="background-image:url('${IMG}${img}')"` : ''}>${inner}</div>`;
// a notice on paper. n = { head, lines: [html…], sign }. glow: the line that lights up. faint: lines after the first are faint.
const paper = (n, { cls = '', glow = -1, faint = false, label = '' } = {}) => `<div class="s1-paper ${cls}${faint ? ' faint' : ''}">
    ${label ? `<span class="s1-plabel">${label}</span>` : ''}
    <h4 class="s1-head">${n.head}</h4>
    ${n.lines.map((l, i) => `<p data-l="${i}" class="${i === glow ? 'glow' : ''}">${l}</p>`).join('')}
    ${n.sign ? `<small class="s1-sign">${n.sign}</small>` : ''}</div>`;
const glowLine = (i, root = $('#stBody')) => { $$('.s1-paper p.glow', root).forEach(p => p.classList.remove('glow')); const p = $(`.s1-paper p[data-l="${i}"]`, root); if (p) { p.classList.add('glow'); pulse(p); } };
const aboutCard = html => `<div class="s1-about"><span>About you</span>${html}</div>`;
// the next screen comes after the voice (or a Next button for cards the learner reads)
const nextBtn = (label = 'Next') => `<div class="s1-next"><button type="button" class="btn primary" id="s1Next" disabled>${label}</button></div>`;
function armNext(live, go, wait = 0) {
  const b = $('#s1Next'); if (!b) return;
  const on = () => { if (b.isConnected) { b.disabled = false; pulse(b); } };
  if (wait) setTimeout(on, wait); else afterVoice(live, on, 300);
  setTimeout(on, 9000);   // never stuck if the voice is off
  b.onclick = () => { if (b.disabled) return; Sfx.play('tap'); go(); };
}
// a tap-one-of-three question with the segment's hint rule (no hint first; hint after the 1st wrong; answer after the 2nd)
function ask(task, base, opts, { mood = 'thinking', hintAct = null, onDone, hint = base + '.hint' } = {}) {
  Hint.set(mood, hint, hintAct);
  choice(task, {
    q: null, keep: false,
    options: opts.map(([t, ok, w]) => ({ t, ok: !!ok, w: w || hint })),
    right: base + '.right', reveal: base + '.reveal', hint: hintAct, onDone
  });
  task.insertAdjacentHTML('afterbegin', actHint('Tap to select an option.'));
  attention(task);
}
// a question screen: what to look at on the left, the options on the right
function qScreen(S, { n = 0, of = 0, base, q = base, left, opts, mood, hintAct, next, cls = 'w55' }) {
  Instr.set(of ? qn(n, of, LV(q)) : LV(q));
  S.body.innerHTML = lay(left, '', cls);
  ask($('#layR'), base, opts, { mood, hintAct, onDone: next });
  Voice.play(q);
}
// a card the learner reads, then taps to go on (story card, start card)
function cardScreen(S, { img, alt = '', tag = '', line, btn = 'Continue', icon = '', then, live }) {
  Instr.clear();
  S.body.innerHTML = `<div class="s1-card">
      ${img ? `<figure class="s1-card-pic"><img src="${IMG}${img}" alt="${esc(alt)}"></figure>` : ''}
      <div class="s1-card-txt">${icon ? `<img class="s1-card-ico" src="${IMG}${icon}" alt="">` : ''}${tag ? `<span class="s1-tag">${tag}</span>` : ''}<p>${LV(line)}</p>${nextBtn(btn)}</div>
    </div>`;
  Voice.play(line);
  armNext(live, then, 1200);
}
const sayBubble = (who, id, pos) => `<div class="says"><div class="say-bub" style="left:${pos.l}%;top:${pos.t}%;width:${pos.w}%;--tail:${pos.tail}%"><b>${who}</b>${LV(id)}</div></div>`;
// the stage's last screen: a picture and the narrator's words, then the stage is done
const endScreen = (S, img, line, live, alt = '') => pictureScreen(S, { img, alt, line, live, then: () => S.done() });

/* ---------- the notices ---------- */
const STORY_NOTICE = {
  head: 'NOTICE',
  lines: [
    'From Tuesday, the <span class="m2">morning shift</span> starts at <span class="m3">8 A.M.</span>, <span class="kn">not</span> <span class="m3">9 A.M.</span>',
    'The <span class="m2">tea break</span> moves to <span class="m3">10:30 A.M.</span>',
    'Saturday is <span class="m2">Annual Day</span>. All staff must be in by <span class="m3">7:30 A.M.</span>',
    'See the new schedule for your shift.'
  ],
  sign: 'The person in charge, Monday, 16 September'
};
const TOWN = [
  { place: 'Shop door', img: 'town-shop.webp', n: { head: 'SHOP TIMINGS', lines: ['From Monday, we open at 10 A.M., not 9 A.M.'] },
    cards: [['Opening time: 9 A.M. → 10 A.M.', 1], ['Opening time: 10 A.M. → 9 A.M.', 0, 't1.w2'], ['The shop is closed on Monday.', 0, 't1.w3']] },
  { place: 'Clinic wall', img: 'town-clinic.webp', n: { head: 'CLINIC', lines: ['The Saturday clinic is cancelled.'] },
    cards: [['The Saturday clinic will not happen.', 1], ['The Saturday clinic is later.', 0, 't2.w2'], ['The clinic has a new doctor.', 0, 't2.w3']] },
  { place: 'College board', img: 'town-college.webp', n: { head: 'CLASS TEST', lines: ['The class test is rescheduled from 5 May to 12 May.'] },
    cards: [['The test is later: 5 May → 12 May.', 1], ['The test is earlier: 12 May → 5 May.', 0, 't3.w2'], ['The test is cancelled.', 0, 't3.w3']] },
  { place: 'Bank', img: 'town-bank.webp', n: { head: 'STAFF MEETING', lines: ['The staff meeting is moved earlier, from Thursday to Tuesday.'] },
    cards: [['The meeting is earlier: Thursday → Tuesday.', 1], ['The meeting is later: Tuesday → Thursday.', 0, 't4.w2'], ['The meeting will not happen this week.', 0, 't4.w3']] },
  { place: 'Post office', img: 'town-post.webp', n: { head: 'PARCEL COUNTER', lines: ['The parcel counter moves to the first floor until further notice.'] },
    cards: [['The counter is on the first floor until a new notice comes.', 1], ['The counter is on the first floor for one day.', 0, 't5.w2'], ['The parcel counter is closed until a new notice comes.', 0, 't5.w3']] },
  { place: 'Railway station', img: 'town-station.webp', n: { head: 'PUNE TRAIN', lines: ['Today, the 6:15 P.M. train to Pune leaves at 7 P.M.'] },
    cards: [['Today, the train leaves later: 6:15 P.M. → 7 P.M.', 1], ['Today, the train leaves earlier: 7 P.M. → 6:15 P.M.', 0, 't6.w2'], ['The Pune train leaves at 7 P.M. every day.', 0, 't6.w3']] }
];
const PEOPLE = [
  { k: 'meena', name: 'Meena', role: 'Student', img: 'meena.webp', about: 'Studies in the library every evening until 6 P.M. Goes home by Bus 12.' },
  { k: 'raju', name: 'Raju', role: 'Shop worker', img: 'raju.webp', about: 'Works at a vegetable shop in the market, Monday to Sunday.' },
  { k: 'kiran', name: 'Kiran', role: 'Bus driver', img: 'kiran.webp', about: 'Drives Bus 12. Starts from Gate 1.' }
];
const PNOTICES = [
  { text: 'The library will close at 5 P.M. this week.', ans: { meena: 1, raju: 0, kiran: 0 } },
  { text: 'From Monday, Bus 12 starts from Gate 3, not Gate 1.', ans: { meena: 1, raju: 0, kiran: 1 } },
  { text: 'The market will be closed on Sunday.', ans: { meena: 0, raju: 1, kiran: 0 } }
];
const CHANGE_WORDS = [
  ['not 9 A.M.', '9 A.M. is the old time.', 'From Monday, we open at 10 A.M., not 9 A.M.'],
  ['moves to', 'Goes to a new time or place.', 'The parcel counter moves to the first floor.'],
  ['cancelled', 'Will not happen.', 'The Saturday clinic is cancelled.'],
  ['rescheduled', 'Moved to a new date.', 'The class test is rescheduled from 5 May to 12 May.'],
  ['moved earlier', 'Moved to an earlier day or time.', 'The staff meeting is moved earlier, from Thursday to Tuesday.'],
  ['until further notice', 'Until a new notice comes.', 'The parcel counter moves to the first floor until further notice.']
];
// the two practice notices of 1.4: phrases the learner can tap (k = a key word)
const PRACTICE = [
  { place: 'Bank', head: 'STAFF MEETING', base: 'tc.p1',
    parts: [['The staff meeting is'], ['moved earlier', 1], [', from Thursday'], ['to Tuesday'], ['.']],
    opts: [['The meeting is earlier now: on Tuesday, not Thursday.', 1], ['The meeting is later now: on Thursday.', 0, 'tc.p1.w2'], ['The meeting will not happen this week.', 0, 'tc.p1.w3']] },
  { place: 'Post office', head: 'PARCEL COUNTER', base: 'tc.p2',
    parts: [['The parcel counter'], ['moves to', 1], ['the first floor'], ['until further notice', 1], ['.']],
    opts: [['The counter is on the first floor now, until a new notice comes.', 1], ['The counter is on the first floor for one day only.', 0, 'tc.p2.w2'], ['The counter is closed until a new notice comes.', 0, 'tc.p2.w3']] }
];
const N_CAR = { head: 'CAR PARK', lines: ['Please keep the car park clean.', 'Do not leave bottles or paper on the ground. Thank you.'] };
const N_STAFF = { head: 'STAFF', lines: ['Your duty times for this week have changed.', 'From Wednesday, the morning shift ends at 4 P.M., not 5 P.M.'] };
const SWIPES = [
  ['Lift not working today.', 'close'], ['Yoga class on Sunday morning.', 'quick'], ['Exam hall changed for Class 10.', 'quick'],
  ['Water off tomorrow, 10 A.M. to 12 noon.', 'close'], ['Car park: new rules for car owners.', 'quick'], ['Society fees: last date changed to 10 October.', 'close']
];
const FAMILY = [
  { place: 'Society office', img: 'society.webp', n: { head: 'SOCIETY MEETING', lines: ['The society meeting is rescheduled from Thursday to Saturday, 6 P.M.'] },
    keys: [['society meeting', /society|meeting/], ['Saturday', /saturday/], ['6 P.M.', /\b(6|six)\b/]] },
  { place: 'Electricity office, near the lift', img: 'society.webp', n: { head: 'POWER CUT', lines: ['The power cut on Tuesday is moved earlier, to 8 A.M., not 2 P.M.'] },
    keys: [['power cut', /power|electric|light/], ['8 A.M.', /\b(8|eight)\b/], ['earlier', /earl/]] },
  { place: 'Temple gate', img: '', n: { head: 'PRAYER MEETING', lines: ['This Sunday, the prayer meeting is in the community hall, not the temple.'] },
    keys: [['prayer meeting', /pray/], ['community hall', /community|hall/], ['Sunday', /sunday/]] }
];
// a short reading time that counts down, then hides the notice. Returns a cancel function.
function readTimer(sec, ok, done) {
  const bar = $('#stBody .s1-timebar i'), cnt = $('#stBody #s1Cnt');
  let left = sec;
  if (bar) { bar.style.transition = 'none'; bar.style.width = '100%'; void bar.offsetWidth; bar.style.transition = `width ${sec}s linear`; bar.style.width = '0%'; }
  const t = setInterval(() => {
    if (!ok()) { clearInterval(t); return; }
    left--; if (cnt) cnt.textContent = Math.max(0, left);
    if (left > 0 && left <= 3) Sfx.play('tick');
    if (left <= 0) { clearInterval(t); done(); }
  }, 1000);
  return () => { clearInterval(t); done(); };
}
const READ_SEC = REVIEW ? 4 : 15, FAMILY_SEC = REVIEW ? 4 : 10;

/* ---------------- stages ---------------- */
const STAGES = [
  /* ===== 1.1 The New Notice · Problem ===== */
  {
    name: 'The New Notice', kind: 'Problem', color: '#E8B37F', chips: ['Reading', 'Notices'], stats: [['3', 'questions'], ['8 min', 'time limit']], time: '8 min', icon: '../icons/st1-board.webp',
    blurb: 'A new notice is up at work, and nobody reads it out. Divya says nothing has changed. Is she right?',
    run(S) {
      Clock.start(480, () => timeUp('tu.stage'));
      const live = () => App.cur === 0 && App.S === S;
      const Q = [
        { base: 's1.q1', opts: [['Nothing has changed, and work starts at 9 A.M.', 0, 's1.q1.w1'], ['From Tuesday, the morning shift starts at 8 A.M.', 1], ['From Tuesday, the tea break is cancelled.', 0, 's1.q1.w3']], line: 0, mood: 'reading' },
        { base: 's1.q2', opts: [['Yes, because my shift is in the morning.', 1], ['No, because my shift is in the evening.', 0, 's1.q2.w2'], ['No, because it is for the kitchen staff.', 0, 's1.q2.w3']], line: 0, mood: 'thinking', card: true },
        { base: 's1.q3', opts: [['8 A.M.', 1], ['9 A.M.', 0, 's1.q3.w2'], ['7:30 A.M.', 0, 's1.q3.w3']], line: 0, mood: 'focussed' }
      ];
      const parts = [story, story, warm, divya, () => q(0), () => q(1), () => q(2), end];
      (parts[S.part] || story)();

      function story() { at(1); Replay.set(story); dots(0); Hint.off();
        cardScreen(S, { img: 'board.webp', alt: 'A new notice on the notice board at work. The clock shows 8:50.', tag: 'Monday · 8:50 A.M.', line: 's1.story', live, then: warm });
      }
      function warm() { at(2); Replay.set(warm); dots(0); Hint.set('thinking', 'Any answer is fine. Tap the one that is closest to you.', null, true);
        Instr.set(LV('s1.warm.q'));
        const W = ['Someone told me.', 'I got a message.', 'I read a notice.', 'I heard an announcement.'];
        S.body.innerHTML = lay(`<figure class="pic-card"><img src="${IMG}board.webp" alt="The notice board at work."><figcaption>Warm-up · there is no right or wrong answer</figcaption></figure>`,
          `${actHint('Tap to select an option.')}<div class="choice"><div class="opts">${W.map(t => `<button type="button" class="opt">${esc(t)}</button>`).join('')}</div></div>`, 'w55');
        Voice.play('s1.warm.q'); attention($('#layR'));
        $$('#layR .opt').forEach(b => b.onclick = () => {
          $$('#layR .opt').forEach(x => { x.disabled = true; }); b.classList.add('right');
          try { window.SAA && SAA.respond({ m3_s1_change_heard_from: b.textContent }); } catch (e) { /* not in the player */ }
          FB.show('info', 's1.warm.fb', { next: divya });
        });
      }
      function divya() { at(3); Replay.set(divya); dots(0); Hint.off(); Instr.clear();
        S.body.innerHTML = lay(`<div class="photo s1-photo"><img class="bg" src="${IMG}divya.webp" alt="Divya walks past the notice board and only glances at it.">${sayBubble('Divya', 's1.divya', { l: 47, t: 4, w: 44, tail: 30 })}</div>`,
          `<div class="s1-board-mini">${paper(STORY_NOTICE)}</div>`, 'w60 s1-divya');
        Sfx.play('bubble');
        Voice.play(['s1.divya', 's1.divya.narr']);
        afterVoice(() => live() && $('#stBody .s1-divya'), () => q(0), 900);
      }
      function q(n) { at(4 + n);
        const x = Q[n], next = () => (n < Q.length - 1 ? q(n + 1) : end());
        Replay.set(() => q(n)); dots(3, n);
        qScreen(S, { n: n + 1, of: 3, base: x.base, cls: 'w55',
          left: onBoard('board.webp', `${paper(STORY_NOTICE)}${x.card ? `<div class="s1-you">${LV('s1.q2.card')}</div>` : ''}`, 's1-on-board'),
          opts: x.opts, mood: x.mood, hintAct: () => glowLine(x.line), next });
        if (x.card) Voice.play(['s1.q2.card', 's1.q2']);
      }
      function end() { at(7); Replay.ready(() => S.restart()); Hint.off(); dots(3, 3);
        endScreen(S, 'divya.webp', 's1.end', live, 'Divya walks past the notice.');
      }
    }
  },

  /* ===== 1.2 Notices Around Town · Practice ===== */
  {
    name: 'Notices Around Town', kind: 'Practice', color: '#7FA9E8', chips: ['Skimming', 'Timed reading'], stats: [['6', 'notices'], ['10 min', 'time limit']], time: '10 min', icon: '../icons/st1-timer.webp',
    blurb: 'Six notices from around town. Each one shows for 15 seconds, then hides. Find what changed.',
    run(S) {
      Clock.start(600, () => timeUp('tu.stage'));
      const live = () => App.cur === 1 && App.S === S;
      if (S.part >= 2 && S.part <= 7) return notice(S.part - 2);
      if (S.part === 8) return end();
      start();

      function start() { at(1); Replay.set(start); dots(0); Hint.off();
        cardScreen(S, { icon: '../icons/st1-timer.webp', tag: '6 notices · 15 seconds each', line: 't.start', btn: 'Start', live, then: () => notice(0) });
      }
      function notice(k) { at(2 + k);
        const x = TOWN[k], tok = notice.tok = (notice.tok || 0) + 1, ok = () => live() && notice.tok === tok;
        const next = () => (k < TOWN.length - 1 ? notice(k + 1) : end());
        Replay.set(() => notice(k)); dots(TOWN.length, k); Hint.off(); FB.hide();
        Instr.set(qn(k + 1, 6, `<b class="s1-where">${x.place}</b> Read quickly! What changed?`));
        S.body.innerHTML = lay(`<div class="s1-reveal">${onBoard(x.img, paper(x.n, { cls: 'big' }), 's1-on-board')}<div class="s1-hidden"><span>${NOTO('lock')}</span><b>The notice is hidden</b></div></div>`,
          `<div class="s1-wait"><div class="s1-count"><b id="s1Cnt">${READ_SEC}</b><span>seconds to read</span></div><div class="s1-timebar"><i></i></div><button type="button" class="btn ghost" id="s1Done">I've read it</button></div>`, 'w55 s1-town');
        let stop = readTimer(READ_SEC, ok, () => { if (ok() && !hidden) hide(); });
        let hidden = false;
        $('#s1Done').onclick = () => { Sfx.play('tap'); stop(); };
        function hide() {
          hidden = true; Sfx.play('whoosh');
          $('#stBody .s1-reveal').classList.add('off');
          Instr.set(qn(k + 1, 6, LV('t.q')));
          const task = $('#layR');
          task.innerHTML = `${actHint('Drag a card into the box, or tap a card and then the box.')}
            <div class="s1-drop" id="s1Drop"><span>What changed? Put one card here.</span></div>
            <div class="s1-cards">${shuffle(x.cards.map((c, i) => [c, i])).map(([c, i]) => `<button type="button" class="s1-chg" data-i="${i}">${esc(c[0])}</button>`).join('')}</div>`;
          Voice.play('t.q');
          // hint: Swiftee shows the notice again for a few seconds
          Hint.set('reading', 't.hint', () => { const r = $('#stBody .s1-reveal'); if (!r) return; r.classList.remove('off'); setTimeout(() => r.isConnected && r.classList.add('off'), 4000); });
          let tries = 0, over = false, held = null;
          const drop = $('#s1Drop');
          const check = el => {
            if (over || el.disabled) return;
            const c = x.cards[+el.dataset.i];
            $$('.s1-chg.sel', task).forEach(e => e.classList.remove('sel')); held = null;
            if (c[1]) {
              over = true; drop.innerHTML = ''; drop.appendChild(el); el.classList.add('placed', 'right'); drop.classList.add('ok');
              $$('.s1-chg', task).forEach(e => { e.disabled = true; });
              FB.show('good', `t${k + 1}.right`, { next });
              return;
            }
            tries++; wobble(el); el.classList.add('wrong'); el.disabled = true; Hint.unlock();
            if (tries >= 2) {
              over = true;
              const r = $$('.s1-chg', task).find(e => x.cards[+e.dataset.i][1]);
              drop.innerHTML = ''; drop.appendChild(r); r.classList.add('placed', 'reveal'); drop.classList.add('ok');
              $$('.s1-chg', task).forEach(e => { e.disabled = true; });
              FB.show('reveal', `t${k + 1}.reveal`, { next });
            } else FB.show('fix', c[2]);
          };
          $$('.s1-chg', task).forEach(el => dragify(el, {
            tap: () => { if (el.disabled || over) return; const on = held !== el; $$('.s1-chg.sel', task).forEach(e => e.classList.remove('sel')); held = on ? el : null; el.classList.toggle('sel', on); Sfx.play('tap'); },
            drop: (px, py) => { const r = drop.getBoundingClientRect(); if (px > r.left && px < r.right && py > r.top && py < r.bottom) check(el); else Sfx.play('drop'); }
          }));
          drop.onclick = () => { if (held) check(held); };
          attention(task);
        }
      }
      function end() { at(8); Replay.ready(() => S.restart()); Hint.off(); dots(TOWN.length, TOWN.length);
        endScreen(S, 'town-station.webp', 't.end', live, 'A notice board at the railway station.');
      }
    }
  },

  /* ===== 1.3 Is It for Me? · Practice ===== */
  {
    name: 'Is It for Me?', kind: 'Practice', color: '#F4A483', chips: ['Reading', 'Stamps'], stats: [['3', 'notices'], ['7 min', 'time limit']], time: '7 min', icon: '../icons/st1-stamp.webp',
    blurb: 'Meet Meena, Raju and Kiran. For each notice, stamp each person: does it affect them or not?',
    run(S) {
      Clock.start(420, () => timeUp('tu.stage'));
      const live = () => App.cur === 2 && App.S === S;
      if (S.part >= 2 && S.part <= 4) return notice(S.part - 2);
      if (S.part === 5) return end();
      meet();

      function meet() { at(1); Replay.set(meet); dots(0); Hint.off();
        Instr.set('Meet three people from a small town.');
        S.body.innerHTML = `<div class="s1-meetwrap"><div class="s1-meet">${PEOPLE.map(p => `<figure class="s1-face"><img src="${IMG}${p.img}" alt="${p.name}"><figcaption>${p.name}</figcaption></figure>`).join('')}</div>${nextBtn('Continue')}</div>`;
        Voice.play('p.meet');
        armNext(live, () => notice(0));
      }
      function notice(k) { at(2 + k);
        const x = PNOTICES[k], next = () => (k < PNOTICES.length - 1 ? notice(k + 1) : end());
        Replay.set(() => notice(k)); dots(3, k); FB.hide();
        Instr.set(qn(k + 1, 3, LV('p.q')));
        S.body.innerHTML = `<div class="s1-stampwrap">
            <div class="s1-pnotice">${paper({ head: 'NOTICE', lines: [x.text] }, { cls: 'wide' })}</div>
            <div class="s1-people">${PEOPLE.map(p => `<button type="button" class="s1-person" data-k="${p.k}">
                <img src="${IMG}${p.img}" alt=""><span class="s1-pi"><b>${p.name}</b><small>${p.role}</small><span>${esc(p.about)}</span></span><i class="s1-mark" aria-hidden="true"></i></button>`).join('')}</div>
            <div class="s1-stamps" role="radiogroup" aria-label="Stamps">
              <button type="button" class="s1-stamp yes" data-s="1" aria-pressed="false"><img src="${IMG}../icons/st1-stamp.webp" alt="">Affects me</button>
              <button type="button" class="s1-stamp no" data-s="0" aria-pressed="false"><img src="${IMG}../icons/st1-stamp.webp" alt="">Not for me</button>
            </div></div>`;
        Voice.play('p.q');
        Hint.set('thinking', 'p.hint', () => $$('#stBody .s1-person:not(.done) .s1-pi span').forEach(pulse));
        let stamp = null; const tries = {}, done = new Set();
        $$('.s1-stamp', S.body).forEach(b => b.onclick = () => {
          stamp = +b.dataset.s; Sfx.play('pickup');
          $$('.s1-stamp', S.body).forEach(x2 => { x2.classList.toggle('on', x2 === b); x2.setAttribute('aria-pressed', String(x2 === b)); });
          document.body.classList.add('s1-stamping');
        });
        $$('.s1-person', S.body).forEach(c => c.onclick = () => {
          const who = c.dataset.k; if (done.has(who)) return;
          if (stamp === null) { FB.show('info', 'p.pick', { sfx: false }); $$('.s1-stamp', S.body).forEach(pulse); return; }
          const right = x.ans[who], p = PEOPLE.find(pp => pp.k === who);
          const mark = (v, cls) => { c.classList.add('done', cls, v ? 'yes' : 'no'); $('.s1-mark', c).textContent = v ? 'Affects me' : 'Not for me'; done.add(who); Sfx.play('drop'); };
          const finish = () => { if (done.size === PEOPLE.length) { document.body.classList.remove('s1-stamping'); Hint.off(); setTimeout(() => FB.show('good', `p.${k + 1}.done`, { next }), 350); return true; } return false; };
          if (stamp === right) { mark(right, 'ok'); if (!finish()) { FB.show('good', 'p.ok', { speak: false }); setTimeout(() => { if (live() && done.size < PEOPLE.length) FB.hide(); }, 1100); } return; }
          tries[who] = (tries[who] || 0) + 1; wobble(c); Hint.unlock();
          if (tries[who] >= 2) {
            mark(right, 'reveal');
            if (!finish()) FB.show('reveal', [`Here it is. ${p.name}: ${right ? 'Affects me' : 'Not for me'}.`, `p.${k + 1}.${who}`]);
          } else FB.show('fix', `p.${k + 1}.${who}`);
        });
      }
      function end() { at(5); Replay.ready(() => S.restart()); Hint.off(); dots(3, 3); document.body.classList.remove('s1-stamping');
        endScreen(S, 'people.webp', 'p.end', live, 'Meena, Raju and Kiran.');
      }
    }
  },

  /* ===== 1.4 How to Find the Important Information · Teaching ===== */
  {
    name: 'How to Find the Important Information', short: 'Finding the Important Information', kind: 'Teaching', color: '#6FC3A0', chips: ['3 steps', 'Key words'], stats: [['3', 'steps'], ['10 min', 'time limit']], time: '10 min', icon: '../icons/st1-highlight.webp',
    blurb: 'Skimming alone was not enough for Divya. Learn three steps to find the important information.',
    run(S) {
      Clock.start(600, () => timeUp('tu.stage'));
      const live = () => App.cur === 3 && App.S === S;
      const teach = (n, title, body) => `<div class="s1-teach"><span class="s1-step">Step ${n}</span><h3>${title}</h3>${body}</div>`;
      const parts = [step1, step1, recall, step2, step3, () => practice(0), () => practice(1), () => q(0), () => q(1), end];
      (parts[S.part] || step1)();
      function step1() { at(1); Replay.set(step1); dots(3, 0); Hint.off();
        Instr.set('Watch the notice. Then tap Next.');
        S.body.innerHTML = lay(onBoard('board.webp', paper({ ...STORY_NOTICE, head: '<span class="m1">NOTICE</span>' }), 's1-on-board s1-marks'),
          `${teach(1, 'Skim it.', `<p>${LV('tc.s1')}</p><ol class="s1-ol"><li data-m="1"><b>the heading</b> (NOTICE)</li><li data-m="2"><b>the big words</b> (morning shift, Annual Day)</li><li data-m="3"><b>the numbers</b> (8 A.M., 7:30 A.M.)</li></ol>`)}${nextBtn()}`, 'w55');
        Voice.play('tc.s1');
        [1, 2, 3].forEach((m, i) => setTimeout(() => { if (!live()) return; const L2 = $('#stBody .s1-marks'); if (!L2) return; L2.classList.add('m' + m); $(`#stBody .s1-ol li[data-m="${m}"]`)?.classList.add('on'); Sfx.play('pop'); }, 2600 + i * 1700));
        armNext(live, recall);
      }
      function recall() { at(2); Replay.set(recall); dots(3, 0); Hint.off();
        Instr.set(LV('tc.recall'));
        const rooms = [['Room 10', 'Computer lab'], ['Room 11', 'Library'], ['Room 12', 'Registration'], ['Room 13', 'Staff room'], ['Room 14', 'Store room']];
        S.body.innerHTML = lay(`<div class="s1-roomlist"><span class="s1-tag">Module 1 · Room list</span><ul>${rooms.map(([r, n]) => `<li class="${r === 'Room 12' ? 'hit' : ''}"><b>${r}</b><span>${n}</span></li>`).join('')}</ul></div>`,
          `<div class="s1-board-mini">${paper(STORY_NOTICE)}</div>${nextBtn()}`, 'w50');
        Voice.play('tc.recall');
        armNext(live, step2);
      }
      function step2() { at(3); Replay.set(step2); dots(3, 1); Hint.set('learning', 'Tap each word to turn it over.', () => $$('#stBody .s1-flip:not(.seen)').forEach(pulse));
        Instr.set(LV('tc.s2'));
        S.body.innerHTML = `<div class="lay one"><section class="box s1-words">${teach(2, 'Look for the key words.', '<p>Key words show what is new or what you must do. In a notice about a change, these words show the change:</p>')}
            <div class="s1-flips">${CHANGE_WORDS.map(([w, m, ex], i) => `<button type="button" class="s1-flip" data-i="${i}" aria-pressed="false"><span class="f front">${esc(w)}</span><span class="f back"><b>${esc(m)}</b><small>${esc(ex)}</small></span></button>`).join('')}</div>
            <div class="s1-row"><p class="seen-n" id="s1Seen">0 of 6 opened</p>${nextBtn()}</div></section></div>`;
        Voice.play('tc.s2');
        const seen = new Set();
        $$('.s1-flip', S.body).forEach(b => b.onclick = () => {
          const on = !b.classList.contains('turned'); b.classList.toggle('turned', on); b.setAttribute('aria-pressed', String(on)); Sfx.play('pop');
          if (!on) return;
          const [w, m] = CHANGE_WORDS[+b.dataset.i]; b.classList.add('seen'); seen.add(w);
          $('#s1Seen').textContent = `${seen.size} of 6 opened`;
          Voice.play(`${w}: ${m}`, false);
          if (seen.size === CHANGE_WORDS.length) { const nb = $('#s1Next'); nb.disabled = false; pulse(nb); Hint.off(); afterVoice(live, () => Voice.play('tc.s2.done', false)); }
        });
        $('#s1Next').onclick = () => { if ($('#s1Next').disabled) return; Sfx.play('tap'); step3(); };
      }
      function step3() { at(4); Replay.set(step3); dots(3, 2); Hint.off();
        Instr.set('Read the card. Then tap Next.');
        S.body.innerHTML = lay(onBoard('board.webp', paper(STORY_NOTICE, { glow: 0 }), 's1-on-board s1-not'),
          `${teach(3, 'Read that line carefully, every word.', `<p>${LV('tc.s3')}</p><div class="s1-sum"><b>To find the important information:</b>${LV('tc.sum')}<ol class="s1-ol on3"><li class="on">Skim it.</li><li class="on">Look for the key words.</li><li class="on">Read that line carefully.</li></ol></div>`)}${nextBtn()}`, 'w55');
        Voice.play(['tc.s3', 'tc.sum']);
        armNext(live, () => practice(0));
      }
      function practice(p) { at(5 + p);
        const x = PRACTICE[p], next = () => (p === 0 ? practice(1) : q(0));
        const tok = practice.tok = (practice.tok || 0) + 1, ok = () => live() && practice.tok === tok;
        Replay.set(() => practice(p)); dots(2, p); Hint.off(); FB.hide();
        Instr.set(qn(p + 1, 2, `<span class="s1-tag in">Practice</span> ${LV('tc.p.skim')}`));
        const keys = x.parts.filter(t => t[1]).length; let found = 0;
        S.body.innerHTML = lay(onBoard(p ? 'town-post.webp' : 'town-bank.webp', `<div class="s1-paper big tapper"><h4 class="s1-head">${x.head}</h4><p data-l="0">${x.parts.map(([t, k], i) => /^[.,]/.test(t) ? `<span class="s1-ph plain">${esc(t)}</span>` : `<button type="button" class="s1-ph" data-i="${i}"${k ? ' data-k="1"' : ''} disabled>${esc(t)}</button>`).join(' ')}</p></div>`, 's1-on-board'),
          `<ol class="s1-steps"><li class="cur" data-s="1"><i></i>1. Skim it.</li><li data-s="2"><i></i>2. Tap the key words.</li><li data-s="3"><i></i>3. Read that line. What does it tell you? Tap the right sentence.</li></ol><div id="s1Ask"></div>`, 'w55 s1-practice');
        Voice.play('tc.p.skim');
        const stepOn = s => $$('#stBody .s1-steps li').forEach(li => { const n = +li.dataset.s; li.classList.toggle('done', n < s); li.classList.toggle('cur', n === s); });
        setTimeout(() => { if (!ok()) return;   // Step 1 ticks itself after a few seconds
          stepOn(2); Sfx.play('pop'); Instr.set(qn(p + 1, 2, `<span class="s1-tag in">Practice</span> ${LV('tc.p.tap')}`)); Voice.play('tc.p.tap');
          Hint.set('reading', 'tc.p.tap.wrong', () => $$('#stBody .s1-ph[data-k]').forEach(pulse));
          $$('#stBody .s1-ph').forEach(b => { b.disabled = false; });
        }, REVIEW ? 800 : 3200);
        $$('.s1-ph[data-i]', S.body).forEach(b => b.onclick = () => {
          if (b.classList.contains('lit')) return;
          if (!b.dataset.k) { wobble(b); Hint.unlock(); FB.show('fix', 'tc.p.tap.wrong'); return; }
          b.classList.add('lit'); found++; Sfx.play('correct');
          if (found < keys) { FB.show('good', 'tc.p.tap.ok', { speak: false, sfx: false }); setTimeout(() => ok() && FB.hide(), 1000); return; }
          FB.hide(); stepOn(3); Hint.off();
          $$('#stBody .s1-ph').forEach(e => { e.disabled = true; }); $('#stBody .tapper p').classList.add('glow');
          Instr.set(qn(p + 1, 2, `<span class="s1-tag in">Practice</span> ${LV('tc.p.read')}`));
          const host = $('#s1Ask');
          ask(host, x.base, x.opts, { mood: 'reading', hint: x.base + '.reveal', hintAct: () => pulse($('#stBody .tapper p')), onDone: next });
          $('.act-hint', host)?.remove();
          Voice.play('tc.p.read');
        });
      }
      function q(n) { at(7 + n);
        const base = n ? 'tc.q2' : 'tc.q1', next = () => (n ? end() : q(1));
        Replay.set(() => q(n)); dots(2, n);
        qScreen(S, { n: n + 1, of: 2, base,
          left: n ? `<figure class="pic-card"><img src="${IMG}board.webp" alt="A new notice on the board."><figcaption>A new notice is on the board.</figcaption></figure>` : onBoard('board.webp', paper(STORY_NOTICE), 's1-on-board'),
          opts: n ? [['Read it fast to know what it is about.', 1], ['Read every word slowly.', 0, 'tc.q2.w2'], ['Wait for someone to read it out.', 0, 'tc.q2.w3']]
            : [['She did not read the notice at all.', 0, 'tc.q1.w1'], ['She did not read the change line carefully.', 1], ['The notice had the wrong time on it.', 0, 'tc.q1.w3']],
          mood: 'thinking', hintAct: n ? null : () => { glowLine(0); $('#stBody .kn')?.classList.add('ring'); }, next });
      }
      function end() { at(9); Replay.ready(() => S.restart()); Hint.off(); dots(0);
        endScreen(S, 'board.webp', 'tc.end', live, 'The notice board at work.');
      }
    }
  },

  /* ===== 1.5 Two More Notices · Problem ===== */
  {
    name: 'Two More Notices', kind: 'Problem', color: '#E8B37F', chips: ['Close reading', 'First lines'], stats: [['3', 'questions'], ['6 min', 'time limit']], time: '6 min', icon: '../icons/st1-two-notices.webp',
    blurb: 'Two more notices go up just before the shift. There is no time to read both. Which one needs close reading?',
    run(S) {
      Clock.start(360, () => timeUp('tu.stage'));
      const live = () => App.cur === 4 && App.S === S;
      const Q = [
        { base: 'cr.q1', opts: [['Only Notice 1, the car park', 0, 'cr.q1.w1'], ['Only Notice 2, the staff', 1], ['Both of the notices', 0, 'cr.q1.w3']], mood: 'reading' },
        { base: 'cr.q2', opts: [['It says your duty times have changed. That is about your work.', 1], ['It says the car park must be kept clean.', 0, 'cr.q2.w2'], ['It says your duty times are the same as before.', 0, 'cr.q2.w3']], mood: 'thinking' },
        { base: 'cr.q3', opts: [['At 4 P.M.', 1], ['At 5 P.M.', 0, 'cr.q3.w2'], ['At 8 A.M.', 0, 'cr.q3.w3']], mood: 'focussed', open: true }
      ];
      if (S.part >= 1 && S.part <= 3) return q(S.part - 1);
      if (S.part === 4) return end();
      q(0);

      function q(n) { at(1 + n);
        const x = Q[n], next = () => (n < Q.length - 1 ? q(n + 1) : end());
        Replay.set(() => q(n)); dots(3, n);
        const left = `<div class="s1-two">${onBoard('rush.webp', `<div class="s1-pair">${paper(N_CAR, { faint: true, label: 'Notice 1' })}${paper(N_STAFF, { faint: !x.open, label: 'Notice 2', cls: x.open ? 'opened' : '' })}</div>`, 's1-on-board')}${aboutCard(LV('cr.about'))}</div>`;
        qScreen(S, { n: n + 1, of: 3, base: x.base, left, opts: x.opts, mood: x.mood, cls: 'w60',
          hintAct: () => { const ps = $$('#stBody .s1-paper'); if (n === 2) { const p = $('p[data-l="1"]', ps[1]); p && p.classList.add('glow'); pulse(p); } else ps.forEach(pp => { const p = $('p[data-l="0"]', pp); p && pulse(p); }); }, next });
        if (x.open) setTimeout(() => { const p = $$('#stBody .s1-paper')[1]; if (p) { p.classList.add('opened'); Sfx.play('reveal'); } }, 400);
      }
      function end() { at(4); Replay.ready(() => S.restart()); Hint.off(); dots(3, 3);
        endScreen(S, 'rush.webp', 'cr.end', live, 'Workers hurry past the notice board.');
      }
    }
  },

  /* ===== 1.6 Quick Look or Close Reading? · Practice ===== */
  {
    name: 'Quick Look or Close Reading?', kind: 'Practice', color: '#7FA9E8', chips: ['Swipe', 'First lines'], stats: [['6', 'notices'], ['7 min', 'time limit']], time: '7 min', icon: '../icons/st1-swipe.webp',
    blurb: 'At the housing society board, read only the first line of six notices. Quick look, or close reading?',
    run(S) {
      Clock.start(420, () => timeUp('tu.stage'));
      const live = () => App.cur === 5 && App.S === S;
      const parts = [chat, chat, () => swipe(0), last, end];
      (parts[S.part] || chat)();

      function chat() { at(1); Replay.set(chat); dots(0); Hint.off();
        Instr.set('Read the chat with your new neighbour, Sushma.');
        const tok = chat.tok = (chat.tok || 0) + 1, ok = () => live() && chat.tok === tok;
        S.body.innerHTML = lay(`<figure class="pic-card"><img src="${IMG}society.webp" alt="Sushma waves hello next to the society notice board near the lift."><figcaption>The society notice board, near the lift</figcaption></figure>`,
          `<div class="s1-chat" id="s1Chat"></div>${nextBtn('Continue')}`, 'w50');
        const L3 = [['sushma', 'sh.1.sushma'], ['you', 'sh.1.you'], ['sushma', 'sh.2.sushma'], ['you', 'sh.2.you'], ['sushma', 'sh.3.sushma']];
        (async () => {
          for (const [who, id] of L3) {
            if (!ok()) return;
            $('#s1Chat').insertAdjacentHTML('beforeend', `<div class="s1-msg ${who}"><b>${who === 'you' ? 'You' : 'Sushma'}</b>${LV(id)}</div>`);
            Sfx.play('bubble');
            if (who === 'sushma') { Voice.play(id); await new Promise(r => afterVoice(ok, r, 300)); } else await sleep(1400);
          }
          if (!ok()) return;
          const b = $('#s1Next'); b.disabled = false; pulse(b);
        })();
        $('#s1Next').onclick = () => { if ($('#s1Next').disabled) return; Sfx.play('tap'); swipe(0); };
      }
      function swipe(i) { at(2);
        const tok = swipe.tok = (swipe.tok || 0) + 1, ok = () => live() && swipe.tok === tok;
        Replay.set(() => swipe(0)); dots(SWIPES.length, i); FB.hide();
        Instr.set(qn(i + 1, 6, LV('sw.q')));
        const [txt, ans] = SWIPES[i];
        S.body.innerHTML = `<div class="s1-swipe">${aboutCard('fifth floor · no car · no exams')}
            <div class="s1-deck"><div class="s1-sw-side l">← Quick look</div><div class="s1-sw-side r">Close reading →</div>
              ${i < SWIPES.length - 1 ? '<div class="s1-swcard under"></div>' : ''}
              <div class="s1-swcard" id="s1Card"><span class="s1-head">NOTICE</span><p>${esc(txt)}</p><p class="s1-more"></p><p class="s1-more short"></p></div></div>
            <div class="s1-swbtns"><button type="button" class="btn ghost" data-a="quick">← Quick look</button><span class="sel-n">${i + 1} of 6</span><button type="button" class="btn ghost" data-a="close">Close reading →</button></div></div>`;
        if (!i) Voice.play('sw.q');
        Hint.set('thinking', 'sw.hint', () => pulse($('#stBody .s1-about')));
        const card = $('#s1Card'); let tries = 0, over = false;
        const fly = (side, cls) => { card.classList.add('fly', side === 'close' ? 'to-r' : 'to-l', cls); Sfx.play('whoosh'); };
        const next = () => (i < SWIPES.length - 1 ? swipe(i + 1) : last());
        const decide = side => {
          if (over) return;
          if (side === ans) { over = true; fly(side, 'right'); FB.show('good', ['p.ok', `sw.${i + 1}`], { next }); return; }
          tries++; Hint.unlock(); card.style.transform = ''; wobble(card);
          if (tries >= 2) { over = true; setTimeout(() => fly(ans, 'reveal'), 500); FB.show('reveal', [`Here it is: ${ans === 'close' ? 'close reading' : 'a quick look'}.`, `sw.${i + 1}`], { next }); }
          else FB.show('fix', `sw.${i + 1}`);
        };
        $$('.s1-swbtns [data-a]', S.body).forEach(b => b.onclick = () => { Sfx.play('tap'); decide(b.dataset.a); });
        // drag the card left or right
        let sx = 0, on = false;
        card.addEventListener('pointerdown', e => { if (over) return; on = true; sx = e.clientX; card.setPointerCapture(e.pointerId); card.classList.add('drag'); });
        card.addEventListener('pointermove', e => { if (!on) return; const dx = e.clientX - sx; card.style.transform = `translateX(${dx}px) rotate(${dx / 18}deg)`; $('#stBody .s1-deck').dataset.lean = dx > 40 ? 'r' : dx < -40 ? 'l' : ''; });
        const up = e => { if (!on) return; on = false; card.classList.remove('drag'); const dx = e.clientX - sx; $('#stBody .s1-deck').dataset.lean = ''; card.style.transform = ''; if (Math.abs(dx) > 90) decide(dx > 0 ? 'close' : 'quick'); };
        card.addEventListener('pointerup', up); card.addEventListener('pointercancel', () => { on = false; card.style.transform = ''; card.classList.remove('drag'); });
      }
      function last() { at(3); Replay.set(last); dots(0);
        qScreen(S, { base: 'sw.last', cls: 'w55',
          left: `<div class="s1-two">${onBoard('society.webp', paper({ head: 'NOTICE', lines: ['Water off tomorrow, 10 A.M. to 12 noon.'] }, { cls: 'big' }), 's1-on-board')}${aboutCard('fifth floor · no car · no exams')}</div>`,
          opts: [['It says the water at my home will be off.', 1], ['It has numbers and a time in it.', 0, 'sw.last.w2'], ['It is the longest notice on the board.', 0, 'sw.last.w3']],
          mood: 'thinking', hintAct: () => pulse($('#stBody .s1-about')), next: end });
      }
      function end() { at(4); Replay.ready(() => S.restart()); Hint.off(); dots(0);
        endScreen(S, 'society.webp', 'sw.end', live, 'The society notice board.');
      }
    }
  },

  /* ===== 1.7 Read the First Line · Teaching ===== */
  {
    name: 'Read the First Line', kind: 'Teaching', color: '#6FC3A0', chips: ['The rule', 'Am I in this group?'], stats: [['2', 'questions'], ['6 min', 'time limit']], time: '6 min', icon: '../icons/st1-book.webp',
    blurb: 'Put the rule into words: read the first line, then decide. And watch out for groups like "all staff".',
    run(S) {
      Clock.start(360, () => timeUp('tu.stage'));
      const live = () => App.cur === 6 && App.S === S;
      const GATE = { head: 'NOTICE', lines: ['All staff: the front gate will be closed on Saturday.'] };
      const parts = [rule, rule, watch, () => q(0), () => q(1), end];
      (parts[S.part] || rule)();

      function rule() { at(1); Replay.set(rule); dots(0); Hint.off();
        Instr.set('Here is the rule. Tap Next when you are ready.');
        S.body.innerHTML = `<div class="lay one"><section class="box s1-rule">
            <h3 class="s1-rule-h">${LV('fl.rule')}</h3>
            <div class="s1-rcards">
              <div class="s1-rc" data-n="1"><b>1</b><p>Read the first line.</p></div>
              <div class="s1-rc close" data-n="2"><b>2</b><p>Is it about you, your work or your home?</p><strong>READ IT CLOSELY</strong><small>like the staff notice</small></div>
              <div class="s1-rc quick" data-n="3"><b>3</b><p>Not about you, or nothing new?</p><strong>A QUICK LOOK IS ENOUGH</strong><small>like the car park notice</small></div>
            </div>${nextBtn()}</section></div>`;
        Voice.play('fl.rule');
        [0, 3200, 8800].forEach((ms, k) => setTimeout(() => { const c = $(`#stBody .s1-rc[data-n="${k + 1}"]`); if (c && live()) { c.classList.add('on'); Sfx.play('pop'); } }, REVIEW ? k * 200 : ms));
        armNext(live, watch);
      }
      function watch() { at(2); Replay.set(watch); dots(0); Hint.off();
        Instr.set('Watch out! Read the card. Then tap Next.');
        const rows = [
          [`All staff must wear the new identity card (<button type="button" class="tw" data-g="idcard">ID card</button>) from Monday.`, 'yes', '= YOU. You work here.'],
          ['Everyone: the lift is closed today.', 'yes', '= YOU'],
          ['All drivers: please come to the hall at 3 P.M.', 'no', 'NOT YOU. You are not a driver.']
        ];
        S.body.innerHTML = `<div class="lay one"><section class="box s1-watch">
            <div class="s1-watch-h"><span class="s1-tag warn">Watch out!</span><p>${LV('fl.watch')}</p></div>
            <ul class="s1-groups">${rows.map(([t, c, tag], k) => `<li data-k="${k}"><span class="s1-gl">${t}</span><em class="${c}">${tag}</em></li>`).join('')}</ul>${nextBtn()}</section></div>`;
        Voice.play('fl.watch');
        [2600, 4600, 6800].forEach((ms, k) => setTimeout(() => { const li = $(`#stBody .s1-groups li[data-k="${k}"]`); if (li && live()) { li.classList.add('on'); Sfx.play('pop'); } }, REVIEW ? k * 200 : ms));
        armNext(live, () => q(0));
      }
      function q(n) { at(3 + n);
        Replay.set(() => q(n)); dots(2, n);
        qScreen(S, { n: n + 1, of: 2, base: n ? 'fl.q2' : 'fl.q1', cls: 'w55',
          left: onBoard('board.webp', paper(GATE, { cls: 'big' }), 's1-on-board'),
          opts: n ? [["'All staff' means everyone who works here, including me.", 1], ['It talks about a day of the week, Saturday.', 0, 'fl.q2.w2'], ['It is a short notice, so it is quick to read.', 0, 'fl.q2.w3']]
            : [['Close reading', 1], ['A quick look', 0, 'fl.q1.w2'], ['No need to read it at all', 0, 'fl.q1.w3']],
          mood: 'thinking', hintAct: () => glowLine(0), next: () => (n ? end() : q(1)) });
      }
      function end() { at(5); Replay.ready(() => S.restart()); Hint.off(); dots(2, 2);
        endScreen(S, 'board.webp', 'fl.end', live, 'The notice board at work.');
      }
    }
  },

  /* ===== 1.8 Tell Your Family · Back to work ===== */
  {
    name: 'Tell Your Family', kind: 'Back to work', color: '#F4A483', chips: ['Voice note', 'Timed reading'], stats: [['3', 'voice notes'], ['6 min', 'time limit']], time: '6 min', icon: '../icons/st1-mic.webp',
    blurb: 'Skim three notices near home, then send your family a voice note about each one: what changed?',
    run(S) {
      Clock.start(360, () => timeUp('tu.stage'));
      const live = () => App.cur === 7 && App.S === S;
      const rec = { mr: null, stream: null, sr: null, t: 0 };
      if (S.part >= 2 && S.part <= 4) return notice(S.part - 2);
      if (S.part === 5) return mother();
      if (S.part === 6) return end();
      start();

      function start() { at(1); Replay.set(start); dots(0); Hint.off();
        cardScreen(S, { icon: '../icons/st1-mic.webp', tag: '3 notices · then a voice note', line: 'fm.start', btn: 'Start', live, then: () => notice(0) });
      }
      function notice(k) { at(2 + k);
        const x = FAMILY[k], tok = notice.tok = (notice.tok || 0) + 1, ok = () => live() && notice.tok === tok;
        const next = () => (k < FAMILY.length - 1 ? notice(k + 1) : mother());
        stopRec();
        Replay.set(() => notice(k)); dots(3, k); Hint.off(); FB.hide();
        Instr.set(qn(k + 1, 3, `<b class="s1-where">${x.place}</b> Read quickly!`));
        S.body.innerHTML = lay(`<div class="s1-reveal">${onBoard(x.img, paper(x.n, { cls: 'big' }), 's1-on-board' + (x.img ? '' : ' plain'))}<div class="s1-hidden"><span>${NOTO('lock')}</span><b>The notice is hidden</b></div></div>`,
          `<div class="s1-wait"><div class="s1-count"><b id="s1Cnt">${FAMILY_SEC}</b><span>seconds to read</span></div><div class="s1-timebar"><i></i></div><button type="button" class="btn ghost" id="s1Done">I've read it</button></div>`, 'w55 s1-town');
        let hidden = false;
        const stop = readTimer(FAMILY_SEC, ok, () => { if (ok() && !hidden) { hidden = true; note(); } });
        $('#s1Done').onclick = () => { Sfx.play('tap'); stop(); };
        function note() {
          Sfx.play('whoosh'); $('#stBody .s1-reveal').classList.add('off');
          Instr.set(qn(k + 1, 3, LV('fm.q')));
          const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
          const canRec = !!(navigator.mediaDevices && window.MediaRecorder);
          $('#layR').innerHTML = `<div class="s1-vn">
              <div class="s1-phone"><span class="s1-to">To: Family</span>
                <button type="button" class="s1-mic" id="s1Mic" aria-pressed="false" aria-label="Record a voice note"${canRec ? '' : ' hidden'}>${ICON_MIC}<span class="mic-wave" aria-hidden="true">${'<i></i>'.repeat(7)}</span></button>
                <span class="s1-mtime" id="s1Time">${canRec ? 'Tap the mic and talk' : 'Type your note below'}</span>
                <p class="s1-heard" id="s1Heard" aria-live="polite"></p>
                <input type="text" id="s1Type" maxlength="300" autocomplete="off" placeholder="${SR ? 'Or type your note…' : 'Type your note…'}" aria-label="Your note">
              </div>
              <div class="s1-check"><b>Did your note say:</b><ul>${x.keys.map(([w], i) => `<li data-i="${i}"><i></i>${esc(w)}</li>`).join('')}</ul></div>
              <div class="s1-next"><button type="button" class="btn primary" id="s1Send" disabled>Send</button></div></div>`;
          Voice.play('fm.q');
          Hint.set('talking', 'fm.hint', () => pulse($('#stBody .s1-check')), true);
          let said = '', audio = '';
          const tick = text => {
            const t = text.toLowerCase();
            x.keys.forEach(([, re], i) => { const li = $(`#stBody .s1-check li[data-i="${i}"]`); if (li && re.test(t) && !li.classList.contains('on')) { li.classList.add('on'); Sfx.play('pop'); } });
            $('#s1Send').disabled = !t.trim() && !audio;
          };
          $('#s1Type').oninput = e => { said = e.target.value; tick(said); };
          $('#s1Mic').onclick = () => toggleRec(SR, txt => { said = txt; $('#s1Heard').textContent = txt ? `“${txt}”` : ''; tick(txt); }, url => { audio = url; $('#s1Send').disabled = false; const a = $('#stBody .s1-phone audio'); if (a) a.remove(); $('#s1Time').insertAdjacentHTML('afterend', `<audio controls src="${url}"></audio>`); });
          $('#s1Send').onclick = () => {
            if ($('#s1Send').disabled) return; stopRec(); Sfx.play('tap'); $('#s1Send').disabled = true;
            const all = $$('#stBody .s1-check li.on').length === x.keys.length;
            FB.show(all ? 'good' : 'info', all ? 'fm.all' : 'fm.some', { next });
          };
        }
      }
      // the voice note recorder: the mic turns into a moving wave; Chrome / Edge show the words as you talk
      async function toggleRec(SR, onText, onAudio) {
        if (rec.mr && rec.mr.state === 'recording') { rec.mr.stop(); return; }
        Voice.stop();
        try {
          rec.stream = await navigator.mediaDevices.getUserMedia({ audio: true });
          const chunks = []; rec.mr = new MediaRecorder(rec.stream);
          const btn = $('#s1Mic'), tm = $('#s1Time'), t0 = Date.now();
          let heard = '', interim = '';
          if (SR) { try { const sr = new SR(); sr.lang = 'en-IN'; sr.continuous = true; sr.interimResults = true;
            sr.onresult = e => { interim = ''; for (let i = e.resultIndex; i < e.results.length; i++) { const r = e.results[i]; if (r.isFinal) heard = (heard + ' ' + r[0].transcript).trim(); else interim += r[0].transcript; } onText([heard, interim].filter(Boolean).join(' ')); };
            sr.onerror = () => {}; sr.onend = () => { if (rec.mr && rec.mr.state === 'recording') try { sr.start(); } catch (e) { /* on */ } };
            sr.start(); rec.sr = sr; } catch (e) { rec.sr = null; } }
          rec.mr.ondataavailable = e => e.data.size && chunks.push(e.data);
          rec.mr.onstop = () => {
            clearInterval(rec.t); rec.stream.getTracks().forEach(t => t.stop()); Sfx.play('drop');
            if (rec.sr) { const sr = rec.sr; rec.sr = null; sr.onend = null; try { sr.stop(); } catch (e) { /* none */ } }
            if (btn.isConnected) { btn.classList.remove('on'); btn.setAttribute('aria-pressed', 'false'); tm.textContent = 'Recorded. Tap the mic to record again.'; onAudio(URL.createObjectURL(new Blob(chunks, { type: rec.mr.mimeType || 'audio/webm' }))); }
          };
          rec.mr.start(); Sfx.play('pickup');
          btn.classList.add('on'); btn.setAttribute('aria-pressed', 'true');
          rec.t = setInterval(() => { if (!btn.isConnected) { stopRec(); return; } const s = Math.floor((Date.now() - t0) / 1000); tm.textContent = `Recording… ${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')} · tap to stop`; }, 250);
        } catch (e) { FB.show('info', 'The microphone is not available here. You can type your note instead.', { sfx: false }); const t = $('#s1Type'); if (t) t.focus(); }
      }
      function stopRec() { try { if (rec.mr && rec.mr.state === 'recording') rec.mr.stop(); } catch (e) { /* none */ } }
      function mother() { at(5); stopRec(); Replay.set(mother); dots(0);
        Instr.set(LV('fm.reply'));
        S.body.innerHTML = lay(`<div class="photo s1-photo"><img class="bg" src="${IMG}home.webp" alt="Your mother listens to your voice notes at home.">${sayBubble('Mother', 'fm.mother', { l: 44, t: 6, w: 52, tail: 12 })}</div>`, '', 'w55');
        Sfx.play('bubble');
        ask($('#layR'), 'fm', [['Yes. From Tuesday, my shift starts at 8 A.M., not 9 A.M.', 1], ['No. Nothing changed at work this week. It is all the same.', 0, 'fm.w2'], ['Yes. From Tuesday, the tea break is cancelled for everyone.', 0, 'fm.w3']],
          { mood: 'thinking', hint: 'fm.r.hint', onDone: end });
        Voice.play(['fm.mother', 'fm.reply']);
      }
      function end() { at(6); Replay.ready(() => S.restart()); Hint.off(); dots(0); Instr.clear();
        S.body.innerHTML = `<div class="s1-final">${onBoard('board.webp', paper(STORY_NOTICE, { glow: 3, cls: 'big' }), 's1-on-board')}<p class="scene-cap">${LV('fm.end')}</p></div>`;
        Sfx.play('reveal'); Voice.play('fm.end');
        const w = $('#stBody .s1-final');
        afterVoice(() => live() && w.isConnected, () => S.done(), 1600);
      }
    }
  }
];


/* ---------------- the opening of every stage ----------------
   The narrator (Module 3 art: orange safety vest) stands on the left and speaks; the stage's picture sits on the right
   with her words under it. When she finishes, she steps away and the picture zooms to full width; then the stage begins. */
const INTROS = [
  { img: 'board.webp', alt: 'A new notice on the notice board at work.', line: 'intro.1' },
  { img: 'town-station.webp', alt: 'A notice board on a railway platform.', line: 'intro.2' },
  { img: 'people.webp', alt: 'Meena, a student; Raju, a shop worker; and Kiran, a bus driver.', line: 'intro.3' },
  { img: 'divya.webp', alt: 'Divya walks past the notice board.', line: 'intro.4' },
  { img: 'rush.webp', alt: 'Two notices on the board as workers hurry to their shift.', line: 'intro.5' },
  { img: 'society.webp', alt: 'Sushma waves hello next to the society notice board.', line: 'intro.6' },
  { img: 'board.webp', alt: 'The notice board at work.', line: 'intro.7' },
  { img: 'home.webp', alt: 'Your mother at home with her phone.', line: 'intro.8' }
];
const NARR_MOUTH = '';
function introScene(S, I, i, then) {
  S.body.innerHTML = `<div class="scene-wrap nar-on intro"><div class="scene-frame">
      <div class="nar-card" aria-hidden="true"><div class="narr-host s1-narr"><img src="${IMG}narrator.webp" alt="" draggable="false"></div></div>
      <div class="photo${I.contain ? ' contain' : ''}"><img class="bg" src="${IMG}${I.img}" alt="${esc(I.alt)}"></div>
      <p class="intro-say">${LV(I.line)}</p>
    </div></div>`;
  Instr.clear(); Hint.off(); dots(0);
  const live = () => App.cur === i && $('#stBody .scene-wrap.intro');
  // she stands on the bottom edge of the stage: her card runs from the top of the picture down to the bottom of the stage
  const pin = () => {
    const w = $('#stBody .scene-wrap.intro'), f = w && $('.scene-frame', w), c = w && $('.nar-card', w), sv = $('#stageView');
    if (!c || !w.classList.contains('nar-on')) return;
    if (matchMedia('(max-width: 700px)').matches) { c.removeAttribute('style'); return; }
    const fr = f.getBoundingClientRect(), svr = sv.getBoundingClientRect();
    Object.assign(c.style, { position: 'fixed', left: `${fr.left - fr.width * .06}px`, width: `${fr.width * .4}px`, top: `${fr.top}px`, bottom: `${innerHeight - svr.bottom}px`, height: 'auto' });
  };
  requestAnimationFrame(pin); setTimeout(pin, 300); addEventListener('resize', pin);
  // she moves a little while she talks (the picture has no lip-sync)
  const host = $('#stBody .s1-narr');
  const talk = setInterval(() => { if (!live() || !host.isConnected) { clearInterval(talk); return; } host.classList.toggle('talk', voiceBusy()); }, 200);
  Voice.play(I.line);
  // her words under the picture: one sentence at a time, the next one when she starts saying it
  const say = $('#stBody .intro-say');
  let sents = null;
  const sub = setInterval(() => {
    if (!live()) { clearInterval(sub); return; }
    const ws = $$('.kw8', say); if (!ws.length) return;
    if (!sents) { let k = 0; sents = ws.map(w => { const s = k; if (/[.?!]['’”]?$/.test(w.textContent)) k++; return s; }); say.classList.add('one-line'); }
    const on = ws.findIndex(w => w.classList.contains('speaking'));
    const cur = on < 0 ? (say.dataset.s ? +say.dataset.s : 0) : sents[on];
    say.dataset.s = cur;
    ws.forEach((w, k) => w.classList.toggle('off', sents[k] !== cur));
  }, 80);
  let gone = false;
  const grow = fast => {
    if (gone || !live()) return; gone = true;
    const w = $('#stBody .scene-wrap.intro'); w.classList.add('grow'); w.classList.remove('nar-on');   // the picture zooms to full width
    setTimeout(() => { if (live()) { Sfx.play('zoom'); then(); } }, fast ? 700 : 1900);
  };
  whenQuiet(() => grow(), 300);
}

/* ---------------- drag (pointer events, works with touch) ---------------- */
function dragify(el, { tap, drop }) {
  let sx = 0, sy = 0, moved = false, on = false, k = 1;   // k: the zoom the card is drawn at (Fit / big screens), so it stays under the finger
  el.addEventListener('pointerdown', e => {
    if (el.classList.contains('placed') || e.button > 0) return;
    on = true; moved = false; sx = e.clientX; sy = e.clientY; el.setPointerCapture(e.pointerId);
  });
  el.addEventListener('pointermove', e => {
    if (!on) return;
    const dx = e.clientX - sx, dy = e.clientY - sy;
    if (!moved && Math.hypot(dx, dy) > 6) { moved = true; el.classList.add('dragging'); Sfx.play('pickup'); }
    if (moved) { el.style.transform = `translate(${dx / k}px, ${dy / k}px) rotate(${Math.max(-6, Math.min(6, dx / 40))}deg)`; $$('.bin, .sg-target:not(.ok), .s1-drop:not(.ok)').forEach(b => { const r = b.getBoundingClientRect(); b.classList.toggle('over', e.clientX > r.left && e.clientX < r.right && e.clientY > r.top && e.clientY < r.bottom); }); }
  });
  const end = e => {
    if (!on) return; on = false;
    $$('.bin, .sg-target, .s1-drop').forEach(b => b.classList.remove('over'));
    el.classList.remove('dragging'); el.style.transform = '';
    if (!moved) { tap(); return; }
    el.style.pointerEvents = 'none';
    drop(e.clientX, e.clientY);
    el.style.pointerEvents = '';
  };
  el.addEventListener('pointerup', end);
  const reset = () => { if (!on) return; on = false; $$('.bin, .sg-target, .s1-drop').forEach(b => b.classList.remove('over')); el.classList.remove('dragging'); el.style.transform = ''; };
  el.addEventListener('pointercancel', reset);
  el.addEventListener('lostpointercapture', () => setTimeout(reset, 0));   // never left floating
}

/* ---------------- roadmap line (same as the Speech and Text tools) ----------------
   Pick a stage: the line travels to it (a glowing head leads the way) and the dot lights up when it arrives. */
const Roadmap = {
  len: null, full: '', raf: 0,
  draw(instant) {
    const svg = $('#rmLine'), nav = $('#roadmap'); if (!svg || !nav.offsetParent) return;
    if (instant) this.len = null;
    const R = nav.getBoundingClientRect(), T = $('#rmTitle').getBoundingClientRect();
    const zz = parseFloat(getComputedStyle(nav.closest('.home-wrap') || nav).zoom) || 1;   // big screens: the home is zoomed, the drawing is in unzoomed units
    const dots = $$('.rm-dot', nav).map(d => { const r = d.getBoundingClientRect(); return { x: Math.round((r.left + r.width / 2 - R.left) / zz), y: Math.round((r.top + r.height / 2 - R.top) / zz), r: d.offsetWidth / 2 }; });
    if (!dots.length) return;
    const steps = $$('.rm-step', nav);
    let sel = steps.findIndex(li => li.classList.contains('sel')); if (sel < 0) sel = 0;
    const pad = parseFloat(getComputedStyle($('#rmTitle')).paddingLeft) || 0;
    const lx = dots[0].x, x0 = 3, r = 22, g = 5;
    const y0 = Math.round(T.top - R.top + 20), y1 = Math.round(T.bottom - R.top + 24), sx = Math.round(T.left - R.left + pad - 8);
    const bracket = true   // no curve from the title: the line starts at the first stage
      ? `M${lx} ${dots[0].y}`
      : nav.classList.contains('mid')
      ? `M${lx} ${Math.round(T.bottom - R.top + 12)} V${dots[0].y - dots[0].r - g}`   // the line in the middle, from under 'Your 6 stages'
      : `M${sx} ${y0} H${x0 + r} Q${x0} ${y0} ${x0} ${y0 + r} V${y1 - r} Q${x0} ${y1} ${x0 + r} ${y1} H${lx - r} Q${lx} ${y1} ${lx} ${y1 + r} V${dots[0].y - dots[0].r - g}`;
    let full = bracket;
    for (let i = 1; i < dots.length; i++) full += ` V${dots[i].y}`;
    const last = dots[dots.length - 1];
    svg.setAttribute('viewBox', `0 0 ${R.width / zz} ${R.height / zz}`);
    if (!svg.querySelector('.blue')) svg.innerHTML = '<defs><linearGradient id="rmFade" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#d9dce2"/><stop offset="1" stop-color="#d9dce2" stop-opacity="0"/></linearGradient></defs><path class="grey"/><path class="tail" stroke="url(#rmFade)"/><path class="blue"/><circle class="head" r="6"/>';
    const blue = svg.querySelector('.blue'), head = svg.querySelector('.head');
    svg.querySelector('.grey').setAttribute('d', full);
    svg.querySelector('.tail').setAttribute('d', `M${lx} ${last.y} V${last.y + 70}`);
    blue.setAttribute('d', full);
    const probe = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    probe.setAttribute('d', bracket + dots.slice(1, sel + 1).map(d => ` V${d.y}`).join('') + (sel === 0 ? ` V${dots[0].y}` : '')); svg.appendChild(probe);
    const total = blue.getTotalLength(), target = probe.getTotalLength(); probe.remove();
    blue.style.strokeDasharray = `${total} ${total}`;
    // Swiftee rides the line instead of a dot: flapping while it travels, blinking when it lands
    let bird = $('.rm-swiftee', nav);
    if (!bird) { bird = document.createElement('div'); bird.className = 'rm-swiftee'; bird.setAttribute('aria-hidden', 'true'); nav.appendChild(bird); }
    const set = len => { blue.style.strokeDashoffset = total - len; const p = blue.getPointAtLength(len); head.setAttribute('cx', p.x); head.setAttribute('cy', p.y); bird.style.transform = `translate(${p.x}px, ${p.y}px)`; };
    const arrive = () => { steps.forEach((li, i) => li.classList.toggle('lit', i === sel)); head.classList.remove('on'); Swiftee.mount(bird, 'blinking'); };
    cancelAnimationFrame(this.raf);
    const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (this.len === null || this.full !== full || reduced || Math.abs(target - this.len) < 1) { this.len = target; this.full = full; set(target); arrive(); return; }
    const from = this.len, dist = Math.abs(target - from), dur = Math.min(950, Math.max(420, dist * 2.6)), t0 = performance.now();
    const ease = t => t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
    steps.forEach(li => li.classList.remove('lit'));
    head.classList.add('on'); Swiftee.mount(bird, 'flapping');
    const tick = now => {
      const k = Math.min(1, (now - t0) / dur), cur = from + (target - from) * ease(k);
      this.len = cur; set(cur);
      if (k < 1) this.raf = requestAnimationFrame(tick); else arrive();
    };
    this.raf = requestAnimationFrame(tick);
  }
};


/* ---------------- fit: every stage screen fits the window (nothing cut at the bottom) ----------------
   If a screen's content is taller than the space (small window, long text), it is scaled down a little
   (never below 70%) until nothing is clipped. Runs after every screen change and on resize. */
/* Big screens: everything grows with the screen (1280×720 is the design size), up to 1.6×. Sets --uz for the CSS. */
const UZ = {
  get() { const z = Math.min(innerWidth / 1280, innerHeight / 720); return z < 1.08 ? 1 : Math.min(1.6, Math.round(z * 100) / 100); },
  set() { const z = this.get(); document.documentElement.style.setProperty('--uz', z); document.body.classList.toggle('uz', z > 1); }
};
UZ.set(); addEventListener('resize', () => { UZ.set(); try { FB.align(); } catch (e) { /* not ready */ } });
/* One gap everywhere (20px, growing on big screens): from the stage title row (its buttons and title, not the taller
   timer arc) to the instruction panel, from the panel to the content, and from the title row to the content when there
   is no panel. The title row's own height changes with the screen, so its bottom margin is measured, not fixed. */
const Space = {
  GAP: 20,
  fix() {
    const head = $('.stage-head'); if (!head || $('#stageView').hidden) return;
    const uz = UZ.get(), g = this.GAP * uz;
    const vis = Math.max(...['#backBtn', '#stName', '#pauseBtn', '#speakBtn'].map(sel => { const e = $(sel); return e && e.getClientRects().length ? e.getBoundingClientRect().bottom : 0; }));
    if (!vis) return;
    head.style.setProperty('margin-bottom', `${((vis + g - head.getBoundingClientRect().bottom) / uz).toFixed(2)}px`, 'important');
  }
};
const Fit = {
  raf: 0,
  clipped(root) {
    const host = $('#stBody');
    if (host.scrollHeight > host.clientHeight + 2) return true;
    if (root.scrollHeight > root.clientHeight + 2) return true;   // the screen itself runs past the bottom
    // content centred in the stage can also spill out at the top (over the title) — scrollHeight does not see that
    const hr = host.getBoundingClientRect();
    for (const k of host.children) for (const el of [k, ...k.children]) {
      const r = el.getBoundingClientRect();
      if (r.height && (r.top < hr.top - 2 || r.bottom > hr.bottom + 2)) return true;
    }
    for (const el of root.querySelectorAll('*')) {
      const cs = getComputedStyle(el);
      if (cs.display === 'none' || el.tagName === 'TEXTAREA' || el.classList.contains('sr-only') || el.closest('.photo, .nar-card, .kw-scene, .passage, .gloss')) continue;   // a picture crops its own contents on purpose; the passage and glossary scroll
      if ((cs.overflowY !== 'visible' || cs.overflowX === 'hidden') && el.scrollHeight > el.clientHeight + 2) return true;
    }
    return false;
  },
  run() {
    const host = $('#stBody'); if (!host || $('#stageView').hidden) return;
    if (matchMedia('(max-width: 700px)').matches) { [...host.children].forEach(k => { k.style.zoom = ''; }); return; }
    Space.fix();
    host.style.setProperty('--bodyH', `${host.clientHeight}px`);
    const kids = [...host.children]; if (!kids.length) return;
    // big screens (full screen on a monitor): start larger, then shrink only if something gets cut
    // (the Segment 5 picture screens size themselves to the screen already, so they start at their own size)
    let z = kids.some(k => k.matches('.scene-wrap.s5')) ? 1 : UZ.get();
    kids.forEach(k => { k.style.zoom = z === 1 ? '' : z; });
    while (this.clipped(host) && z > 0.62) { z = Math.round((z - 0.04) * 100) / 100; kids.forEach(k => { k.style.zoom = z; }); }
  },
  later() { cancelAnimationFrame(this.raf); this.raf = requestAnimationFrame(() => requestAnimationFrame(() => this.run())); }
};
new MutationObserver(() => Fit.later()).observe(document.getElementById('stBody'), { childList: true, subtree: true });
addEventListener('resize', () => Fit.later());
document.fonts && document.fonts.ready.then(() => Fit.later());

/* ---------------- app shell ---------------- */
const App = {
  cur: -1,
  // one by one: a stage opens when the one before it is done (?review opens all of them, for checking)
  // LOCK_STAGES = true: a stage opens only when the one before it is done (?review always opens all)
  unlocked(i) { return !LOCK_STAGES || REVIEW || i === 0 || Store.isDone(i - 1); },
  sel: null,
  renderPath() {
    const done = STAGES.filter((_, i) => Store.isDone(i)).length;
    $('#topProg em').textContent = `${done} of ${STAGES.length} done`;
    $('#segBars').innerHTML = STAGES.map((_, i) => `<i class="${Store.isDone(i) ? 'on' : ''}"></i>`).join('');
    const nextI = STAGES.findIndex((_, i) => !Store.isDone(i));
    if (this.sel === null) this.sel = nextI < 0 ? 0 : nextI;
    $('#rmSteps').innerHTML = STAGES.map((s, i) => {
      const st = Store.isDone(i) ? 'done' : this.unlocked(i) ? 'open' : 'locked';
      return `<li class="rm-step ${st}" style="--i:${i}"><button type="button" data-pick="${i}">
        <span class="rm-num">${i + 1}</span><span class="rm-dot"></span>
        <span class="rm-txt"><b>${s.name}</b><small>${s.kind} · ${s.time}${i === nextI ? ' · <span class="rm-here">Up next</span>' : st === 'locked' ? ' · Locked' : ''}</small></span>
      </button></li>`;
    }).join('');
    Roadmap.len = null;
    $$('.jump-select').forEach(sel => Jump.fill(sel));   // locked stages can't be jumped to
    this.pick(this.sel, true);
  },
  pick(i, instant) {
    this.sel = i;
    $$('#rmSteps .rm-step').forEach((li, k) => { li.classList.toggle('sel', k === i); li.firstElementChild.setAttribute('aria-pressed', String(k === i)); });
    this.overview(i);
    requestAnimationFrame(() => Roadmap.draw(instant));
  },
  overview(i) {
    const s = STAGES[i], done = Store.isDone(i), open = this.unlocked(i);
    const nextI = STAGES.findIndex((_, k) => !Store.isDone(k));
    const pill = done ? '<span class="ov-pill done">Done</span>' : !open ? '<span class="ov-pill">Locked</span>' : i === nextI ? '<span class="ov-pill next">Up next</span>' : '<span class="ov-pill">New</span>';
    const box = $('#overview');
    box.style.setProperty('--c', s.color);
    box.innerHTML = `<div class="ov-in">
      <div class="ov-main">
        <h3 class="ov-title">${s.name}</h3>
        <div class="ov-body"><p class="ov-short">${s.blurb}</p>
          <div class="ov-chips">${s.chips.map(c => `<span>${c}</span>`).join('')}</div></div>
        <div class="ov-act"><div class="ov-stats">${s.stats.map(([v, l]) => `<div><b>${v}</b><span>${l}</span></div>`).join('')}</div>
        <div class="ov-foot">${open ? `<button class="ov-go" type="button" id="ovGo">${done ? 'Play again' : 'Start'}</button>` : `<p class="ov-lock">${NOTO('lock')}<span>Finish <b>${STAGES[i - 1].name}</b> first.</span></p>`}</div></div>
      </div>
      <div class="ov-art" aria-hidden="true"><i class="ov-ring r1"></i><i class="ov-ring r2"></i><span class="ov-ico"><img src="${IMG}${s.icon}" alt=""></span></div>
    </div>`;
    const go = $('#ovGo'); if (go) go.onclick = () => { Sfx.play('tap'); this.open(i); };
  },
  home() {
    Clock.hide(); Voice.stop(); Cap.hideNow(); FB.hide(); Modal.close(); Instr.clear();
    if (this.sel !== null && Store.isDone(this.sel)) this.sel = null;
    this.cur = -1; $('#stageView').hidden = true; document.body.classList.remove('in-stage'); $('#pathView').hidden = false;
    this.renderPath(); window.scrollTo(0, 0);
  },
  open(i, part = 0) {
    this.sel = i;
    this.cur = i; Voice.stop(); FB.hide(); Modal.close(); Voice.last = [];
    $$('.break').forEach(b => b.remove()); Clock.hide();
    $('#pathView').hidden = true; $('#stageView').hidden = false; document.body.classList.add('in-stage');
    const s = STAGES[i];
    $('#stName').textContent = s.short || s.name;
    $('#stIcon').src = IMG + s.icon;
    const body = $('#stBody'); body.innerHTML = ''; body.className = `stage-body s${i + 1}`;
    Replay.set(() => this.open(i)); Hint.off(); Instr.clear();
    this.S = { body, part, restart: () => this.open(i), done: () => this.finish(i) };
    this.part = part; if (window.S5Nav) S5Nav.sync();
    Jump.sync(i, part);
    if (!part && INTROS[i]) introScene(this.S, INTROS[i], i, () => s.run(this.S));
    else s.run(this.S);
    window.scrollTo(0, 0);
  },
  finish(i) {
    Clock.hide(); Store.done(i); FB.hide();
    // Tell the platform only when every stage is done (stages can be played in any order)
    const allDone = STAGES.every((_, k) => Store.isDone(k));
    if (allDone) { try { if (window.SAA && !App.completed) { App.completed = true; SAA.complete(); } } catch (e) { /* not in the player */ } }
    if (i === STAGES.length - 1) { Sfx.play('complete'); this.home(); return; }   // the end card already said what comes next
    Sfx.play('complete');
    Modal.open({
      title: 'Stage done!', text: `${STAGES[i].name} · Next: ${STAGES[i + 1].name}`, swiftee: 'celebrating',
      buttons: []
    });
    const nx = i + 1; setTimeout(() => { if (!$('#modal').hidden && App.cur === i) { Modal.close(); this.open(nx); } }, 2600);
  }
};

/* ---------------- wire up ---------------- */
// the Hint button (Swiftee) lives in the bottom feedback bar, not in the header
{ const hb = $('#hintBtn'), fb = $('#fb'); if (hb && fb) { fb.appendChild(hb); const sw = $('.hint-sw', hb); if (sw) { sw.classList.add('fb-sw'); sw.title = 'Get a hint'; sw.setAttribute('role', 'button'); sw.tabIndex = 0; sw.onclick = () => Hint.show(); sw.onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); Hint.show(); } }; fb.appendChild(sw); } } }   // no Hint button: tap Swiftee (left of the message) for the hint
$('#backBtn').onclick = () => App.home();   // (hidden: the top bar has Back)
$('#speakBtn').onclick = () => Voice.replay();
$('#hintBtn').onclick = () => Hint.show();
/* ---------------- Jump to: a native drop-down with every stage and its parts ---------------- */
const JUMP_PARTS = [
  ['Opening scene', 'Story card', 'Warm-up', 'Divya speaks', 'Question 1 · What changed', 'Question 2 · Does it affect you', 'Question 3 · Your start time', 'End of the stage'],
  ['Opening scene', 'Start card', 'Notice 1 · Shop', 'Notice 2 · Clinic', 'Notice 3 · College', 'Notice 4 · Bank', 'Notice 5 · Post office', 'Notice 6 · Railway station', 'Skimming'],
  ['Opening scene', 'Meet the people', 'Notice 1 · Library', 'Notice 2 · Bus 12', 'Notice 3 · Market', 'End of the stage'],
  ['Opening scene', 'Step 1 · Skim it', 'Scanning recap', 'Step 2 · Key words', 'Step 3 · Read that line', 'Practice 1 · Bank', 'Practice 2 · Post office', 'Question 1', 'Question 2', 'End of the stage'],
  ['Opening scene', 'Question 1 · Which notice', 'Question 2 · Why', 'Question 3 · When the shift ends', 'End of the stage'],
  ['Opening scene', 'Chat with Sushma', 'Swipe the notices', 'Last question', 'End of the stage'],
  ['Opening scene', 'The rule', 'Watch out', 'Question 1', 'Question 2', 'End of the stage'],
  ['Opening scene', 'Start card', 'Notice 1 · Society meeting', 'Notice 2 · Power cut', 'Notice 3 · Prayer meeting', 'Reply to your mother', 'On to Segment 2']
];
const Jump = {
  fill(sel) {
    sel.innerHTML = '<option value="" disabled selected>Jump to…</option>' + STAGES.map((st, i) =>
      `<optgroup label="${i + 1}. ${esc(st.name)}${App.unlocked(i) ? '' : ' (locked)'}" ${App.unlocked(i) ? '' : 'disabled'}>${JUMP_PARTS[i].map((p, k) => `<option value="${i}:${k}">${esc(p)}</option>`).join('')}</optgroup>`).join('');
  },
  sync() { /* the menu is an icon now: nothing to show */ },
  go(v) { if (!v) return; const [i, k] = v.split(':').map(Number); if (!App.unlocked(i)) return; Sfx.play('whoosh'); App.open(i, k); }
};
$$('.jump-select').forEach(sel => { Jump.fill(sel); sel.onchange = () => { const v = sel.value; sel.value = ''; Jump.go(v); }; });   // reset, so any part can be picked again


/* ---------------- screen animations ----------------
   1. Opening a stage (or going back to the roadmap): glass stripes sweep across, the stage name shows through
      them, and the stripes sweep away to show the new screen.
   2. Every new screen inside a stage: its cards, boards and options rise in one after another. */
const Motion = {
  reduce: matchMedia('(prefers-reduced-motion: reduce)').matches || /[?&]noanim\b/.test(location.search),   // ?noanim: no screen wipes (for checking screens)
  busy: false,
  // the black screen from the Speech and Text tools: black grows in a circle from where you tapped,
  // the stage's name shows, then the black lifts away upwards
  tapX: innerWidth / 2, tapY: innerHeight / 2,
  async stripes(label, title, swap) {
    if (this.reduce || this.busy) { swap(); return; }
    this.busy = true;
    const wait = ms => new Promise(r => setTimeout(r, ms));
    const x = this.tapX, y = this.tapY;
    const el = document.createElement('div');
    el.className = 'sc-cover'; el.setAttribute('aria-hidden', 'true');
    el.innerHTML = `<div class="sc-in"><p class="sc-k">${esc(label)}</p><p class="sc-t">${esc(title)}</p></div>`;
    document.body.appendChild(el);
    const far = Math.ceil(Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y))) + 24;
    const inner = el.firstElementChild; inner.style.opacity = 0;
    Sfx.play('whoosh');
    await el.animate([{ clipPath: `circle(24px at ${x}px ${y}px)` }, { clipPath: `circle(${far}px at ${x}px ${y}px)` }],
      { duration: 550, easing: 'cubic-bezier(.7,0,.84,0)', fill: 'forwards' }).finished.catch(() => {});
    inner.animate([{ opacity: 0, transform: 'translateY(26px)' }, { opacity: 1, transform: 'none' }], { duration: 450, easing: 'cubic-bezier(.2,.8,.2,1)', fill: 'forwards' });
    try { swap(); } catch (e) { console.error(e); }
    await wait(1300);
    inner.animate([{ opacity: 1 }, { opacity: 0, transform: 'translateY(-28px)' }], { duration: 300, easing: 'ease-in', fill: 'forwards' });
    await el.animate([{ clipPath: 'inset(0 0 0 0)' }, { clipPath: 'inset(0 0 100% 0)' }], { duration: 650, delay: 60, easing: 'cubic-bezier(.7,0,.25,1)', fill: 'forwards' }).finished.catch(() => {});
    el.remove(); this.busy = false;
    if (Voice.pending) { const [ids, keep] = Voice.pending; Voice.pending = null; Voice.play(ids, keep); }   // the held voice starts now
  },
  // the parts of a screen that rise in, in reading order
  BLOCK: '.two-col > div, .center-card .popcard, .scene-wrap:not(.s5) > .photo, .qflow > .q-card, .swipe > *, .plan-wrap > *, .col-task > *, .choice .opts .opt, .steps li, .pw-grid .pw, #checks .choice > .task',
  rise(els) {
    if (this.reduce) return;
    els = [...new Set(els)].filter(e => e.isConnected && e.getClientRects().length).slice(0, 16);
    els.forEach((e, k) => e.animate([{ opacity: 0, scale: '.96', filter: 'blur(4px)' }, { opacity: 1, scale: '1', filter: 'blur(0)' }],
      { duration: 700, delay: 80 + k * 70, easing: 'cubic-bezier(.28,.11,.32,1)', fill: 'backwards' }));
  },
  watch(root, sel) {
    new MutationObserver(ms => {
      const els = [];
      ms.forEach(m => m.addedNodes.forEach(n => { if (n.nodeType !== 1) return; if (n.matches(sel)) els.push(n); els.push(...n.querySelectorAll(sel)); }));
      if (els.length) this.rise(els);
    }).observe(root, { childList: true, subtree: true });
  }
};
document.addEventListener('pointerdown', e => { Motion.tapX = e.clientX; Motion.tapY = e.clientY; }, true);
Motion.watch($('#stBody'), Motion.BLOCK);
// story scenes: the picture shows first; the pop-up comes in 1 second after the picture is on screen (after any stage transition)
new MutationObserver(() => {
  const pop = $('#stBody .scene-pop:not(.wait)'); if (!pop) return;
  pop.classList.add('wait');
  const go = () => { if (!pop.isConnected) return; if (Motion.busy) { setTimeout(go, 120); return; } setTimeout(() => pop.isConnected && pop.classList.add('show'), 1000); };
  go();
}).observe($('#stBody'), { childList: true, subtree: true });
// story scenes fill the screen: mark the page while one is showing
new MutationObserver(() => document.body.classList.toggle('scene-full', !!$('#stBody .scene-wrap') && !$('#stageView').hidden)).observe($('#stBody'), { childList: true });
new MutationObserver(() => document.body.classList.toggle('scene-full', !!$('#stBody .scene-wrap') && !$('#stageView').hidden)).observe($('#stageView'), { attributes: true, attributeFilter: ['hidden'] });
Motion.watch($('#overview'), '.ov-title, .ov-body, .ov-stats > div, .ov-foot, .ov-art');
// stage name stripes when a stage opens (not when the same stage restarts) and on the way back to the roadmap
App._open = App.open; App._home = App.home;
App.open = function (i, part = 0) {
  const fresh = this.cur !== i || $('#stageView').hidden;
  if (!fresh) return this._open(i, part);
  Motion.stripes(`Stage ${i + 1} of ${STAGES.length} · ${STAGES[i].kind}`, STAGES[i].name, () => this._open(i, part));
};
App.home = function () {
  if (this.cur < 0) return this._home();
  Clock.hide(); Voice.stop();
  Motion.stripes('Segment 1', 'The New Notice', () => this._home());
};

/* Pause: stops the timer and the voice until the learner resumes */
const pauseStage = () => {
  if (App.cur < 0 || !$('#modal').hidden) return;
  Clock.pause(); Voice.stop(); Sfx.play('tap');
  Modal.open({ title: 'Paused', text: 'Take a break. The timer is stopped.', pauseIcon: true,
    buttons: [{ label: 'Back to the roadmap', kind: 'ghost', go: () => App.home() }, { label: 'Resume', go: () => { Clock.resume(); Voice.replay(); } }] });
};
$('#pauseBtn').onclick = () => (Replay.mode === 'replay' ? Replay.run() : pauseStage());
document.addEventListener('keydown', e => { if ((e.key === 'p' || e.key === 'P') && !e.target.closest('input, textarea') && Replay.mode === 'pause') pauseStage(); });
document.addEventListener('click', e => {
  const go = e.target.closest('[data-open]'); if (go && !App.unlocked(+go.dataset.open)) return; if (go) { e.stopPropagation(); Sfx.play('tap'); App.open(+go.dataset.open); return; }
  const b = e.target.closest('[data-pick]'); if (!b) return;
  const i = +b.dataset.pick;
  if (!App.unlocked(i)) { const li = b.closest('.rm-step'); if (li) wobble(li); return; }   // locked: play the stages one by one
  if (i === App.sel && e.detail > 1 && App.unlocked(i)) { App.open(i); return; }
  if (i !== App.sel) { Sfx.play('tap'); App.pick(i); if (innerWidth < 900) $('#overview').scrollIntoView({ behavior: 'smooth', block: 'start' }); }
});
document.addEventListener('keydown', e => {
  if ($('#pathView').hidden || !$('#modal').hidden || e.target.closest('input, textarea')) return;
  const i = App.sel;
  if (['ArrowDown', 'ArrowRight'].includes(e.key) && i < STAGES.length - 1 && App.unlocked(i + 1)) { e.preventDefault(); App.pick(i + 1); }
  if (['ArrowUp', 'ArrowLeft'].includes(e.key) && i > 0) { e.preventDefault(); App.pick(i - 1); }
  if (e.key === 'Enter' && !e.target.closest('button') && App.unlocked(i)) { e.preventDefault(); App.open(i); }
});
addEventListener('resize', () => requestAnimationFrame(() => Roadmap.draw(true)));
document.addEventListener('keydown', e => { if (false && App.cur === 4 && App.S && App.S.keys && $('#modal').hidden && !$('.break') && !e.target.closest('input, textarea')) App.S.keys(e); });
document.addEventListener('keydown', e => { if (e.key === 'Escape' && !$('#modal').hidden && $('#modalTitle').textContent === 'Start over?') Modal.close(); });
document.addEventListener('visibilitychange', () => { if (document.hidden) Clock.pause(); else if ($('#modal').hidden) Clock.resume(); });
App.renderPath();
if (window.SAA) SAA.onContext(ctx => { if (ctx && ctx.state && Array.isArray(ctx.state.done)) { Store.data = { done: ctx.state.done.slice() }; App.sel = null; if (App.cur < 0) App.renderPath(); } });
const m = location.hash.match(/^#stage(\d)(?:\.(\d+))?$/); if (m && STAGES[m[1] - 1] && App.unlocked(m[1] - 1)) App.open(m[1] - 1, +(m[2] || 0));

/* ---------------- full screen ---------------- */
{
  const root = document.documentElement;
  const on = () => !!(document.fullscreenElement || document.webkitFullscreenElement);
  const can = !!(root.requestFullscreen || root.webkitRequestFullscreen) && (document.fullscreenEnabled || document.webkitFullscreenEnabled);
  const sync = () => {
    document.body.classList.toggle('is-fs', on());
    $$('.fs-btn').forEach(b => { b.title = b.ariaLabel = on() ? 'Exit full screen' : 'Full screen'; });
  };
  $$('.fs-btn').forEach(b => {
    if (!can) { b.hidden = true; return; }   // e.g. inside a frame that does not allow it
    b.onclick = () => {
      Sfx.play('tap');
      if (on()) (document.exitFullscreen || document.webkitExitFullscreen).call(document);
      else (root.requestFullscreen || root.webkitRequestFullscreen).call(root);
    };
  });
  document.addEventListener('fullscreenchange', sync); document.addEventListener('webkitfullscreenchange', sync); sync();
}

/* ---------------- sound on / off (bottom left, above the jump menu) ----------------
   Mutes the voice and the sound effects; everything still runs at the same pace (the words still light up in time).
   With the loudness meter on (the narrator's lip-sync), the voice is silenced after the meter, so her mouth still moves. */
const Sound = {
  muted: (() => { try { return localStorage.getItem('m3s1.muted') === '1'; } catch (e) { return false; } })(),
  apply() {
    const lv = window.NarrLevel, a = Voice.audio;
    if (lv && lv.ok && lv.gain) { lv.gain.gain.value = this.muted ? 0 : 1; a.muted = false; } else a.muted = this.muted;
    const b = $('#muteBtn');
    if (b) { b.classList.toggle('off', this.muted); b.setAttribute('aria-pressed', String(this.muted)); b.title = b.ariaLabel = this.muted ? 'Sound off · tap to turn it on' : 'Sound on · tap to turn it off'; }
  },
  toggle() {
    this.muted = !this.muted;
    try { localStorage.setItem('m3s1.muted', this.muted ? '1' : '0'); } catch (e) { /* private window */ }
    try { if (this.muted && window.speechSynthesis && speechSynthesis.speaking) speechSynthesis.cancel(); } catch (e) { /* none */ }
    this.apply(); Sfx.play('tap');
  }
};
window.S5Sound = Sound;
{ const b = $('#muteBtn'); if (b) b.onclick = () => Sound.toggle(); Sound.apply(); }

/* ---------------- previous / next part (bottom right, inside a stage) ----------------
   Steps through the parts of the stage (the same parts as the jump menu); past the last part it opens the next stage,
   before the first part the last part of the stage before. */
const SceneNav = {
  pos(d) {
    let i = App.cur, k = (App.part || 0) + d;
    if (i < 0) return null;
    if (k < 0) { i--; if (i < 0) return null; k = JUMP_PARTS[i].length - 1; }
    else if (k >= JUMP_PARTS[i].length) { i++; k = 0; if (i >= STAGES.length) return null; }
    return App.unlocked(i) ? [i, k] : null;
  },
  go(d) { const t = this.pos(d); if (!t) return; Sfx.play('tap'); GlossPop.close(); App.open(t[0], t[1]); },
  sync() {
    const pv = $('#prevPart'), nx = $('#nextPart'); if (!pv || !nx || typeof App === 'undefined') return;
    const a = this.pos(-1), b = this.pos(1), name = t => t ? `${STAGES[t[0]].name} · ${JUMP_PARTS[t[0]][t[1]]}` : '';
    pv.disabled = !a; nx.disabled = !b;
    pv.title = pv.ariaLabel = a ? `Back: ${name(a)}` : 'This is the first part';
    nx.title = nx.ariaLabel = b ? `Next: ${name(b)}` : 'This is the last part';
  }
};
window.S5Nav = SceneNav;
{ const pv = $('#prevPart'), nx = $('#nextPart'); if (pv) pv.onclick = () => SceneNav.go(-1); if (nx) nx.onclick = () => SceneNav.go(1); SceneNav.sync(); }
