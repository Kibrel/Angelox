/* ============================================================
   Angelox · chart editor (record / drag / save)
   ============================================================ */
(function (w) {
  'use strict';
  var A = w.AX;

  var PX_PER_SEC = 62;

  function Editor(opts) {
    this.cv = A.$('#ed-canvas');
    this.ctx = this.cv.getContext('2d');
    this.playBtn = A.$('#ed-play');
    this.recBtn = A.$('#ed-rec');
    this.timeEl = A.$('#ed-time');
    this.countEl = A.$('#ed-count');
    this.durEl = A.$('#ed-duration');
    this.hint = A.$('#ed-hint');
    this.titleEl = A.$('#ed-title');
    this.subEl = A.$('#ed-sub');
    this.songSel = A.$('#ed-song');

    this.onPlayTest = opts.onPlayTest || function () {};

    this.notes = [];
    this.history = [];
    this.duration = 0;
    this.cursor = 0;
    this.playing = false;
    this.recording = false;
    this.selected = -1;
    this.drag = null;
    this.pads = {};
    this.currentSong = null;
    this.customAudio = [];   // {id, name, url}
    this.diff = 'hard';
    this.level = 9;
    this.chartTitle = '';

    this.audio = new A.Sound();
    this.audio.setVolume(A.settings.volume / 100);
    this.audio._offset = 0;

    this.viewStart = 0;
    this.buildPads();
    this._bind();
    this._resize();
    this._loop();
  }

  /* ---------------- setup ---------------- */
  // Lane pads follow A.LANES: 2 pads for 2K, 4 pads for 4K. Rebuilt from scratch so
  // pointer listeners always match the current lane index.
  Editor.prototype.buildPads = function () {
    var box = A.$('#ed-pads');
    if (!box) return;
    var self = this;
    box.className = 'ed-pads' + (A.LANES > 2 ? ' is-4k' : '');
    box.innerHTML = '';
    A.KEY_LABELS.forEach(function (label, lane) {
      var pad = document.createElement('div');
      pad.className = 'ed-pad';
      pad.dataset.lane = lane;
      pad.innerHTML = '<span>' + label + '</span>';
      pad.addEventListener('pointerdown', function (e) {
        e.preventDefault();
        pad.classList.add('is-down');
        try { pad.setPointerCapture(e.pointerId); } catch (err) {}
        self.padDown(lane);
      });
      pad.addEventListener('pointerup', function () { pad.classList.remove('is-down'); self.padUp(lane); });
      pad.addEventListener('pointercancel', function () { pad.classList.remove('is-down'); self.padUp(lane); });
      box.appendChild(pad);
    });
  };

  // called when the 2K / 4K setting changes while the editor is alive
  Editor.prototype.refreshKeys = function () {
    this.pads = {};
    this.buildPads();
    this._resize();
    this._refresh();
  };

  Editor.prototype.setLibrary = function () {
    var self = this;
    var sel = this.songSel;
    sel.innerHTML = '';
    (A.BUILTIN || []).forEach(function (s) {
      var o = document.createElement('option');
      o.value = 'builtin:' + s.id;
      o.textContent = s.title + '  ·  ' + A.fmtTime(s.duration);
      sel.appendChild(o);
    });
    this.customAudio.forEach(function (c) {
      var o = document.createElement('option');
      o.value = 'custom:' + c.id;
      o.textContent = c.name;
      sel.appendChild(o);
    });
  };

  Editor.prototype.loadSong = function (key) {
    var self = this;
    this.pause();
    this.currentSong = null;
    this.notes = []; this.history = []; this.selected = -1;
    this.cursor = 0; this.viewStart = 0; this.duration = 0;
    this.titleEl.textContent = '新建谱面';
    this.subEl.textContent = '跟随音乐敲击 ' + A.LANES + ' 个轨道';
    this.hint.classList.remove('is-hidden');
    this._refresh();

    var url = null;
    if (key.indexOf('builtin:') === 0) {
      var id = key.slice(8);
      var s = (A.BUILTIN || []).find(function (x) { return x.id === id; });
      if (!s) return;
      url = s.audio;
      this.currentSong = { type: 'builtin', id: s.id, title: s.title, artist: s.artist, duration: s.duration, bpm: s.bpm };
      this.chartTitle = s.title;
      this.titleEl.textContent = s.title;
      this.subEl.textContent = s.artist;
    } else {
      var cid = key.slice(7);
      var c = this.customAudio.find(function (x) { return x.id === cid; });
      if (!c) return;
      url = c.url;
      this.currentSong = { type: 'custom', id: c.id, title: c.name.replace(/\.[^.]+$/, ''), artist: '导入音频', duration: 0, bpm: 0 };
      this.chartTitle = c.name.replace(/\.[^.]+$/, '');
      this.titleEl.textContent = this.chartTitle;
      this.subEl.textContent = '导入音频';
    }
    if (!url) return;
    this.audio.load(url).then(function () {
      self.duration = self.audio.duration() || 0;
      self.cursor = 0;
      self._refresh();
      A.toast('已加载：' + (self.currentSong.title || ''));
    }).catch(function () { A.toast('音频加载失败'); });
  };

  Editor.prototype.loadChart = function (chart, audioUrl) {
    var self = this;
    this.pause();
    this.notes = A.foldNotes(chart.notes);
    this.history = [];
    this.selected = -1;
    this.cursor = 0; this.viewStart = 0;
    this.duration = chart.duration || 0;
    this.diff = chart.diff || 'hard';
    this.level = chart.level || 9;
    this.chartTitle = chart.title || '自制谱面';
    this.currentSong = chart.audio || null;
    this.titleEl.textContent = this.chartTitle;
    this.subEl.textContent = '编辑中 · ' + this.notes.length + ' 个音符';
    this._refresh();
    this.updateDiffPills();
    if (chart.editId) this.editingId = chart.editId;

    if (audioUrl) {
      this.audio.load(audioUrl).then(function () {
        if (!self.duration) self.duration = self.audio.duration() || 0;
        self._refresh();
      }).catch(function () { A.toast('音频加载失败'); });
    }
    this._key = chart.audio && chart.audio.type === 'builtin' ? 'builtin:' + chart.audio.id : (chart.audio ? 'custom:' + chart.audio.id : null);
    if (this._key) this.songSel.value = this._key;
  };

  /* ---------------- events ---------------- */
  Editor.prototype._bind = function () {
    var self = this;
    w.addEventListener('resize', function () { self._resize(); });

    this.playBtn.addEventListener('click', function () { self.togglePlay(); });
    this.recBtn.addEventListener('click', function () {
      self.recording = !self.recording;
      self.recBtn.classList.toggle('is-on', self.recording);
      if (self.recording && !self.playing) self.togglePlay();
      if (self.recording) self.hint.classList.add('is-hidden');
      A.toast(self.recording ? '录制中：跟着节奏敲击轨道' : '已停止录制');
    });

    A.$('#ed-undo').addEventListener('click', function () { self.undo(); });
    A.$('#ed-clear').addEventListener('click', function () {
      A.modal({
        title: '清空谱面', body: '将删除当前所有音符，此操作不可撤销。', okText: '清空',
        onOk: function () { self.notes = []; self.history = []; self.selected = -1; self._refresh(); A.toast('已清空'); }
      });
    });
    A.$('#ed-test').addEventListener('click', function () { self.testPlay(); });
    A.$('#ed-export').addEventListener('click', function () { self.exportJSON(); });

    this.songSel.addEventListener('change', function () { self.loadSong(self.songSel.value); });

    A.$('#ed-import').addEventListener('click', function () { A.$('#file-audio').click(); });

    // keyboard for pads (lane lookup stays live so a 2K <-> 4K switch just works)
    this._kd = function (e) {
      if (!A.$('#screen-editor').classList.contains('is-active')) return;
      var l = A.laneOfKey(e.code);
      if (l < 0) return;
      e.preventDefault();
      if (e.repeat) return;
      var pad = A.$('.ed-pad[data-lane="' + l + '"]');
      if (pad) pad.classList.add('is-down');
      self.padDown(l);
    };
    this._ku = function (e) {
      var l = A.laneOfKey(e.code);
      if (l < 0) return;
      var pad = A.$('.ed-pad[data-lane="' + l + '"]');
      if (pad) pad.classList.remove('is-down');
      self.padUp(l);
    };
    w.addEventListener('keydown', this._kd);
    w.addEventListener('keyup', this._ku);

    // canvas interactions
    this.cv.addEventListener('pointerdown', function (e) {
      var rect = self.cv.getBoundingClientRect();
      var x = e.clientX - rect.left, y = e.clientY - rect.top;
      var hit = self.hitTest(x, y);
      if (hit >= 0) {
        self.selected = hit;
        var note = self.notes[hit];
        self.drag = { idx: hit, t0: note[0], lane0: note[1], x0: x, y0: y };
        self.cv.setPointerCapture(e.pointerId);
      } else {
        self.selected = -1;
        var time = self.viewStart + (x - self.HEAD_X) / PX_PER_SEC;
        self.seek(Math.max(0, Math.min(self.duration || 0, time)));
      }
      self._refresh();
    });
    this.cv.addEventListener('pointermove', function (e) {
      if (!self.drag) return;
      var rect = self.cv.getBoundingClientRect();
      var x = e.clientX - rect.left, y = e.clientY - rect.top;
      var dx = x - self.drag.x0, dy = y - self.drag.y0;
      var dt = dx / PX_PER_SEC;
      var note = self.notes[self.drag.idx];
      note[0] = Math.max(0, Math.round((self.drag.t0 + dt) * 1000));
      var lane = Math.max(0, Math.min(A.LANES - 1, self.drag.lane0 + Math.round(dy / self.laneH)));
      note[1] = lane;
      self._refresh();
    });
    this.cv.addEventListener('pointerup', function () { self.drag = null; });
    this.cv.addEventListener('pointercancel', function () { self.drag = null; });

    // delete key
    w.addEventListener('keydown', function (e) {
      if (!A.$('#screen-editor').classList.contains('is-active')) return;
      if ((e.key === 'Delete' || e.key === 'Backspace') && self.selected >= 0) {
        e.preventDefault();
        self.deleteSelected();
      }
    });

    // diff pills
    A.$$('#ed-diff-wrap .diff-pill').forEach(function (btn) {
      btn.addEventListener('click', function () {
        self.diff = btn.dataset.diff;
        self.level = { easy: 3, normal: 6, hard: 9 }[self.diff];
        self.updateDiffPills();
      });
    });

    A.$('#ed-save').addEventListener('click', function () { self.openSave(); });
  };

  Editor.prototype.updateDiffPills = function () {
    var self = this;
    A.$$('#ed-diff-wrap .diff-pill').forEach(function (b) {
      b.classList.toggle('is-on', b.dataset.diff === self.diff);
    });
  };

  Editor.prototype._resize = function () {
    var dpr = Math.min(w.devicePixelRatio || 1, 2);
    var cw = this.cv.clientWidth || 600, ch = this.cv.clientHeight || 300;
    this.cv.width = Math.round(cw * dpr); this.cv.height = Math.round(ch * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.W = cw; this.H = ch;
    this.RULER = 22;
    this.laneH = (ch - this.RULER) / A.LANES;
    this.HEAD_X = Math.min(cw * 0.34, 240);
  };

  /* ---------------- transport ---------------- */
  Editor.prototype.togglePlay = function () {
    if (this.playing) this.pause();
    else this.play();
  };

  Editor.prototype.play = function () {
    if (!this.duration) { A.toast('先选择一首曲子'); return; }
    this.playing = true;
    if (this.cursor >= this.duration - 0.1) this.cursor = 0;
    this.audio.play(this.cursor);
    this.updatePlayIcon();
    this.hint.classList.add('is-hidden');
  };

  Editor.prototype.pause = function () {
    this.playing = false;
    this.cursor = Math.min(this.audio.now(), this.duration || this.audio.now());
    this.audio.pause();
    this.updatePlayIcon();
  };

  Editor.prototype.seek = function (t) {
    this.cursor = t;
    this.audio.seek(t);
    if (this.playing) this.audio.play(t);
    this._refresh();
  };

  Editor.prototype.updatePlayIcon = function () {
    var icon = A.$('#ed-play-icon');
    if (!icon) return;
    icon.innerHTML = this.playing
      ? '<path d="M8 5v14M16 5v14" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/>'
      : '<path d="M8 5l11 7-11 7z" fill="currentColor"/>';
  };

  /* ---------------- notes ---------------- */
  Editor.prototype.padDown = function (lane) {
    if (this.pads[lane]) return;
    this.hint.classList.add('is-hidden');
    var t = Math.max(0, this.playing ? this.audio.now() : this.cursor);
    this.pads[lane] = { t: t, lane: lane, el: null };
  };

  Editor.prototype.padUp = function (lane) {
    var p = this.pads[lane];
    delete this.pads[lane];
    if (!p) return;
    var end = Math.max(0, this.playing ? this.audio.now() : this.cursor);
    var dur = A.clamp(end - p.t, 0, 6);
    var isHold = dur > 0.22;
    var note = [Math.round(p.t * 1000), lane, isHold ? 1 : 0, isHold ? Math.round(dur * 1000) : 0];
    // avoid duplicates at same time/lane
    var dup = this.notes.some(function (n) { return n[1] === lane && Math.abs(n[0] - note[0]) < 90; });
    if (!dup) {
      this.notes.push(note);
      this.history.push(note);
      this.sortNotes();
      this.selected = this.notes.indexOf(note);
    }
    this._refresh();
  };

  Editor.prototype.sortNotes = function () {
    this.notes.sort(function (a, b) { return a[0] - b[0] || a[1] - b[1]; });
  };

  Editor.prototype.undo = function () {
    var n = this.history.pop();
    if (!n) { A.toast('没有可撤销的操作'); return; }
    var i = this.notes.indexOf(n);
    if (i >= 0) this.notes.splice(i, 1);
    this.selected = -1;
    this._refresh();
  };

  Editor.prototype.deleteSelected = function () {
    if (this.selected < 0) return;
    var n = this.notes[this.selected];
    this.notes.splice(this.selected, 1);
    var hi = this.history.indexOf(n);
    if (hi >= 0) this.history.splice(hi, 1);
    this.selected = -1;
    this._refresh();
  };

  Editor.prototype.hitTest = function (x, y) {
    if (y < this.RULER) return -1;
    var lane = Math.floor((y - this.RULER) / this.laneH);
    if (lane < 0 || lane > A.LANES - 1) return -1;
    for (var i = this.notes.length - 1; i >= 0; i--) {
      var n = this.notes[i];
      if (n[1] !== lane) continue;
      var nx = this.timeToX(n[0] / 1000);
      var w = Math.max(6, (n[3] / 1000) * PX_PER_SEC);
      if (x >= nx - 4 && x <= nx + w + 4) return i;
    }
    return -1;
  };

  Editor.prototype.timeToX = function (t) {
    return this.HEAD_X + (t - this.viewStart) * PX_PER_SEC;
  };

  /* ---------------- render ---------------- */
  Editor.prototype._loop = function () {
    var self = this;
    requestAnimationFrame(function () { self._frame(); });
  };

  Editor.prototype._frame = function () {
    if (this.playing) {
      this.cursor = this.audio.now();
      if (this.cursor >= this.duration - 0.05 && this.duration > 0) {
        this.pause();
      }
    }
    this.viewStart = Math.max(0, this.cursor - this.HEAD_X / PX_PER_SEC);
    this.timeEl.textContent = A.fmtTimeMs(this.cursor);
    this.draw();
    this._loop();
  };

  Editor.prototype._refresh = function () {
    this.countEl.textContent = this.notes.length + ' 个音符';
    this.durEl.textContent = A.fmtTime(this.duration);
    this.timeEl.textContent = A.fmtTimeMs(this.playing ? this.cursor : this.cursor);
  };

  Editor.prototype.draw = function () {
    var ctx = this.ctx, W = this.W, H = this.H;
    if (!W) return;
    ctx.clearRect(0, 0, W, H);

    // background
    var g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, 'rgba(8,10,24,0.92)');
    g.addColorStop(1, 'rgba(5,6,14,0.92)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);

    var laneH = this.laneH, ruler = this.RULER;

    // lanes
    for (var i = 0; i < A.LANES; i++) {
      var y = ruler + laneH * i;
      var rgb = A.LANE_COLORS_RGB[i];
      ctx.fillStyle = 'rgba(' + rgb.join(',') + ',0.045)';
      ctx.fillRect(0, y, W, laneH);
      ctx.strokeStyle = 'rgba(255,255,255,0.06)';
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke();
    }

    // ruler + beat grid
    ctx.fillStyle = 'rgba(255,255,255,0.03)';
    ctx.fillRect(0, 0, W, ruler);
    ctx.font = '10px system-ui, sans-serif';
    ctx.fillStyle = 'rgba(160,172,214,.7)';
    ctx.textAlign = 'left';
    var t0 = Math.floor(this.viewStart);
    var t1 = this.viewStart + W / PX_PER_SEC;
    for (var t = t0; t <= t1; t++) {
      var x = this.timeToX(t);
      ctx.strokeStyle = 'rgba(255,255,255,0.10)';
      ctx.beginPath(); ctx.moveTo(x, ruler); ctx.lineTo(x, H); ctx.stroke();
      if (x + 26 < W) ctx.fillText(t + 's', x + 3, 14);
    }
    // half-second lines
    ctx.strokeStyle = 'rgba(255,255,255,0.05)';
    for (var t2 = t0; t2 <= t1; t2 += 0.5) {
      var x2 = this.timeToX(t2);
      ctx.beginPath(); ctx.moveTo(x2, ruler); ctx.lineTo(x2, H); ctx.stroke();
    }

    // notes
    for (var n = 0; n < this.notes.length; n++) {
      var note = this.notes[n];
      var nx = this.timeToX(note[0] / 1000);
      if (nx > W + 20 || nx + (note[3] / 1000) * PX_PER_SEC < -40) continue;
      var ny = ruler + laneH * note[1];
      var nh = laneH - 8;
      var nw = Math.max(5, (note[3] / 1000) * PX_PER_SEC);
      var rgb2 = A.LANE_COLORS_RGB[note[1]];
      ctx.fillStyle = 'rgba(' + rgb2.join(',') + ',' + (note[2] ? 0.75 : 0.95) + ')';
      ctx.beginPath();
      ctx.roundRect(nx, ny + 4, nw, nh, 6);
      ctx.fill();
      // holds get a lit bar at both ends so head and tail read at a glance
      if (note[2]) {
        ctx.save();
        ctx.shadowBlur = 8;
        ctx.shadowColor = 'rgba(' + rgb2.join(',') + ',.9)';
        ctx.fillStyle = 'rgba(255,255,255,.85)';
        ctx.beginPath(); ctx.roundRect(nx + 1.5, ny + 7, 2.5, nh - 6, 1.5); ctx.fill();
        ctx.beginPath(); ctx.roundRect(nx + nw - 4, ny + 7, 2.5, nh - 6, 1.5); ctx.fill();
        ctx.restore();
      }
      if (n === this.selected) {
        ctx.strokeStyle = '#fff';
        ctx.lineWidth = 2;
        ctx.beginPath(); ctx.roundRect(nx - 2, ny + 2, nw + 4, nh + 4, 8); ctx.stroke();
      }
    }

    // live recording ghosts
    for (var lane in this.pads) {
      var p = this.pads[lane];
      var gt = this.playing ? this.audio.now() : this.cursor;
      var gx = this.timeToX(p.t);
      var gyy = ruler + laneH * p.lane;
      var gw = Math.max(5, (gt - p.t) * PX_PER_SEC);
      var grgb = A.LANE_COLORS_RGB[p.lane];
      ctx.fillStyle = 'rgba(' + grgb.join(',') + ',0.45)';
      ctx.beginPath(); ctx.roundRect(gx, gyy + 4, gw, laneH - 8, 6); ctx.fill();
    }

    // playhead
    var px = this.timeToX(this.cursor);
    ctx.save();
    ctx.shadowBlur = 18; ctx.shadowColor = 'rgba(167,139,250,.9)';
    ctx.fillStyle = 'rgba(255,255,255,.9)';
    ctx.fillRect(px - 1, ruler - 4, 2, H - ruler + 4);
    ctx.restore();
    ctx.beginPath();
    ctx.moveTo(px - 6, ruler - 10); ctx.lineTo(px + 6, ruler - 10); ctx.lineTo(px, ruler - 2);
    ctx.closePath();
    ctx.fillStyle = '#c4b5fd'; ctx.fill();

    // recording badge
    if (this.recording) {
      ctx.beginPath();
      ctx.arc(W - 26, 26, 6, 0, Math.PI * 2);
      ctx.fillStyle = '#fb7185';
      ctx.fill();
      ctx.font = '600 10px system-ui, sans-serif';
      ctx.fillStyle = 'rgba(254,205,211,.9)';
      ctx.textAlign = 'right';
      ctx.fillText('REC', W - 38, 30);
    }
  };

  /* ---------------- save / export ---------------- */
  Editor.prototype.openSave = function () {
    var self = this;
    if (!this.notes.length) { A.toast('谱面是空的，先录几个音符吧'); return; }
    A.modal({
      title: '保存谱面',
      body: '为你的谱面取个名字，并选择难度等级。',
      okText: '保存',
      slot: '<input id="save-name" maxlength="24" placeholder="谱面名称" value="' +
        (self.chartTitle || '').replace(/"/g, '&quot;') + '">' +
        '<div class="diff-row" style="margin-top:6px">' +
        '<button class="diff-pill" data-sd="easy">EASY 3</button>' +
        '<button class="diff-pill" data-sd="normal">NORMAL 6</button>' +
        '<button class="diff-pill" data-sd="hard">HARD 9</button></div>',
      onMount: function (slot) {
        A.$$('[data-sd]', slot).forEach(function (b) {
          b.classList.toggle('is-on', b.dataset.sd === self.diff);
          b.addEventListener('click', function () {
            self.diff = b.dataset.sd;
            self.level = { easy: 3, normal: 6, hard: 9 }[self.diff];
            A.$$('[data-sd]', slot).forEach(function (x) { x.classList.remove('is-on'); });
            b.classList.add('is-on');
          });
        });
      },
      onOk: function () {
        var name = (A.$('#save-name').value || '').trim() || '未命名的谱面';
        self.save(name);
      }
    });
  };

  Editor.prototype.save = function (name) {
    var chart = {
      id: this.editingId || ('c_' + A.uid()),
      title: name,
      artist: this.currentSong ? this.currentSong.artist : '自制',
      diff: this.diff,
      level: this.level,
      audio: this.currentSong ? { type: this.currentSong.type, id: this.currentSong.id } : null,
      duration: Math.round(this.duration * 1000) / 1000,
      bpm: this.currentSong ? this.currentSong.bpm || 0 : 0,
      notes: this.notes.map(function (n) { return [Math.round(n[0]), n[1], n[2], Math.round(n[3])]; })
    };
    if (!chart.audio) { A.toast('请先选择曲目或导入音频'); return; }
    A.saveChart(chart);
    this.editingId = chart.id;
    this.chartTitle = name;
    this.titleEl.textContent = name;
    A.toast('已保存：' + name);
    if (this.onSaved) this.onSaved();
  };

  Editor.prototype.exportJSON = function () {
    var chart = {
      title: this.chartTitle || '自制谱面',
      artist: this.currentSong ? this.currentSong.artist : '自制',
      diff: this.diff, level: this.level,
      audio: this.currentSong ? { type: this.currentSong.type, id: this.currentSong.id } : null,
      duration: Math.round(this.duration * 1000) / 1000,
      bpm: this.currentSong ? this.currentSong.bpm || 0 : 0,
      notes: this.notes
    };
    var json = JSON.stringify(chart, null, 1);
    A.modal({
      title: '导出谱面',
      body: '复制下面的 JSON 保存，或直接下载文件。',
      okText: '下载 .json',
      cancelText: '关闭',
      slot: '<textarea id="export-json" readonly>' + json.replace(/</g, '&lt;') + '</textarea>',
      onOk: function () {
        try {
          var blob = new Blob([json], { type: 'application/json' });
          var a = document.createElement('a');
          a.href = URL.createObjectURL(blob);
          a.download = (chart.title || 'angelox-chart') + '.json';
          document.body.appendChild(a);
          a.click();
          setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
          A.toast('已导出');
        } catch (e) { A.toast('请手动复制 JSON'); }
      }
    });
    setTimeout(function () {
      var ta = A.$('#export-json');
      if (ta) ta.select();
    }, 60);
  };

  Editor.prototype.importJSON = function (text) {
    try {
      var data = JSON.parse(text);
      if (!data || !data.notes) throw new Error('bad');
      this.pause();
      this.notes = A.foldNotes(data.notes.map(function (n) { return [+n[0], +n[1], +n[2], +n[3] || 0]; }));
      this.sortNotes();
      this.history = [];
      this.selected = -1;
      this.diff = data.diff || 'hard';
      this.level = data.level || 9;
      this.chartTitle = data.title || '导入的谱面';
      this.titleEl.textContent = this.chartTitle;
      this.subEl.textContent = '导入 · ' + this.notes.length + ' 个音符';
      this.updateDiffPills();
      this._refresh();
      A.toast('导入成功：' + this.notes.length + ' 个音符');
    } catch (e) {
      A.toast('JSON 格式不正确');
    }
  };

  Editor.prototype.testPlay = function () {
    if (!this.notes.length) { A.toast('先录一些音符'); return; }
    var chart = {
      title: this.chartTitle || '自制谱面',
      artist: this.currentSong ? this.currentSong.artist : '自制',
      diff: this.diff, level: this.level,
      audio: this.currentSong ? this.currentSong.type + ':' + this.currentSong.id : null,
      duration: this.duration || 0,
      notes: this.notes
    };
    this.pause();
    this.onPlayTest(chart);
  };

  A.Editor = Editor;

})(window);
