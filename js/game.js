/* ============================================================
   Angelox · gameplay engine (2K / 4K selectable lanes, canvas)
   ============================================================ */
(function (w) {
  'use strict';
  var A = w.AX;

  var PERFECT = 0.05, GREAT = 0.10, GOOD = 0.16;
  // 判定保护：按在判定窗外、但又比下一个音早不了太多的那一次按键会被记住，
  // 即使马上松手，音符到线时照样接住记 GOOD（连击不断）。只对点击音符生效。
  var PROTECT = 0.30;
  var UNIT_VALUE = { 0: 1, 1: 0.7, 2: 0.35, 3: 0 };

  /* ---------------- 打击音效 ---------------- */
  // 直接用 Phira 默认资源包里的两声采样：click（点击音符）+ drag（长键）。
  // 用 WebAudio 预解码播放，双押同时响也不会互相打断、延迟也低；
  // 万一 file:// 下取不到文件（浏览器安全策略），自动退回 <audio> 播放。
  var SFX_SRC = { click: 'assets/sfx/click.ogg', drag: 'assets/sfx/drag.ogg' };
  var SFX_GAIN = { click: 0.34, drag: 0.62 };   // 采样本身已经录得很满，先压下来
  var SFX_HOLD_GAIN = 0.34;                      // 长键中段持续 drag 的音量（铺底，别压过曲子）
  // 单次打击用哪一声：点击音符是 click；长键整体（头、尾、中段）都是 drag
  var SFX_BY_TYPE = { 0: 'click', 1: 'drag' };
  var SFX_LOAD = ['click', 'drag'];

  function HitSfx() {
    this.ctx = null;
    this.out = null;
    this.master = null;
    this.vol = 0.8;
    this.on = true;
    this.buf = { click: null, drag: null };
    this.el = { click: [], drag: [] };
    this._dragLoop = null;       // 长键用：把 drag 采样重建成的无缝循环缓冲
    this._loading = false;
    this._noCtx = false;
  }

  HitSfx.prototype._ensure = function () {
    if (this.ctx) return this.ctx;
    if (this._noCtx) return null;
    var AC = w.AudioContext || w.webkitAudioContext;
    if (!AC) { this._noCtx = true; return null; }
    try { this.ctx = new AC(); } catch (e) { this._noCtx = true; return null; }
    var c = this.ctx;
    // 多声叠在一起时压一下，双押/连打不爆音
    var comp = c.createDynamicsCompressor();
    comp.threshold.value = -10; comp.knee.value = 8; comp.ratio.value = 4;
    comp.attack.value = 0.002; comp.release.value = 0.08;
    var g = c.createGain();
    g.gain.value = this.vol;
    comp.connect(g); g.connect(c.destination);
    this.master = g; this.out = comp;
    return c;
  };

  HitSfx.prototype.setVolume = function (v) {
    this.vol = Math.max(0, Math.min(1, v == null ? 0.8 : v));
    if (this.master) this.master.gain.value = this.vol;
    var self = this;
    ['click', 'drag'].forEach(function (k) {
      self.el[k].forEach(function (a) {
        a.volume = Math.max(0, Math.min(1, self.vol * SFX_GAIN[k] * 1.6));
      });
    });
  };

  // 取采样：优先 fetch + decodeAudioData，拿不到就用 <audio> 兜底
  HitSfx.prototype._load = function () {
    if (this._loading) return;
    this._loading = true;
    var c = this.ctx, self = this;
    if (!c) { this._loadElements(); return; }
    SFX_LOAD.forEach(function (k) {
      var p;
      try {
        p = w.fetch(SFX_SRC[k]).then(function (r) {
          if (!r.ok) throw new Error('http ' + r.status);
          return r.arrayBuffer();
        }).then(function (ab) {
          return new Promise(function (res, rej) { c.decodeAudioData(ab, res, rej); });
        }).then(function (b) { self.buf[k] = b; });
      } catch (e) { p = Promise.reject(e); }
      p.catch(function () { self._loadElements(k); });
    });
  };

  HitSfx.prototype._loadElements = function (only) {
    var self = this;
    if (!w.Audio) { this.on = false; return; }      // 连 <audio> 都没有就别硬撑
    (only ? [only] : SFX_LOAD).forEach(function (k) {
      if (self.el[k].length || self.buf[k]) return;
      for (var i = 0; i < 4; i++) {                 // 小池子，连打不互相掐断
        try {
          var a = new w.Audio(SFX_SRC[k]);
          a.preload = 'auto';
          a.volume = Math.max(0, Math.min(1, self.vol * SFX_GAIN[k] * 1.6));
          self.el[k].push(a);
        } catch (e) { return; }
      }
    });
  };

  // 必须在用户手势里调用：手机 WebView 的 AudioContext 不给手势就一直是 suspended
  HitSfx.prototype.resume = function () {
    var c = this._ensure();
    if (!this._loading) this._load();
    if (c && c.state === 'suspended') { try { c.resume(); } catch (e) {} }
  };

  HitSfx.prototype.play = function (val, type) {
    var loud = val === 0 ? 1 : val === 1 ? 0.85 : 0.7;   // 判得越好越响一点
    this._playName(SFX_BY_TYPE[type] || 'click', loud);
  };

  HitSfx.prototype._playName = function (name, loud) {
    if (!this.on) return;
    var c = this._ensure();
    var b = this.buf[name];
    if (c && b && c.state === 'running') {
      var g = c.createGain();
      g.gain.value = loud * SFX_GAIN[name];
      var s = c.createBufferSource();
      s.buffer = b;
      s.connect(g); g.connect(this.out);
      s.start(c.currentTime + 0.001);
      return;
    }
    var pool = this.el[name];
    for (var i = 0; i < pool.length; i++) {
      var a = pool[i];
      if (a.paused || a.ended || a.currentTime > 0) {
        try {
          a.currentTime = 0;
          a.volume = Math.max(0, Math.min(1, this.vol * SFX_GAIN[name] * 1.6 * loud));
          var p = a.play();
          if (p && p.catch) p.catch(function () {});
          return;
        } catch (e) {}
      }
    }
  };

  // 长键中段要用「持续不断」的 drag：drag.ogg 本身只是一下刮擦（约 0.24s 有声、
  // 后面 1.3s 是静音），直接 loop 会变成一下一下的脉冲。所以这里把采样重建一遍：
  // 截出有声段 -> 拉平包络 -> 首尾 30ms 等功率交叉淡化，得到的缓冲可以无缝循环。
  var DRAG_LOOP_MAX = 0.24;      // 只取采样里最结实的那一段（秒）
  var DRAG_LOOP_FADE = 0.03;     // 首尾交叉淡化长度（秒）

  function buildDragLoop(c, buf) {
    var sr = buf.sampleRate;
    var nch = buf.numberOfChannels;
    var src = [], ch, i, k;
    for (ch = 0; ch < nch; ch++) src.push(buf.getChannelData(ch));
    var head = src[0], n = buf.length;

    // 1. 有声段：峰值 0.5% 以下当尾巴静音切掉，再多留 60ms
    var peak = 0, v;
    for (i = 0; i < n; i++) { v = head[i] < 0 ? -head[i] : head[i]; if (v > peak) peak = v; }
    var thr = peak * 0.005, end = n;
    while (end > 1 && ((head[end - 1] < 0 ? -head[end - 1] : head[end - 1]) < thr)) end--;
    var len = Math.min(n, Math.floor(Math.min(end / sr + 0.06, DRAG_LOOP_MAX) * sr));
    var fade = Math.min(Math.floor(DRAG_LOOP_FADE * sr), Math.floor(len / 3));
    var outLen = len - fade;
    if (outLen < sr * 0.05) return buf;            // 采样太短，宁可原样放

    // 2. 拉平包络：21ms 一窗算 RMS，往起音那一下的响度上拉，免得循环里一鼓一鼓
    var win = Math.max(64, Math.floor(sr * 0.021));
    var wins = Math.max(1, Math.floor(len / win));
    var rms = [], gain = [], target = 0;
    for (i = 0; i < wins; i++) {
      var sum = 0;
      for (k = i * win; k < (i + 1) * win && k < len; k++) { var s0 = head[k]; sum += s0 * s0; }
      rms.push(Math.sqrt(sum / win) + 1e-9);
      if (i < 3) target = Math.max(target, rms[i]);
    }
    for (i = 0; i < wins; i++) {
      var g = Math.max(0.6, Math.min(3, target / rms[i]));
      gain.push(i === 0 ? g : gain[i - 1] + (g - gain[i - 1]) * 0.6);
    }

    // 3. 写循环缓冲：按窗套增益 + 尾部 fade 段与头部等功率交叉淡化
    var out = c.createBuffer(nch, outLen, sr);
    for (ch = 0; ch < nch; ch++) {
      var s = src[ch], d = out.getChannelData(ch);
      for (i = 0; i < outLen; i++) {
        var g1 = gain[Math.min(wins - 1, Math.floor(i / win))];
        if (i < fade) {
          var w = i / fade;
          var j = i + outLen;
          var g2 = gain[Math.min(wins - 1, Math.floor(j / win))];
          d[i] = s[i] * Math.sin(w * Math.PI / 2) * g1 + s[j] * Math.cos(w * Math.PI / 2) * g2;
        } else {
          d[i] = s[i] * g1;
        }
      }
    }
    return out;
  }

  // 长键中段：铺一条一直响的 drag，返回句柄，松手/到尾巴时淡出
  HitSfx.prototype.startDrag = function (fade) {
    if (!this.on) return null;
    var c = this._ensure();
    var b = this.buf.drag;
    if (!c || !b || c.state !== 'running') { this._playName('drag', 0.9); return null; }
    if (!this._dragLoop) {
      try { this._dragLoop = buildDragLoop(c, b); } catch (e) { this._dragLoop = b; }
    }
    var t0 = c.currentTime + 0.001;
    var g = c.createGain();
    var s = c.createBufferSource();
    s.buffer = this._dragLoop;
    s.loop = true;                               // 持续不断：整条长键都响
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(SFX_HOLD_GAIN, t0 + (fade || 0.06));
    s.connect(g); g.connect(this.out);
    s.start(t0);
    return { src: s, gain: g };
  };

  HitSfx.prototype.stopDrag = function (h) {
    if (!h || !this.ctx) return;
    var t = this.ctx.currentTime + 0.001;
    try {
      h.gain.gain.cancelScheduledValues(t);
      h.gain.gain.setValueAtTime(h.gain.gain.value || SFX_HOLD_GAIN, t);
      h.gain.gain.exponentialRampToValueAtTime(0.0005, t + 0.09);
    } catch (e) {}
    try { h.src.stop(t + 0.1); } catch (e) {}   // 淡出失败也得把声源关掉
  };

  // 全局只留一个 AudioContext，重开一局不会越开越多
  var HITSFX = null;
  function hitSfx() { if (!HITSFX) HITSFX = new HitSfx(); return HITSFX; }

  function Game(canvas, song, diffKey, opts) {
    this.cv = canvas;
    this.ctx = canvas.getContext('2d');
    this.song = song;
    this.diffKey = diffKey;
    this.opts = Object.assign({ speed: 2, offset: 0, volume: 80, hitsound: true }, opts || {});
    this.chart = song.charts[diffKey];
    this.speed = this.opts.speed;
    this.travel = 2.35 / this.speed;      // seconds from spawn to judge line

    // build playable notes (offset applied)
    var off = this.opts.offset / 1000;
    this.notes = A.foldNotes(this.chart.notes).map(function (r, i) {
      return {
        id: i, t: r[0] / 1000 + off, lane: r[1], type: r[2],
        dur: r[3] / 1000, state: 0, val: null, holding: false, tail: false
      };
    });
    this.notes.sort(function (a, b) { return a.t - b.t || a.lane - b.lane; });

    this.totalUnits = 0;
    this.notes.forEach(function (n) { n.units = n.type ? 2 : 1; this.totalUnits += n.units; }, this);
    this.valSum = 0;

    this.counts = { perfect: 0, great: 0, good: 0, miss: 0 };
    this.combo = 0; this.maxCombo = 0;
    this.score = 0;
    this.laneHeld = [];          // one flag per lane
    this.holdActive = [];        // one running hold per lane
    this.armT = [];              // when the lane was last pressed / freed by a hold
    this.protectNote = [];       // 判定保护：被这次早按"预定"的音符（每轨最多一个）
    this.protectAt = [];         // 那次早按发生的时间
    this.holdDrag = [];          // 长键中段的 drag 循环句柄（每轨一个）
    for (var li = 0; li < A.LANES; li++) {
      this.laneHeld.push(false); this.holdActive.push(null); this.armT.push(-1e9);
      this.protectNote.push(null); this.protectAt.push(0);
      this.holdDrag.push(null);
    }

    this.lastNoteT = this.notes.length ? this.notes[this.notes.length - 1].t : 0;
    this.duration = song.duration || (this.lastNoteT + 2);

    this.particles = [];
    this.rings = [];
    this.flashes = [];
    for (li = 0; li < A.LANES; li++) this.flashes.push(0);
    this.judgeFx = [];
    this.comboPop = 0;
    this.pulse = 0;
    this.shake = 0;

    this.audio = new A.Sound();
    this.audio.setVolume(this.opts.volume / 100);
    this.audio._offset = 0;

    this.sfx = hitSfx();
    this.sfx.setVolume(this.opts.volume / 100);
    this.sfx.on = this.opts.hitsound !== false;
    this.sfx.resume();          // 构造函数就发生在 START 的点击里：直接开始解码采样

    this.seq = 0;          // scan cursor for misses
    this.raf = 0;
    this.state = 'loading'; // loading -> preroll -> play -> paused -> ended
    this.preroll = 2.4;
    this._startPerf = 0;
    this._lastFrame = 0;

    this.onEnd = this.opts.onEnd || function () {};
    this.onScore = this.opts.onScore || function () {};

    this._bind();
    this._resize();
    this._initAudio();
  }

  Game.prototype._initAudio = function () {
    var self = this;
    this.audio.load(this.song.audio).then(function () {
      self.state = 'ready';
      if (self.opts.autoStart) self.start();
    }).catch(function () {
      A.toast('音频加载失败');
      self.state = 'ready';
    });
  };

  Game.prototype._resize = function () {
    var dpr = Math.min(w.devicePixelRatio || 1, 2);
    var cw = this.cv.clientWidth || w.innerWidth;
    var ch = this.cv.clientHeight || w.innerHeight;
    this.cv.width = Math.round(cw * dpr);
    this.cv.height = Math.round(ch * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.W = cw; this.H = ch;
    // fixed lanes: keep the field centred and the tiles from getting too wide
    var maxLane = Math.min(172, cw * 0.42);
    this.playW = Math.min(Math.min(cw * 0.92, 520), maxLane * A.LANES);
    this.laneW = this.playW / A.LANES;
    this.playX = (cw - this.playW) / 2;
    this.judgeY = ch * 0.82;
    this.topY = ch * 0.11;
    this.noteH = Math.max(14, Math.min(30, this.laneW * 0.30));
    this.ySpan = this.judgeY - this.topY;
  };

  Game.prototype._bind = function () {
    var self = this;
    this._onResize = function () { if (self.state !== 'loading') self._resize(); };
    w.addEventListener('resize', this._onResize);

    // the binding table lives on A (A.KEY_ALIAS) and is rebuilt whenever the user
    // remaps a key, so look it up per event instead of caching it here
    this._keydown = function (e) {
      var lane = A.laneOfKey(e.code);
      if (lane < 0) return;
      e.preventDefault();
      if (e.repeat) return;
      self.press(lane);
    };
    this._keyup = function (e) {
      var lane = A.laneOfKey(e.code);
      if (lane < 0) return;
      self.release(lane);
    };
    w.addEventListener('keydown', this._keydown);
    w.addEventListener('keyup', this._keyup);

    var pointers = {};
    this._down = function (e) {
      var rect = self.cv.getBoundingClientRect();
      var x = e.clientX - rect.left;
      // clamp to the field so taps near the screen edge still register on a phone
      var lane = Math.floor((x - self.playX) / self.laneW);
      if (lane < 0) lane = 0;
      if (lane > A.LANES - 1) lane = A.LANES - 1;
      pointers[e.pointerId] = lane;
      try { self.cv.setPointerCapture(e.pointerId); } catch (err) {}
      self.press(lane);
      e.preventDefault();
    };
    this._up = function (e) {
      var lane = pointers[e.pointerId];
      if (lane == undefined) return;
      delete pointers[e.pointerId];
      self.release(lane);
    };
    this.cv.addEventListener('pointerdown', this._down);
    this.cv.addEventListener('pointerup', this._up);
    this.cv.addEventListener('pointercancel', this._up);
    // long-press / right-click must not pop a context menu mid-song on mobile
    this._noMenu = function (e) { e.preventDefault(); };
    this.cv.addEventListener('contextmenu', this._noMenu);

    // first gesture unlocks <audio> + WebAudio for mobile autoplay policies
    this._unlock = function () {
      if (self._unlockedOnce) return;
      self._unlockedOnce = true;
      self.audio.unlock();
      self.sfx.resume();
      w.removeEventListener('pointerdown', self._unlock, true);
      w.removeEventListener('touchstart', self._unlock, true);
      w.removeEventListener('keydown', self._unlock, true);
    };
    if (!this.opts.unlocked) {
      w.addEventListener('pointerdown', this._unlock, true);
      w.addEventListener('touchstart', this._unlock, true);
      w.addEventListener('keydown', this._unlock, true);
    }
  };

  Game.prototype.unlock = function () { this._unlock(); };

  Game.prototype.start = function () {
    if (this.state === 'play') return;
    this._resetRun();
    this.state = 'preroll';
    this.t = -this.preroll;
    this._startPerf = performance.now();
    this._lastFrame = performance.now();
    this._loop();
  };

  Game.prototype._resetRun = function () {
    this.notes.forEach(function (n) { n.state = 0; n.val = null; n.holding = false; n.tail = false; });
    this.valSum = 0; this.combo = 0; this.maxCombo = 0; this.score = 0;
    this.counts = { perfect: 0, great: 0, good: 0, miss: 0 };
    this.seq = 0; this.audioStarted = false;
    this._dragStopAll();
    for (var j = 0; j < A.LANES; j++) { this.protectNote[j] = null; this.protectAt[j] = 0; }
    this.particles.length = 0; this.rings.length = 0; this.judgeFx.length = 0;
    this.flashes = [];
    for (var i = 0; i < A.LANES; i++) this.flashes.push(0);
    this.audio.seek(0);
    this._emitScore();
  };

  Game.prototype.stop = function () {
    cancelAnimationFrame(this.raf);
    this.state = 'ended';
    this.audio.pause();
    w.removeEventListener('keydown', this._keydown);
    w.removeEventListener('keyup', this._keyup);
    w.removeEventListener('resize', this._onResize);
    this.cv.removeEventListener('pointerdown', this._down);
    this.cv.removeEventListener('pointerup', this._up);
    this.cv.removeEventListener('pointercancel', this._up);
    this.cv.removeEventListener('contextmenu', this._noMenu);
    w.removeEventListener('pointerdown', this._unlock, true);
    w.removeEventListener('touchstart', this._unlock, true);
    w.removeEventListener('keydown', this._unlock, true);
  };

  Game.prototype.pause = function () {
    if (this.state !== 'play' && this.state !== 'preroll') return;
    this.state = 'paused';
    this._dragStopAll();
    this.audio.pause();
  };

  Game.prototype.resume = function () {
    if (this.state !== 'paused') return;
    this.state = 'play';
    var t = this.audio.now();
    this.audio.play(t);
    this._lastFrame = performance.now();
    this._loop();
  };

  /* ---------------- input ---------------- */
  Game.prototype.press = function (lane) {
    this.sfx.resume();          // 这一下就是用户手势，顺手把 AudioContext 唤醒
    if (this.laneHeld[lane]) return;
    this.laneHeld[lane] = true;
    // the lane stays "armed" for a short while: a press slightly before the note,
    // or a finger still down after a hold, keeps catching notes as they arrive
    this.armT[lane] = this.t;
    this.flashes[lane] = 1;
    if (this.state !== 'play') return;

    var t = this.t;
    var best = null, bestDt = 1e9;
    for (var i = this.seq; i < this.notes.length; i++) {
      var n = this.notes[i];
      if (n.t > t + GOOD) break;
      if (n.state !== 0 || n.lane !== lane) continue;
      var dt = Math.abs(n.t - t);
      if (dt < bestDt) { bestDt = dt; best = n; }
    }
    if (!best || bestDt > GOOD) {
      // 判定保护：这一下没落在任何音符的判定窗里，但可能只比同轨下一个点击音符
      // 早了一点点 —— 记住它，音符到线时照样接住（松手也有效）
      this._protect(lane, t);
      return;
    }

    var val = bestDt <= PERFECT ? 0 : bestDt <= GREAT ? 1 : 2;
    this._judge(best, val);
    // this press did its job: stop it from also vacuuming the next note
    this.armT[lane] = -1e9;
    this.protectNote[lane] = null;
    this.protectAt[lane] = 0;
    if (best.type === 1) {
      best.holding = true;
      this.holdActive[lane] = best;
      this._dragBody(lane);                     // 长键中段：drag 淡入铺底
    }
  };

  // 长键中段的声音：起一条无缝循环的 drag，按多久响多久（松手/到尾巴才收）
  Game.prototype._dragBody = function (lane) {
    if (this.holdDrag[lane]) this.sfx.stopDrag(this.holdDrag[lane]);
    this.holdDrag[lane] = this.sfx.startDrag(0.06);
  };

  Game.prototype._dragStop = function (lane) {
    if (this.holdDrag[lane]) { this.sfx.stopDrag(this.holdDrag[lane]); this.holdDrag[lane] = null; }
  };

  Game.prototype._dragStopAll = function () {
    for (var i = 0; i < A.LANES; i++) this._dragStop(i);
  };

  // 判定保护：给这次早按绑定同轨"下一个还没判的点击音符"（距离在 GOOD 窗外、
  // PROTECT 窗内）。绑定之后松手也有效；同一次按键最多接住一个音。
  Game.prototype._protect = function (lane, t) {
    if (this.holdActive[lane]) return;          // 正在长按，交给长键逻辑
    for (var i = this.seq; i < this.notes.length; i++) {
      var n = this.notes[i];
      if (n.t > t + PROTECT) break;
      if (n.state !== 0 || n.lane !== lane || n.type === 1) continue;
      if (n.t <= t + GOOD) continue;            // 已经在判定窗里，不该走到这儿
      this.protectNote[lane] = n;
      this.protectAt[lane] = t;
      return;
    }
  };

  Game.prototype.release = function (lane) {
    this.laneHeld[lane] = false;
    this.armT[lane] = -1e9;
    this._dragStop(lane);
    if (this.state !== 'play') return;
    var n = this.holdActive[lane];
    if (!n || !n.holding) return;
    var nowT = this.t;
    var tail = n.t + n.dur;
    n.holding = false;
    this.holdActive[lane] = null;
    if (nowT >= tail - 0.12) this._finishHold(n);
    else if (nowT >= tail - 0.30) this._finishHold(n, 2);   // a bit early -> GOOD, combo survives
    else this._missUnit(n, true);                          // way too early -> tail broken
  };

  /* ---------------- judging ---------------- */
  Game.prototype._judge = function (n, val, label) {
    if (n.state !== 0) return;
    n.state = 1;
    n.val = val;
    this.valSum += UNIT_VALUE[val];
    this.counts[['perfect', 'great', 'good', 'miss'][val]]++;
    if (val === 3) { this.combo = 0; } else {
      this.combo++; this.maxCombo = Math.max(this.maxCombo, this.combo);
      this.comboPop = 1;
      if (this.combo % 25 === 0) this.shake = Math.min(6, 2 + this.combo / 100);
    }
    var lane = n.lane;
    if (val !== 3) this.sfx.play(val, n.type);
    this.flashes[lane] = 1;
    this.rings.push({ lane: lane, r: 0, life: 1 });
    this._burst(lane, val === 0 ? 10 : val === 1 ? 7 : 5);
    this.judgeFx.push({
      text: label || ['PERFECT', 'GREAT', 'GOOD', 'MISS'][val],
      color: ['#ffffff', '#c4b5fd', '#93c5fd', '#fda4af'][val],
      life: 1
    });
    if (this.combo > 0 && this.combo % 20 === 0) A.vibrate(10);
    this._emitScore();
  };

  Game.prototype._missUnit = function (n, isTail) {
    n.state = 1;
    n.val = 3;
    this.valSum += 0;
    this.counts.miss++;
    this.combo = 0;
    this.judgeFx.push({ text: 'MISS', color: '#fda4af', life: 1 });
    this._emitScore();
  };

  Game.prototype._finishHold = function (n, val) {
    if (n.tail) return;
    n.tail = true;
    val = val || 0;
    this.valSum += UNIT_VALUE[val];
    this.counts[['perfect', 'great', 'good'][val]]++;
    this.combo++;
    this.maxCombo = Math.max(this.maxCombo, this.combo);
    this.comboPop = 1;
    this.sfx.play(val, n.type);      // 长键收尾也是 drag
    this.rings.push({ lane: n.lane, r: 0, life: 1 });
    this._burst(n.lane, 8);
    this._emitScore();
  };

  Game.prototype._miss = function (n) {
    if (n.state !== 0) return;
    n.state = 1; n.val = 3;
    this.counts.miss += n.type ? 2 : 1;
    this.valSum += 0;
    this.combo = 0;
    this.judgeFx.push({ text: 'MISS', color: '#fda4af', life: 1 });
    this._emitScore();
  };

  Game.prototype._emitScore = function () {
    var acc = this.totalUnits ? this.valSum / this.totalUnits : 0;
    this.score = Math.round(acc * 1000000);
    this.onScore({
      score: this.score, combo: this.combo, acc: acc,
      counts: this.counts, maxCombo: this.maxCombo,
      progress: this.state === 'preroll' ? 0 : A.clamp((this.t || 0) / this.duration, 0, 1)
    });
  };

  /* ---------------- effects ---------------- */
  Game.prototype._burst = function (lane, count) {
    var cx = this.playX + this.laneW * (lane + 0.5);
    var rgb = A.LANE_COLORS_RGB[lane];
    for (var i = 0; i < count; i++) {
      var a = -Math.PI / 2 + (Math.random() - 0.5) * 2.2;
      var sp = 120 + Math.random() * 320;
      this.particles.push({
        x: cx + (Math.random() - 0.5) * this.laneW * 0.7,
        y: this.judgeY,
        vx: Math.cos(a) * sp * 0.9,
        vy: Math.sin(a) * sp,
        life: 0.5 + Math.random() * 0.45,
        max: 0.95,
        size: 1.6 + Math.random() * 3,
        rgb: rgb
      });
    }
    if (this.particles.length > 320) this.particles.splice(0, this.particles.length - 320);
  };

  /* ---------------- loop ---------------- */
  Game.prototype._loop = function () {
    var self = this;
    this.raf = requestAnimationFrame(function () { self._frame(); });
  };

  Game.prototype._frame = function () {
    var self = this;
    if (this.state === 'paused' || this.state === 'ended') return;
    var nowP = performance.now();
    var dt = Math.min(0.05, (nowP - this._lastFrame) / 1000);
    this._lastFrame = nowP;

    if (this.state === 'preroll') {
      this.t = -this.preroll + (nowP - this._startPerf) / 1000;
      if (this.t >= 0) {
        this.state = 'play';
        this.audio.play(0);
        this.t = this.audio.now();
      }
    } else if (this.state === 'play') {
      this.t = this.audio.now();
      if (this.audio.audio.ended || this.t > this.duration + 0.25) {
        this._end();
        return;
      }
    }

    this._update(dt);
    this._render();
    this._loop();
  };

  Game.prototype._update = function (dt) {
    var t = this.t;
    // miss scan
    while (this.seq < this.notes.length && this.notes[this.seq].t + GOOD < t) {
      var n = this.notes[this.seq];
      if (n.state === 0) {
        this._miss(n);
        if (this.holdActive[n.lane] === n) { this.holdActive[n.lane] = null; this._dragStop(n.lane); }
      }
      this.seq++;
    }
    // hold completion (per lane)
    for (var li = 0; li < A.LANES; li++) {
      var ha = this.holdActive[li];
      if (ha && ha.holding) {
        if (t >= ha.t + ha.dur) {
          ha.holding = false;
          this._finishHold(ha);
          this.holdActive[li] = null;
          this._dragStop(li);
          // 长条收完就清掉"按住接力"：手指还按着也不再自动吃同轨下一个音符，
          // 否则紧跟长条后面的点击会被无输入地判成 GREAT（误判）
          this.armT[li] = -1e9;
        }
      } else if (this.holdDrag[li]) {
        this._dragStop(li);
      }
    }

    // 判定保护：早按过的音符到线时照样接住，松手也算（记 GOOD，连击不断）
    for (li = 0; li < A.LANES; li++) {
      var prn = this.protectNote[li];
      if (!prn) continue;
      if (prn.state !== 0) { this.protectNote[li] = null; continue; }
      if (this.laneHeld[li]) continue;                 // 还按着：交给下面的"按住接上"（记 GREAT）
      if (t - this.protectAt[li] > PROTECT + 0.25) { this.protectNote[li] = null; continue; }
      if (prn.t <= t + GOOD) {
        this.protectNote[li] = null;
        this._judge(prn, 2, 'GOOD');
      }
    }

    // a lane that was pressed slightly early picks the note up when it actually
    // reaches the line (not up to GOOD seconds before it)
    for (li = 0; li < A.LANES; li++) {
      if (!this.laneHeld[li] || this.holdActive[li]) continue;
      if (t - this.armT[li] > 0.32) continue;
      var pick = null;
      for (var k = this.seq; k < this.notes.length; k++) {
        var pn = this.notes[k];
        if (pn.t > t + 0.02) break;
        if (pn.state === 0 && pn.lane === li) { pick = pn; break; }
      }
      if (!pick) continue;
      this._judge(pick, 1);                       // held-through hits count as GREAT
      if (pick.type === 1) { pick.holding = true; this.holdActive[li] = pick; }
      this.armT[li] = -1e9;
    }

    // effects decay
    for (var i = 0; i < A.LANES; i++) this.flashes[i] = Math.max(0, this.flashes[i] - dt * 4.2);
    this.comboPop = Math.max(0, this.comboPop - dt * 3);
    this.pulse = Math.max(0, this.pulse - dt * 2.2);
    this.shake = Math.max(0, this.shake - dt * 14);

    for (i = this.particles.length - 1; i >= 0; i--) {
      var p = this.particles[i];
      p.life -= dt; p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 260 * dt; p.vx *= 0.98;
      if (p.life <= 0) this.particles.splice(i, 1);
    }
    for (i = this.rings.length - 1; i >= 0; i--) {
      var r = this.rings[i]; r.r += dt * 220; r.life -= dt * 2.4;
      if (r.life <= 0) this.rings.splice(i, 1);
    }
    for (i = this.judgeFx.length - 1; i >= 0; i--) {
      var j = this.judgeFx[i]; j.life -= dt * 1.7;
      if (j.life <= 0) this.judgeFx.splice(i, 1);
    }
    this._emitScore();
  };

  Game.prototype._end = function () {
    this.state = 'ended';
    this._dragStopAll();
    this.audio.pause();
    var acc = this.totalUnits ? this.valSum / this.totalUnits : 0;
    this.onEnd({
      score: Math.round(acc * 1000000), acc: acc, counts: this.counts,
      maxCombo: this.maxCombo, clear: true
    });
  };

  /* ---------------- render ---------------- */
  Game.prototype.yOf = function (t) {
    var d = (t - this.t) / this.travel;
    return this.judgeY - d * this.ySpan;
  };

  Game.prototype._render = function () {
    var ctx = this.ctx, W = this.W, H = this.H;
    var px = this.playX, pw = this.playW, lw = this.laneW;

    ctx.save();
    if (this.shake > 0.2) {
      ctx.translate((Math.random() - 0.5) * this.shake, (Math.random() - 0.5) * this.shake);
    }

    // background
    var g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, '#070916');
    g.addColorStop(0.55, '#05060f');
    g.addColorStop(1, '#03040b');
    ctx.fillStyle = g;
    ctx.fillRect(-20, -20, W + 40, H + 40);

    // ambient glow behind field
    var pulse = 0.16 + this.pulse * 0.12 + (this.combo > 0 ? Math.min(0.12, this.combo / 1200) : 0);
    var rg = ctx.createRadialGradient(W / 2, this.judgeY * 0.82, 10, W / 2, this.judgeY * 0.82, this.playW * 1.15);
    rg.addColorStop(0, 'rgba(129,140,248,' + pulse + ')');
    rg.addColorStop(0.55, 'rgba(56,189,248,' + pulse * 0.35 + ')');
    rg.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = rg;
    ctx.fillRect(0, 0, W, H);

    // field panel
    var panelTop = this.topY - 26, panelBottom = this.judgeY + 46;
    ctx.beginPath();
    ctx.roundRect(px - 14, panelTop, pw + 28, panelBottom - panelTop, 26);
    ctx.fillStyle = 'rgba(255,255,255,0.025)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.07)';
    ctx.lineWidth = 1;
    ctx.stroke();

    // lanes
    for (var i = 0; i < A.LANES; i++) {
      var lx = px + lw * i;
      var rgb = A.LANE_COLORS_RGB[i];
      // lane bg
      var lg = ctx.createLinearGradient(0, this.topY, 0, this.judgeY + 40);
      lg.addColorStop(0, 'rgba(' + rgb.join(',') + ',0.02)');
      lg.addColorStop(0.75, 'rgba(' + rgb.join(',') + ',0.05)');
      lg.addColorStop(1, 'rgba(' + rgb.join(',') + ',' + (0.09 + this.flashes[i] * 0.16) + ')');
      ctx.fillStyle = lg;
      ctx.fillRect(lx + 1.5, this.topY - 10, lw - 3, this.judgeY - this.topY + 52);
      // separators
      if (i > 0) {
        ctx.strokeStyle = 'rgba(255,255,255,0.05)';
        ctx.beginPath(); ctx.moveTo(lx, this.topY - 10); ctx.lineTo(lx, this.judgeY + 40); ctx.stroke();
      }
      // press flash beam
      if (this.flashes[i] > 0.02) {
        var fg = ctx.createLinearGradient(0, this.judgeY, 0, this.judgeY - this.ySpan * 0.75);
        fg.addColorStop(0, 'rgba(' + rgb.join(',') + ',' + (0.30 * this.flashes[i]) + ')');
        fg.addColorStop(1, 'rgba(' + rgb.join(',') + ',0)');
        ctx.fillStyle = fg;
        ctx.fillRect(lx + 2, this.judgeY - this.ySpan * 0.75, lw - 4, this.ySpan * 0.75);
      }
    }

    // judge line
    var jg = ctx.createLinearGradient(px, 0, px + pw, 0);
    jg.addColorStop(0, A.LANE_COLORS[0]);
    jg.addColorStop(1, A.LANE_COLORS[A.LANES - 1]);
    ctx.save();
    ctx.shadowBlur = 26; ctx.shadowColor = 'rgba(167,139,250,.85)';
    ctx.fillStyle = jg;
    ctx.fillRect(px + 8, this.judgeY - 1.5, pw - 16, 3);
    ctx.restore();
    // judge line dots
    for (i = 0; i < A.LANES; i++) {
      var cx = px + lw * (i + 0.5);
      ctx.beginPath();
      ctx.arc(cx, this.judgeY, 4.2, 0, Math.PI * 2);
      ctx.fillStyle = A.LANE_COLORS[i];
      ctx.globalAlpha = 0.55;
      ctx.fill();
      ctx.globalAlpha = 1;
    }

    // receptors (key pads sitting on the judge line)
    var keyLab = A.KEY_LABELS;
    for (i = 0; i < A.LANES; i++) {
      var rw = lw * 0.74, rh = this.noteH + 6;
      var rx = px + lw * i + (lw - rw) / 2;
      var ry = this.judgeY - rh / 2;
      var frgb = A.LANE_COLORS_RGB[i];
      var fl = this.flashes[i];
      ctx.beginPath();
      ctx.roundRect(rx, ry, rw, rh, Math.min(rh / 2, 10));
      ctx.fillStyle = 'rgba(' + frgb.join(',') + ',' + (0.05 + fl * 0.20) + ')';
      ctx.fill();
      ctx.strokeStyle = 'rgba(' + frgb.join(',') + ',' + (0.28 + fl * 0.62) + ')';
      ctx.lineWidth = 1.2 + fl * 1.6;
      ctx.stroke();
      if (fl > 0.05) {
        ctx.save();
        ctx.shadowBlur = 22 * fl;
        ctx.shadowColor = 'rgba(' + frgb.join(',') + ',.95)';
        ctx.stroke();
        ctx.restore();
      }
      ctx.font = '600 12px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = 'rgba(210,220,255,' + (0.26 + fl * 0.5) + ')';
      ctx.fillText(keyLab[i], px + lw * (i + 0.5), this.judgeY + rh / 2 + 15);
    }

    // combo (kept behind the notes so falling tiles stay readable)
    if (this.combo > 1) {
      var cs = 1 + this.comboPop * 0.28;
      ctx.save();
      ctx.translate(W / 2, this.judgeY * 0.30);
      ctx.scale(cs, cs);
      ctx.textAlign = 'center';
      ctx.globalAlpha = 0.55;
      ctx.font = '800 52px system-ui, sans-serif';
      ctx.fillStyle = 'rgba(255,255,255,0.94)';
      ctx.shadowBlur = 28; ctx.shadowColor = 'rgba(167,139,250,.9)';
      ctx.fillText(String(this.combo), 0, 0);
      ctx.shadowBlur = 0;
      ctx.font = '600 10px system-ui, sans-serif';
      ctx.fillStyle = 'rgba(200,210,255,.7)';
      ctx.fillText('C O M B O', 0, 20);
      ctx.restore();
    }

    // notes
    for (i = 0; i < this.notes.length; i++) {
      var n = this.notes[i];
      if (n.t - this.t > this.travel + 0.1) break;
      if (n.t + n.dur - this.t < -0.25) continue;
      if (n.state === 1 && !n.holding) continue;
      var appear = A.clamp((this.travel - (n.t - this.t)) / 0.12, 0, 1);
      ctx.globalAlpha = appear;
      this._drawNote(n, px + lw * n.lane);
      ctx.globalAlpha = 1;
    }

    // top fade so notes dissolve behind the HUD
    var tf = ctx.createLinearGradient(0, 0, 0, this.topY + 30);
    tf.addColorStop(0, 'rgba(5,6,14,0.94)');
    tf.addColorStop(0.55, 'rgba(5,6,14,0.55)');
    tf.addColorStop(1, 'rgba(5,6,14,0)');
    ctx.fillStyle = tf;
    ctx.fillRect(0, 0, W, this.topY + 30);

    // rings
    for (i = 0; i < this.rings.length; i++) {
      var r = this.rings[i];
      var cxx = px + lw * (r.lane + 0.5);
      ctx.beginPath();
      ctx.arc(cxx, this.judgeY, r.r, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(255,255,255,' + (r.life * 0.5) + ')';
      ctx.lineWidth = 2;
      ctx.stroke();
    }

    // particles
    for (i = 0; i < this.particles.length; i++) {
      var p = this.particles[i];
      var a = Math.max(0, p.life / p.max);
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size * a, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(' + p.rgb.join(',') + ',' + (a * 0.85) + ')';
      ctx.fill();
    }

    // judgment text
    for (i = 0; i < this.judgeFx.length; i++) {
      var j = this.judgeFx[i];
      var yy = this.judgeY - 96 - (1 - j.life) * 40;
      ctx.globalAlpha = Math.min(1, j.life * 1.8);
      ctx.font = '700 21px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.shadowBlur = 22;
      ctx.shadowColor = j.color;
      ctx.fillStyle = j.color;
      ctx.fillText(j.text, W / 2, yy);
      ctx.shadowBlur = 0;
      ctx.globalAlpha = 1;
    }

    // combo is drawn earlier (under the notes) - see receptors block

    ctx.restore();
  };

  Game.prototype._drawNote = function (n, lx) {
    var ctx = this.ctx;
    var lw = this.laneW, rgb = A.LANE_COLORS_RGB[n.lane];
    var headY = this.yOf(n.t);
    var tailY = this.yOf(n.t + n.dur);
    var w = lw * 0.74, h = this.noteH;
    var x = lx + (lw - w) / 2;

    if (n.state === 0 && headY > this.judgeY + 90) return;

    var near = A.clamp(1 - Math.abs(n.t - this.t) / this.travel, 0, 1);

    if (n.type === 1) {
      // while the note is held, everything past the judgement line is already
      // eaten: clip the note to the lane above the line so the body stops there
      var eaten = n.holding && headY >= this.judgeY;
      if (eaten) {
        ctx.save();
        ctx.beginPath();
        ctx.rect(0, 0, this.W, this.judgeY);
        ctx.clip();
      }
      var top = Math.min(tailY, headY), bottom = Math.max(tailY, headY);
      if (bottom > this.topY - 40) {
        var gb = ctx.createLinearGradient(0, top, 0, bottom);
        gb.addColorStop(0, 'rgba(' + rgb.join(',') + ',0.20)');
        gb.addColorStop(0.5, 'rgba(' + rgb.join(',') + ',' + (n.holding ? 0.55 : 0.34) + ')');
        gb.addColorStop(1, 'rgba(' + rgb.join(',') + ',0.20)');
        ctx.fillStyle = gb;
        ctx.beginPath();
        ctx.roundRect(x + w * 0.16, top, w * 0.68, Math.max(h * 0.8, bottom - top), 8);
        ctx.fill();
        // edge lines
        ctx.strokeStyle = 'rgba(' + rgb.join(',') + ',0.55)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.roundRect(x + w * 0.16, top, w * 0.68, Math.max(h * 0.8, bottom - top), 8);
        ctx.stroke();
      }
      // both ends get a lit bar: the head you press, and the tail you hold to
      this._cap(x, tailY, w * 0.9, h * 0.82, rgb, near, false, 0.85);
      this._cap(x, headY, w, h, rgb, near, n.holding);
      if (eaten) ctx.restore();
      return;
    }
    this._cap(x, headY, w, h, rgb, near, false);
  };

  Game.prototype._cap = function (x, y, w, h, rgb, near, active, k) {
    var ctx = this.ctx;
    k = k == null ? 1 : k;
    if (y < this.topY - 60 || y > this.judgeY + 90) return;
    var cx = x + (this.laneW * 0.74 - w) / 2;   // keep narrower caps centred
    var g = ctx.createLinearGradient(cx, y - h / 2, cx, y + h / 2);
    var mid = k >= 0.99
      ? '255,255,255'
      : rgb.map(function (c) { return Math.round(c + (255 - c) * 0.5); }).join(',');
    g.addColorStop(0, 'rgba(' + rgb.join(',') + ',' + k + ')');
    g.addColorStop(0.5, 'rgba(' + mid + ',' + (0.92 * k).toFixed(3) + ')');
    g.addColorStop(1, 'rgba(' + rgb.join(',') + ',' + (0.92 * k) + ')');
    ctx.save();
    ctx.shadowBlur = (10 + near * 12) * (0.55 + 0.45 * k);
    ctx.shadowColor = 'rgba(' + rgb.join(',') + ',' + ((0.55 + near * 0.35) * k) + ')';
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.roundRect(cx, y - h / 2, w, h, Math.min(h / 2, 10));
    ctx.fill();
    ctx.strokeStyle = 'rgba(' + rgb.join(',') + ',' + (0.75 * k) + ')';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(cx, y - h / 2, w, h, Math.min(h / 2, 10));
    ctx.stroke();
    ctx.restore();
    if (active) {
      ctx.strokeStyle = 'rgba(255,255,255,.75)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.roundRect(cx, y - h / 2, w, h, Math.min(h / 2, 10));
      ctx.stroke();
    }
  };

  /* roundRect polyfill for older webviews */
  if (!CanvasRenderingContext2D.prototype.roundRect) {
    CanvasRenderingContext2D.prototype.roundRect = function (x, y, w, h, r) {
      if (typeof r === 'number') r = [r, r, r, r];
      var rr = Math.min(r[0] || 0, w / 2, h / 2);
      this.beginPath();
      this.moveTo(x + rr, y);
      this.arcTo(x + w, y, x + w, y + h, rr);
      this.arcTo(x + w, y + h, x, y + h, rr);
      this.arcTo(x, y + h, x, y, rr);
      this.arcTo(x, y, x + w, y, rr);
      this.closePath();
      return this;
    };
  }

  A.Game = Game;
  A.HitSfx = HitSfx;

})(window);
