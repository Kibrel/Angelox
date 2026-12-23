/* ============================================================
   Angelox · core (storage, settings, audio clock, ui helpers)
   ============================================================ */
(function (w) {
  'use strict';

  var A = (w.AX = w.AX || {});

  A.$ = function (sel, root) { return (root || document).querySelector(sel); };
  A.$$ = function (sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); };

  A.clamp = function (v, a, b) { return v < a ? a : v > b ? b : v; };
  A.lerp = function (a, b, t) { return a + (b - a) * t; };
  A.fmtTime = function (sec) {
    sec = Math.max(0, sec || 0);
    var m = Math.floor(sec / 60), s = Math.floor(sec % 60);
    return m + ':' + (s < 10 ? '0' : '') + s;
  };
  A.fmtTimeMs = function (sec) {
    sec = Math.max(0, sec || 0);
    var m = Math.floor(sec / 60), s = sec % 60;
    return m + ':' + (s < 10 ? '0' : '') + s.toFixed(2);
  };
  A.padScore = function (n) { return String(Math.round(n || 0)).padStart(6, '0'); };
  A.uid = function () { return Date.now().toString(36) + Math.random().toString(36).slice(2, 6); };

  /* ---------------- version / release info ---------------- */
  // keep VERSION / VERSION_CODE in sync with unpackage/.../www/manifest.json (version.name / version.code)
  A.VERSION = '1.2.0';
  A.VERSION_CODE = 120;
  A.SITE = 'https://kibrel.github.io/Angelox/';
  A.VERSION_URL = 'https://kibrel.github.io/Angelox/version';
  A.REPO = 'https://www.github.com/Kibrel/Angelox';

  /* ---------------- storage ---------------- */
  var KEY = {
    settings: 'angelox.settings',
    charts: 'angelox.customCharts',
    scores: 'angelox.scores'
  };

  function read(key, dflt) {
    try {
      var v = localStorage.getItem(key);
      return v ? JSON.parse(v) : dflt;
    } catch (e) { return dflt; }
  }
  function write(key, val) {
    try { localStorage.setItem(key, JSON.stringify(val)); } catch (e) {}
  }

  var DEF_SETTINGS = { offset: 0, speed: 2, volume: 80, hitsound: 1, keys: 4, keybind: null };

  A.settings = Object.assign({}, DEF_SETTINGS, read(KEY.settings, {}));
  A.saveSettings = function () { write(KEY.settings, A.settings); };
  A.getScores = function () { return read(KEY.scores, {}); };
  A.setScore = function (songId, diff, rec) {
    var all = A.getScores();
    all[songId] = all[songId] || {};
    var old = all[songId][diff];
    if (!old || rec.score > old.score) { all[songId][diff] = rec; write(KEY.scores, all); }
  };
  A.bestScore = function (songId) {
    var all = A.getScores()[songId] || {};
    return Math.max(0, all.easy && all.easy.score || 0, all.normal && all.normal.score || 0, all.hard && all.hard.score || 0);
  };
  A.getCharts = function () { return read(KEY.charts, []); };
  A.saveChart = function (chart) {
    var list = A.getCharts();
    var i = list.findIndex(function (c) { return c.id === chart.id; });
    if (i >= 0) list[i] = chart; else list.unshift(chart);
    write(KEY.charts, list);
  };
  A.removeChart = function (id) {
    write(KEY.charts, A.getCharts().filter(function (c) { return c.id !== id; }));
  };
  A.resetAll = function () {
    localStorage.removeItem(KEY.settings);
    localStorage.removeItem(KEY.charts);
    localStorage.removeItem(KEY.scores);
  };

  /* ---------------- indexedDB for custom audio ---------------- */
  var dbp = null;
  function db() {
    if (dbp) return dbp;
    dbp = new Promise(function (res, rej) {
      if (!w.indexedDB) return rej(new Error('no idb'));
      var req = indexedDB.open('angelox-db', 1);
      req.onupgradeneeded = function () { req.result.createObjectStore('audio'); };
      req.onsuccess = function () { res(req.result); };
      req.onerror = function () { rej(req.error); };
    });
    return dbp;
  }
  A.putAudio = function (id, blob) {
    return db().then(function (d) {
      return new Promise(function (res, rej) {
        var tx = d.transaction('audio', 'readwrite');
        tx.objectStore('audio').put(blob, id);
        tx.oncomplete = res; tx.onerror = function () { rej(tx.error); };
      });
    });
  };
  A.getAudio = function (id) {
    return db().then(function (d) {
      return new Promise(function (res, rej) {
        var tx = d.transaction('audio', 'readonly');
        var r = tx.objectStore('audio').get(id);
        r.onsuccess = function () { res(r.result || null); };
        r.onerror = function () { rej(r.error); };
      });
    });
  };

  /* ---------------- toast / modal ---------------- */
  var toastEl, toastTimer;
  A.toast = function (msg) {
    toastEl = toastEl || A.$('#toast');
    if (!toastEl) return;
    toastEl.textContent = msg;
    toastEl.classList.add('is-on');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { toastEl.classList.remove('is-on'); }, 1600);
  };

  var modalState = null;
  A.modal = function (opt) {
    var el = A.$('#modal');
    A.$('#modal-title').textContent = opt.title || '';
    A.$('#modal-body').innerHTML = opt.body || '';
    A.$('#modal-slot').innerHTML = opt.slot || '';
    A.$('#modal-ok').textContent = opt.okText || '确定';
    var cancel = A.$('#modal-cancel');
    cancel.textContent = opt.cancelText || '取消';
    cancel.style.display = opt.hideCancel ? 'none' : '';
    el.classList.add('is-open');
    modalState = opt;
    if (opt.onMount) opt.onMount(A.$('#modal-slot'));
  };
  A.closeModal = function () { A.$('#modal').classList.remove('is-open'); modalState = null; };
  document.addEventListener('click', function (e) {
    if (e.target && e.target.id === 'modal-ok') {
      var st = modalState;
      if (!st) return;
      if (st.onOk && st.onOk() === false) return;
      A.closeModal();
    } else if (e.target && (e.target.id === 'modal-cancel' || e.target.id === 'modal')) {
      if (modalState && modalState.onCancel) modalState.onCancel();
      A.closeModal();
    }
  });

  /* ---------------- audio engine ---------------- */
  function Sound() {
    this.audio = new Audio();
    this.audio.preload = 'auto';
    this.audio.playsinline = true;
    this._basePerf = 0;
    this._baseAudio = 0;
    this._playing = false;
    this._pausedAt = 0;
    this._offset = 0;
    this._rate = 1;
  }
  Sound.prototype.setRate = function (r) {
    this._rate = r;
    try { this.audio.playbackRate = r; } catch (e) {}
  };
  Sound.prototype.setVolume = function (v) {
    this.audio.volume = A.clamp(v, 0, 1);
  };
  Sound.prototype.load = function (src) {
    var self = this;
    return new Promise(function (res, rej) {
      self.audio.src = src;
      self.audio.load();
      var done = false;
      function ok() { if (done) return; done = true; cleanup(); res(self); }
      function bad() { if (done) return; done = true; cleanup(); rej(new Error('audio load failed')); }
      function cleanup() {
        self.audio.removeEventListener('canplaythrough', ok);
        self.audio.removeEventListener('loadeddata', ok);
        self.audio.removeEventListener('error', bad);
      }
      self.audio.addEventListener('canplaythrough', ok);
      self.audio.addEventListener('loadeddata', ok);
      self.audio.addEventListener('error', bad);
      setTimeout(ok, 8000);
    });
  };
  Sound.prototype.seek = function (t) {
    try { this.audio.currentTime = Math.max(0, t); } catch (e) {}
    this._baseAudio = this.audio.currentTime || 0;
    this._basePerf = performance.now();
    this._lastAct = this._baseAudio;
    if (!this._playing) this._pausedAt = this._baseAudio;
  };
  Sound.prototype.play = function (from) {
    if (typeof from === 'number') this.seek(from);
    var self = this;
    this._playing = true;
    this._baseAudio = this.audio.currentTime || 0;
    this._basePerf = performance.now();
    this._lastAct = -1;
    var p = this.audio.play();
    if (p && p.catch) p.catch(function () {});
    return p;
  };
  Sound.prototype.pause = function () {
    this._pausedAt = this.now();
    this._playing = false;
    try { this.audio.pause(); } catch (e) {}
  };
  Sound.prototype.now = function () {
    if (!this._playing) return this._pausedAt;
    var est = this._baseAudio + (performance.now() - this._basePerf) / 1000 * this._rate;
    var act = this.audio.currentTime;
    if (isFinite(act)) {
      // only re-sync when the audio element is actually advancing, so a blocked
      // playback never freezes the game clock
      if (this._lastAct !== act) {
        this._lastAct = act;
        if (Math.abs(act - est) > 0.06) {
          this._baseAudio = act;
          this._basePerf = performance.now();
          est = act;
        }
      }
    }
    return est + this._offset;
  };
  Sound.prototype.duration = function () { return this.audio.duration || 0; };
  // must be called from inside a user gesture: mobile Safari / Android only let
  // an <audio> start (now and later) after one gesture-initiated play()
  Sound.prototype.unlock = function () {
    var a = this.audio;
    if (!a || this._playing || !a.src) return;
    try {
      a.muted = true;
      var p = a.play();
      var done = function () {
        try { a.pause(); a.muted = false; a.currentTime = 0; } catch (e) {}
      };
      if (p && p.then) p.then(done).catch(function () { a.muted = false; });
      else done();
    } catch (e) { a.muted = false; }
  };

  A.Sound = Sound;

  A.vibrate = function (ms) {
    try {
      if (w.plus && plus.device) { plus.device.vibrate(ms || 8); return; }
      if (navigator.vibrate) navigator.vibrate(ms || 8);
    } catch (e) {}
  };

  /* ---------------- lanes / keys (2K / 4K) ---------------- */
  // Both layouts live in one table; A.setKeyMode() swaps the shared constants that
  // the game, the editor and the canvas renderers read. Charts always keep their
  // raw lane index (0..3) and A.foldNotes() folds 4 lanes down to 2 when needed,
  // so switching back and forth never destroys a chart.
  A.LANE_SET = {
    2: {
      keys: ['ArrowLeft', 'ArrowRight'],
      labels: ['←', '→'],
      alias: { ArrowLeft: 0, ArrowRight: 1, KeyD: 0, KeyF: 1 },
      colors: ['#7dd3fc', '#f472b6'],
      rgb: [[125, 211, 252], [244, 114, 182]]
    },
    4: {
      keys: ['KeyD', 'KeyF', 'KeyJ', 'KeyK'],
      labels: ['D', 'F', 'J', 'K'],
      alias: {
        KeyD: 0, KeyF: 1, KeyJ: 2, KeyK: 3,
        ArrowLeft: 0, ArrowDown: 1, ArrowUp: 2, ArrowRight: 3
      },
      colors: ['#7dd3fc', '#a78bfa', '#f472b6', '#fbbf24'],
      rgb: [[125, 211, 252], [167, 139, 250], [244, 114, 182], [251, 191, 36]]
    }
  };
  A.KEY_MODE = 4;

  /* ---------------- custom key bindings ---------------- */
  // A.settings.keybind = { '2': ['ArrowLeft','ArrowRight'], '4': ['KeyA', ...] }
  // a per-mode array replaces that mode's default table; anything malformed
  // (wrong length, empty, duplicate codes) falls back to the defaults so a
  // stale localStorage entry can never leave a lane without a key.
  A.keyName = function (code) {
    if (!code) return '—';
    if (code === 'Escape') return 'Esc';
    if (code === 'Backspace') return '⌫';
    if (code === 'Enter' || code === 'NumpadEnter') return '⏎';
    if (code === 'Space') return '空格';
    if (code === 'Tab') return 'Tab';
    if (/^Key[A-Z]$/.test(code)) return code.slice(3);
    if (/^Digit[0-9]$/.test(code)) return code.slice(5);
    if (/^Numpad[0-9]$/.test(code)) return 'N' + code.slice(6);
    if (/^F[0-9]{1,2}$/.test(code)) return code;
    var sym = {
      ArrowLeft: '←', ArrowRight: '→', ArrowUp: '↑', ArrowDown: '↓',
      ShiftLeft: '换L', ShiftRight: '换R', ControlLeft: 'CtrL', ControlRight: 'CtrR',
      AltLeft: 'AltL', AltRight: 'AltR', MetaLeft: 'CmdL', MetaRight: 'CmdR',
      Semicolon: ';', Quote: "'", Comma: ',', Period: '.', Slash: '/',
      Backslash: '\\', BracketLeft: '[', BracketRight: ']', Minus: '-', Equal: '=',
      Backquote: '`', CapsLock: 'Caps'
    };
    if (sym[code]) return sym[code];
    return code.replace(/^(Numpad|Key|Digit)/, '').slice(0, 4) || code;
  };
  A.customBind = function (mode) {
    var m = +mode === 4 ? 4 : 2;
    var all = A.settings.keybind;
    var list = all && all[m];
    var need = A.LANE_SET[m].keys.length;
    if (!list || list.length !== need) return null;
    for (var i = 0; i < need; i++) {
      var c = list[i];
      if (typeof c !== 'string' || !c || list.indexOf(c) !== i) return null;
    }
    return list.slice();
  };
  // codes === null / same as default -> store nothing, i.e. back to the defaults
  A.setKeyBind = function (mode, codes) {
    var m = +mode === 4 ? 4 : 2;
    var dflt = A.LANE_SET[m].keys;
    var store = A.settings.keybind;
    if (!store || typeof store !== 'object') store = A.settings.keybind = {};
    if (!codes || codes.join('|') === dflt.join('|')) delete store[m];
    else store[m] = codes.slice();
    A.saveSettings();
    if (A.KEY_MODE === m) A.setKeyMode(m);
  };

  A.setKeyMode = function (mode) {
    var m = +mode === 4 ? 4 : 2;
    var set = A.LANE_SET[m];
    A.KEY_MODE = m;
    A.LANES = set.keys.length;
    A.KEYS = set.keys.slice();
    A.KEY_LABELS = set.labels.slice();
    A.KEY_ALIAS = Object.assign({}, set.alias);
    // custom table wins outright and drops the aliases, otherwise one physical
    // key could feed two lanes (e.g. a custom "F" plus the default arrow alias)
    var custom = A.customBind(m);
    if (custom) {
      A.KEYS = custom.slice();
      A.KEY_LABELS = custom.map(A.keyName);
      A.KEY_ALIAS = {};
      custom.forEach(function (code, i) { A.KEY_ALIAS[code] = i; });
    }
    A.LANE_COLORS = set.colors.slice();
    A.LANE_COLORS_RGB = set.rgb.map(function (c) { return c.slice(); });
    return A.KEY_MODE;
  };
  A.setKeyMode(A.settings.keys);
  A.laneOfKey = function (code) {
    var l = A.KEY_ALIAS[code];
    return l === undefined ? -1 : l;
  };

  // any chart (including old 4-key ones) folds down to A.LANES fixed lanes:
  // lane 0/1 -> 0, lane 2/3 -> 1; stacked notes and notes landing inside a
  // still-held tail are dropped so a hold never blocks a second tap.
  A.foldNotes = function (notes) {
    var L = A.LANES, out = [], laneFree = [];
    for (var i = 0; i < L; i++) laneFree.push(-1e9);
    (notes || []).map(function (r) {
      var lane = Math.round(+r[1] || 0);
      if (lane < 0) lane = 0;
      if (lane >= L) lane = Math.min(L - 1, Math.floor(lane * L / 4));
      return [+r[0] || 0, lane, +r[2] ? 1 : 0, Math.max(0, +r[3] || 0)];
    }).sort(function (a, b) { return a[0] - b[0] || a[1] - b[1]; }).forEach(function (r) {
      if (r[0] < laneFree[r[1]]) return;
      laneFree[r[1]] = r[0] + (r[2] ? Math.min(r[3], 4000) : 60);
      out.push(r);
    });
    return out;
  };

  A.rankOf = function (acc) {
    if (acc >= 0.95) return 'S';
    if (acc >= 0.90) return 'A';
    if (acc >= 0.80) return 'B';
    if (acc >= 0.70) return 'C';
    return 'D';
  };

})(window);
