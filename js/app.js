/* ============================================================
   Angelox · app shell (screens, library, game flow)
   ============================================================ */
(function (w) {
  'use strict';
  var A = w.AX;

  A.BUILTIN = (w.ANGELOX_BUILTIN || []).slice();

  var UI = {
    screen: null,
    game: null,
    editor: null,
    song: null,
    diff: 'normal',
    lastGame: null,
    aurora: null
  };

  /* ---------------- screen router ---------------- */
  function show(id) {
    var target = A.$('#screen-' + id);
    if (!target) return;
    A.$$('.screen').forEach(function (s) {
      if (s === target) return;
      if (s.classList.contains('is-active')) {
        s.classList.add('is-leaving');
        s.classList.remove('is-active');
        setTimeout(function () { s.classList.remove('is-leaving'); }, 380);
      }
    });
    target.classList.add('is-active');
    if (UI.screen && UI.screen !== id) {
      if (id === 'select') renderSongs();
      if (id === 'charts') renderMyCharts();
    }
    UI.screen = id;
  }

  /* ---------------- home stats ---------------- */
  function refreshHomeStats() {
    var charts = A.getCharts();
    var best = 0;
    A.BUILTIN.forEach(function (s) { best = Math.max(best, A.bestScore(s.id)); });
    charts.forEach(function (c) { best = Math.max(best, A.bestScore(c.id)); });
    A.$('#foot-songs').textContent = A.BUILTIN.length;
    A.$('#foot-score').textContent = best ? A.padScore(best) : 0;
    A.$('#foot-charts').textContent = charts.length;
    var ver = A.$('#app-version');
    if (ver) ver.textContent = 'v' + A.VERSION;
  }

  /* ---------------- song select ---------------- */
  function songCard(song) {
    var card = document.createElement('div');
    card.className = 'song-card';
    card.dataset.id = song.id;
    var best = A.bestScore(song.id);
    card.innerHTML =
      '<img src="' + (song.cover || '') + '" alt="">' +
      '<div class="card-fade"></div>' +
      '<div class="card-text"><strong>' + esc(song.title) + '</strong><span>' + esc(song.artist || '') + '</span></div>' +
      (best ? '<div class="card-best">' + A.padScore(best) + '</div>' : '');
    card.addEventListener('click', function () { selectSong(song); });
    return card;
  }

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) {
      return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c];
    });
  }

  function renderSongs() {
    var list = A.$('#song-list');
    list.innerHTML = '';
    A.BUILTIN.forEach(function (song) { list.appendChild(songCard(song)); });
    A.$('#select-sub').textContent = A.BUILTIN.length + ' tracks · ' + A.KEY_MODE + ' keys · ' + A.getCharts().length + ' custom';
    if (!UI.song) selectSong(A.BUILTIN[0]);
    else {
      var card = A.$('.song-card[data-id="' + UI.song.id + '"]');
      if (card) card.classList.add('is-on');
      renderDetail();
    }
  }

  function selectSong(song) {
    UI.song = song;
    A.$$('.song-card').forEach(function (c) {
      c.classList.toggle('is-on', c.dataset.id === song.id);
    });
    // keep difficulty if available
    if (!song.charts[UI.diff]) UI.diff = Object.keys(song.charts)[0];
    renderDetail();
  }

  function renderDetail() {
    var s = UI.song;
    if (!s) return;
    A.$('#detail-title').textContent = s.title;
    A.$('#detail-artist').textContent = s.artist || '';
    A.$('#detail-bpm').textContent = s.bpm ? (Math.round(s.bpm) + '') : '—';
    A.$('#detail-dur').textContent = A.fmtTime(s.duration);
    var notes = s.charts[UI.diff] ? s.charts[UI.diff].notes.length : (s.noteCount ? s.noteCount[UI.diff] : 0);
    A.$('#detail-notes').textContent = notes;

    var row = A.$('#diff-row');
    row.innerHTML = '';
    ['easy', 'normal', 'hard'].forEach(function (d) {
      if (!s.charts[d]) return;
      var b = document.createElement('button');
      b.className = 'diff-pill' + (d === UI.diff ? ' is-on' : '');
      b.textContent = d.toUpperCase() + ' ' + (s.charts[d].level || 0);
      b.addEventListener('click', function () {
        UI.diff = d;
        renderDetail();
      });
      row.appendChild(b);
    });
    A.$('#speed-val').textContent = A.settings.speed.toFixed(1);
    renderRecords(s);
  }

  function renderRecords(song) {
    var box = A.$('#song-records');
    if (!box) return;
    box.innerHTML = '';
    var scores = A.getScores()[song.id] || {};
    ['easy', 'normal', 'hard'].forEach(function (d) {
      if (!song.charts[d]) return;
      var rec = scores[d];
      var el = document.createElement('div');
      el.className = 'rec-item' + (rec ? '' : ' is-empty');
      el.innerHTML = '<label>' + d.toUpperCase() + ' ' + (song.charts[d].level || '') + '</label>' +
        '<b>' + (rec ? A.padScore(rec.score) + '<span class="rank-mini">' + (rec.rank || '') + '</span>' : '尚未挑战') + '</b>';
      box.appendChild(el);
    });
  }

  /* ---------------- my charts ---------------- */
  function renderMyCharts() {
    var charts = A.getCharts();
    var list = A.$('#chart-list');
    list.innerHTML = '';
    A.$('#charts-empty').style.display = charts.length ? 'none' : '';
    A.$('#charts-sub').textContent = charts.length + ' 个自制谱面';
    charts.forEach(function (c, i) {
      var item = document.createElement('div');
      item.className = 'chart-item';
      var best = A.bestScore(c.id);
      item.innerHTML =
        '<div class="ci-idx">' + (i + 1) + '</div>' +
        '<div class="ci-text"><strong>' + esc(c.title) + '</strong>' +
        '<span>' + (c.diff || 'hard').toUpperCase() + ' ' + (c.level || 9) + ' · ' + (c.notes ? c.notes.length : 0) + ' 音符 · ' + A.fmtTime(c.duration) +
        (best ? ' · BEST ' + A.padScore(best) : '') + '</span></div>' +
        '<div class="ci-actions">' +
        '<button data-act="play">试玩</button>' +
        '<button data-act="edit">编辑</button>' +
        '<button data-act="export">导出</button>' +
        '<button data-act="del" class="ci-del">删除</button>' +
        '</div>';
      item.querySelector('[data-act="play"]').addEventListener('click', function () { playCustom(c); });
      item.querySelector('[data-act="edit"]').addEventListener('click', function () { editCustom(c); });
      item.querySelector('[data-act="export"]').addEventListener('click', function () { exportCustom(c); });
      item.querySelector('[data-act="del"]').addEventListener('click', function () {
        A.modal({
          title: '删除谱面', body: '“' + esc(c.title) + '”将被删除，无法恢复。', okText: '删除',
          onOk: function () {
            A.removeChart(c.id);
            renderMyCharts();
            refreshHomeStats();
            A.toast('已删除');
          }
        });
      });
      list.appendChild(item);
    });
  }

  /* ---------------- custom audio ---------------- */
  function audioUrlFor(chart) {
    if (!chart || !chart.audio) return Promise.resolve(null);
    if (chart.audio.type === 'builtin') {
      var s = A.BUILTIN.find(function (x) { return x.id === chart.audio.id; });
      return Promise.resolve(s ? s.audio : null);
    }
    return A.getAudio(chart.audio.id).then(function (blob) {
      return blob ? URL.createObjectURL(blob) : null;
    });
  }

  function playCustom(chart) {
    audioUrlFor(chart).then(function (url) {
      if (!url) { A.toast('找不到该谱面的音频'); return; }
      var song = {
        id: chart.id, title: chart.title, artist: chart.artist || '自制',
        audio: url, duration: chart.duration, bpm: chart.bpm || 0, cover: '',
        charts: {}
      };
      song.charts[chart.diff || 'hard'] = { level: chart.level || 9, notes: chart.notes };
      UI.diff = chart.diff || 'hard';
      startGame(song, UI.diff, true);
    });
  }

  function editCustom(chart) {
    audioUrlFor(chart).then(function (url) {
      openEditor(function (ed) {
        ed.loadChart(chart, url);
        if (url && chart.audio.type === 'custom') {
          var c = { id: chart.audio.id, name: chart.title + '.mp3', url: url };
          if (!ed.customAudio.some(function (x) { return x.id === c.id; })) ed.customAudio.push(c);
        }
      });
    });
  }

  /* ---------------- chart import / export ---------------- */
  function exportCustom(chart) {
    if (!chart) return;
    A.toast('正在打包谱面…');
    A.IO.exportChart(chart).then(function (r) {
      if (r.path) A.toast('已导出到 ' + r.path);
      else A.toast('已导出 ' + r.name);
    }).catch(function (e) {
      A.toast('导出失败：' + (e && e.message ? e.message : '未知错误'));
    });
  }

  function importChartFile(file) {
    if (!file) return;
    A.toast('正在解析谱面…');
    A.IO.importFile(file).then(function (res) {
      if (res.warnings && res.warnings.length) A.toast(res.warnings[0]);

      var commit = function (id) {
        var chart = {
          id: id,
          title: res.title,
          artist: res.artist,
          diff: res.diff,
          level: res.level,
          bpm: res.bpm,
          duration: res.duration,
          notes: res.notes,
          audio: res.builtinAudio ? { type: 'builtin', id: res.builtinAudio } : null
        };
        var done = function () {
          A.saveChart(chart);
          renderMyCharts();
          refreshHomeStats();
          A.toast('已导入“' + chart.title + '” · ' + chart.notes.length + ' 音符');
        };
        if (res.audio && res.audio.blob) {
          var aid = 'au_' + A.uid();
          A.putAudio(aid, res.audio.blob).then(function () {
            chart.audio = { type: 'custom', id: aid };
            done();
          }).catch(function () { done(); });
        } else done();
      };

      var same = A.getCharts().filter(function (c) {
        return c.title === res.title && (c.diff || 'hard') === res.diff;
      })[0];

      if (same) {
        A.modal({
          title: '已存在同名谱面',
          body: '“' + esc(res.title) + '”（' + res.diff.toUpperCase() + ' ' + res.level + '）已经在列表里了。',
          okText: '覆盖它',
          cancelText: '存为副本',
          onOk: function () { commit(same.id); },
          onCancel: function () { commit(A.uid()); }
        });
      } else commit(A.uid());
    }).catch(function (e) {
      A.toast('导入失败：' + (e && e.message ? e.message : '文件无法识别'));
    });
  }

  /* ---------------- game flow ---------------- */
  function startGame(song, diffKey, isCustom) {
    var chart = song.charts[diffKey];
    if (!chart) { A.toast('该曲目没有这个难度的谱面'); return; }
    A.$('#game-layer').classList.add('is-open');
    A.$('#hud-song').textContent = song.title;
    A.$('#hud-diff').textContent = diffKey.toUpperCase() + ' ' + (chart.level || '');
    A.$('#pause-overlay').classList.remove('is-open');
    A.$('#game-progress').style.width = '0%';

    var g = new A.Game(A.$('#game-canvas'), song, diffKey, {
      speed: A.settings.speed,
      offset: A.settings.offset,
      volume: A.settings.volume,
      hitsound: !!+A.settings.hitsound,
      autoStart: true,
      onScore: function (st) {
        A.$('#hud-score').textContent = A.padScore(st.score);
        A.$('#game-progress').style.width = (st.progress * 100).toFixed(1) + '%';
      },
      onEnd: function (res) {
        setTimeout(function () { finishGame(song, diffKey, res); }, 320);
      }
    });
    UI.game = g;
    // we are inside the START tap/click here -> unlock audio for mobile
    g.unlock();
    UI.lastGame = { song: song, diff: diffKey, custom: isCustom };
    countdown();
  }

  function countdown() {
    var el = A.$('#countdown');
    var span = el.querySelector('span');
    var steps = ['3', '2', '1', 'GO'];
    el.classList.add('is-open');
    var i = 0;
    function tick() {
      if (i >= steps.length) { el.classList.remove('is-open'); return; }
      span.textContent = steps[i];
      span.style.animation = 'none';
      void span.offsetWidth;
      span.style.animation = '';
      i++;
      setTimeout(tick, i === steps.length ? 420 : 800);
    }
    tick();
  }

  // full combo = not a single miss; an empty chart (nothing judged) never counts
  function renderFc(on) {
    var wrap = A.$('.result-wrap');
    var flare = A.$('#fc-flare');
    if (!wrap || !flare) return;
    wrap.classList.toggle('is-fc', !!on);
    flare.classList.remove('is-on');
    A.$$('.fc-spark', flare).forEach(function (n) { n.parentNode.removeChild(n); });
    if (!on) return;
    for (var i = 0; i < 18; i++) {
      var s = document.createElement('i');
      s.className = 'fc-spark';
      s.style.setProperty('--a', (i * 20 + Math.random() * 12).toFixed(1) + 'deg');
      s.style.setProperty('--d', (64 + Math.random() * 52).toFixed(0) + 'px');
      s.style.animationDelay = (0.05 + Math.random() * 0.3).toFixed(2) + 's';
      flare.appendChild(s);
    }
    void flare.offsetWidth;            // restart the rings/sparks on a retry
    flare.classList.add('is-on');
  }

  function finishGame(song, diffKey, res) {
    if (UI.game) { UI.game.stop(); UI.game = null; }
    A.$('#game-layer').classList.remove('is-open');

    var rank = A.rankOf(res.acc);
    A.$('#rank-letter').textContent = rank;
    var badge = A.$('#rank-badge');
    badge.className = 'rank-badge rank-' + rank;
    var c = res.counts;
    renderFc(c.miss === 0 && (c.perfect + c.great + c.good) > 0);
    A.$('#result-title').textContent = song.title + ' · ' + diffKey.toUpperCase() + ' ' +
      (song.charts[diffKey] ? song.charts[diffKey].level : '');
    A.$('#result-sub').textContent = song.artist || '';
    A.$('#result-score').textContent = A.padScore(res.score);
    A.$('#res-perfect').textContent = res.counts.perfect;
    A.$('#res-great').textContent = res.counts.great;
    A.$('#res-good').textContent = res.counts.good;
    A.$('#res-miss').textContent = res.counts.miss;
    A.$('#res-acc').textContent = (res.acc * 100).toFixed(2) + '%';
    A.$('#res-combo').textContent = res.maxCombo;
    A.$('#res-speed').textContent = A.settings.speed.toFixed(1);

    if (song.id !== 'test') {
      A.setScore(song.id, diffKey, { score: res.score, acc: res.acc, rank: rank, combo: res.maxCombo });
    }
    refreshHomeStats();
    show('result');
  }

  function quitGame() {
    if (UI.game) { UI.game.stop(); UI.game = null; }
    A.$('#game-layer').classList.remove('is-open');
    A.$('#pause-overlay').classList.remove('is-open');
    show('select');
  }

  /* ---------------- editor ---------------- */
  function openEditor(mount) {
    show('editor');
    if (!UI.editor) {
      UI.editor = new A.Editor({
        onPlayTest: function (chart) {
          var url = UI.editor.customAudio.find(function (c) { return c.id === (chart.audio || '').split(':')[1]; });
          var src = null;
          var key = (chart.audio || '').split(':');
          if (key[0] === 'builtin') {
            var s = A.BUILTIN.find(function (x) { return x.id === key[1]; });
            src = s ? s.audio : null;
          } else if (url) src = url.url;
          if (!src) { A.toast('音频未就绪'); return; }
          var song = {
            id: 'test', title: chart.title, artist: chart.artist,
            audio: src, duration: chart.duration, bpm: chart.bpm, cover: '',
            charts: {}
          };
          song.charts[chart.diff] = { level: chart.level, notes: chart.notes };
          UI.diff = chart.diff;
          startGame(song, chart.diff, true);
        }
      });
      UI.editor.onSaved = function () { renderMyCharts(); refreshHomeStats(); };
      UI.editor.setLibrary();
    }
    if (mount) mount(UI.editor);
  }

  function newChart() {
    openEditor(function (ed) {
      ed.editingId = null;
      ed.chartTitle = '';
      ed.notes = []; ed.history = []; ed.selected = -1;
      ed.hint.classList.remove('is-hidden');
      ed.setLibrary();
      if (!ed.songSel.value && A.BUILTIN[0]) ed.songSel.value = 'builtin:' + A.BUILTIN[0].id;
      ed.loadSong(ed.songSel.value || ('builtin:' + A.BUILTIN[0].id));
    });
  }

  /* ---------------- custom audio import ---------------- */
  function importAudio(file) {
    if (!file) return;
    var id = 'au_' + A.uid();
    var blob = file.slice(0, file.size, file.type || 'audio/mpeg');
    A.putAudio(id, blob).then(function () {
      var url = URL.createObjectURL(blob);
      openEditor(function (ed) {
        ed.customAudio.push({ id: id, name: file.name, url: url });
        ed.editingId = null;
        ed.setLibrary();
        ed.songSel.value = 'custom:' + id;
        ed.loadSong('custom:' + id);
      });
      A.toast('已导入音频：' + file.name);
    }).catch(function () {
      // fallback: session only
      var url2 = URL.createObjectURL(blob);
      openEditor(function (ed) {
        ed.customAudio.push({ id: id, name: file.name, url: url2 });
        ed.setLibrary();
        ed.loadSong('custom:' + id);
      });
      A.toast('音频已载入（本次会话有效）');
    });
  }

  /* ---------------- key binding ui ---------------- */
  function paintKeyUI() {
    var kk = A.$('#set-keys'), kks = A.$('#set-keys-sub');
    var lab = A.KEY_LABELS.join(' / ');
    var custom = !!A.customBind(A.KEY_MODE);
    if (kk) kk.textContent = A.KEY_MODE + 'K';
    if (kks) {
      kks.textContent = lab +
        (custom ? '　自定义键位'
          : (A.KEY_MODE === 4 ? '　方向键也行' : '　D / F 也行')) +
        (A.KEY_MODE === 4 ? '　手机上直接点按四条轨道' : '　手机上直接点按左右轨道');
    }
    var bs = A.$('#set-bind-sub');
    if (bs) bs.textContent = lab + '（' + A.KEY_MODE + 'K）';
  }

  // one key per lane, captured straight from the keyboard: click a cell, press a
  // key, and a collision swaps the two lanes so no key ever feeds two lanes.
  function openKeyBind() {
    var modalEl = A.$('#modal');
    var mode = A.KEY_MODE;
    var dflt = A.LANE_SET[mode].keys.slice();
    var cur = A.KEYS.slice();
    var listen = -1;
    var cells = [];

    function paint() {
      cells.forEach(function (c, i) {
        var b = c.querySelector('b');
        if (b) b.textContent = i === listen ? '按键…' : A.keyName(cur[i]);
        c.classList.toggle('is-listen', i === listen);
      });
    }
    function detach() {
      w.removeEventListener('keydown', onKey, true);
      modalEl.classList.remove('is-keybind');
    }
    function onKey(e) {
      // the modal may be closed by the backdrop or the cancel chip, and neither
      // path is guaranteed to fire our callbacks first — self-check and bail out
      if (!modalEl.classList.contains('is-open') || !modalEl.classList.contains('is-keybind')) {
        detach();
        return;
      }
      if (listen < 0) return;
      if (e.code === 'Escape') { listen = -1; paint(); e.preventDefault(); return; }
      if (e.code === 'Delete' || e.code === 'Backspace') {
        cur[listen] = dflt[listen]; listen = -1; paint(); e.preventDefault(); return;
      }
      // bare modifiers / lock keys are not usable as a lane key
      if (!e.code || /^(Shift|Control|Alt|Meta|CapsLock|Tab|OS)/.test(e.code)) return;
      e.preventDefault();
      e.stopPropagation();
      var other = cur.indexOf(e.code);
      if (other >= 0 && other !== listen) cur[other] = cur[listen];
      cur[listen] = e.code;
      listen = -1;
      paint();
    }

    var slot =
      '<div class="bind-grid">' + cur.map(function (code, lane) {
        return '<button type="button" class="bind-cell" data-lane="' + lane + '">' +
          '<label>轨道 ' + (lane + 1) + '</label><b>' + A.keyName(code) + '</b></button>';
      }).join('') + '</div>' +
      '<div class="bind-tip">点一格，再按下想用的键；撞键会自动互换，Del 恢复该轨默认。</div>' +
      '<button type="button" class="btn btn-chip" id="bind-reset">全部恢复默认</button>';

    A.modal({
      title: '调整键位 · ' + mode + 'K',
      body: '<span style="color:#8f99c3">这里改的是键盘映射；手机上手势直接点按轨道，不受影响。</span>',
      slot: slot,
      okText: '保存',
      onOk: function () {
        var custom = cur.join('|') === dflt.join('|') ? null : cur.slice();
        A.setKeyBind(mode, custom);
        detach();
        paintKeyUI();
        if (UI.editor) UI.editor.refreshKeys();
        var sel = A.$('#select-sub');
        if (sel) sel.textContent = A.BUILTIN.length + ' tracks · ' + A.KEY_MODE + ' keys · ' + A.getCharts().length + ' custom';
        A.toast((custom ? '键位已保存 · ' : '已恢复默认键位 · ') + A.KEY_LABELS.join(' / '));
      },
      onCancel: detach,
      onMount: function (s) {
        cells = A.$$('.bind-cell', s);
        cells.forEach(function (c, i) {
          c.addEventListener('click', function (e) {
            e.preventDefault();
            listen = i; paint();
          });
        });
        var rs = A.$('#bind-reset', s);
        if (rs) rs.addEventListener('click', function () { cur = dflt.slice(); listen = -1; paint(); });
        modalEl.classList.add('is-keybind');
        w.addEventListener('keydown', onKey, true);
        paint();
      }
    });
  }

  /* ---------------- settings ---------------- */
  function bindSettings() {
    var s = A.settings;

    var off = A.$('#set-offset'), offv = A.$('#set-offset-val');
    off.value = s.offset; offv.textContent = s.offset + ' ms';
    off.addEventListener('input', function () {
      s.offset = +off.value; offv.textContent = s.offset + ' ms'; A.saveSettings();
    });

    var sp = A.$('#set-speed'), spv = A.$('#set-speed-val');
    sp.value = s.speed; spv.textContent = s.speed.toFixed(1) + '×';
    sp.addEventListener('input', function () {
      s.speed = +sp.value; spv.textContent = s.speed.toFixed(1) + '×'; A.saveSettings();
    });

    var vo = A.$('#set-vol'), vov = A.$('#set-vol-val');
    vo.value = s.volume; vov.textContent = s.volume + '%';
    vo.addEventListener('input', function () {
      s.volume = +vo.value; vov.textContent = s.volume + '%'; A.saveSettings();
    });

    var hs = A.$('#set-hitsound');
    if (hs) {
      var paintHs = function () { hs.textContent = +s.hitsound ? '开' : '关'; };
      paintHs();
      hs.addEventListener('click', function () {
        s.hitsound = +s.hitsound ? 0 : 1; paintHs(); A.saveSettings();
      });
    }

    var kk = A.$('#set-keys');
    if (kk) {
      paintKeyUI();
      kk.addEventListener('click', function () {
        var mode = A.KEY_MODE === 4 ? 2 : 4;
        s.keys = mode;
        A.setKeyMode(mode);
        A.saveSettings();
        paintKeyUI();
        if (UI.editor) UI.editor.refreshKeys();
        var sel = A.$('#select-sub');
        if (sel) sel.textContent = A.BUILTIN.length + ' tracks · ' + A.KEY_MODE + ' keys · ' + A.getCharts().length + ' custom';
        A.toast(mode === 4 ? '已切到 4K · ' + A.KEY_LABELS.join(' ') : '已切到 2K · ' + A.KEY_LABELS.join(' '));
      });
    }

    var bk = A.$('#set-bind');
    if (bk) bk.addEventListener('click', openKeyBind);

    A.$('#set-reset').addEventListener('click', function () {
      A.modal({
        title: '重置全部数据',
        body: '将清除成绩、设置与自制谱面，且不可恢复。',
        okText: '重置',
        onOk: function () { A.resetAll(); location.reload(); }
      });
    });
  }

  /* ---------------- aurora background ---------------- */
  function initAurora() {
    var cv = A.$('#aurora');
    var ctx = cv.getContext('2d');
    var dpr = Math.min(w.devicePixelRatio || 1, 2);
    var W, H, dots = [];

    function resize() {
      W = cv.clientWidth; H = cv.clientHeight;
      cv.width = W * dpr; cv.height = H * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
    resize();
    w.addEventListener('resize', resize);

    for (var i = 0; i < 46; i++) {
      dots.push({
        x: Math.random(), y: Math.random(),
        r: 0.6 + Math.random() * 1.8,
        s: 0.02 + Math.random() * 0.08,
        a: 0.15 + Math.random() * 0.5,
        hue: Math.random() > 0.5 ? '167,139,250' : '125,211,252'
      });
    }

    var t = 0;
    function draw() {
      t += 0.006;
      ctx.clearRect(0, 0, W, H);
      // soft blobs
      var blobs = [
        { x: W * (0.2 + Math.sin(t) * 0.08), y: H * (0.18 + Math.cos(t * 1.3) * 0.06), r: W * 0.55, c: '124,58,237' },
        { x: W * (0.85 + Math.cos(t * 0.8) * 0.07), y: H * (0.12 + Math.sin(t) * 0.05), r: W * 0.45, c: '14,165,233' },
        { x: W * (0.5 + Math.sin(t * 0.7) * 0.1), y: H * (1.02 + Math.cos(t) * 0.04), r: W * 0.5, c: '244,114,182' }
      ];
      blobs.forEach(function (b) {
        var g = ctx.createRadialGradient(b.x, b.y, 0, b.x, b.y, b.r);
        g.addColorStop(0, 'rgba(' + b.c + ',0.16)');
        g.addColorStop(0.6, 'rgba(' + b.c + ',0.05)');
        g.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, W, H);
      });
      // stars
      dots.forEach(function (d) {
        d.y -= d.s * 0.0016;
        if (d.y < -0.02) { d.y = 1.02; d.x = Math.random(); }
        var tw = 0.5 + 0.5 * Math.sin(t * 40 + d.x * 20);
        ctx.beginPath();
        ctx.arc(d.x * W, d.y * H, d.r, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(' + d.hue + ',' + (d.a * tw).toFixed(3) + ')';
        ctx.fill();
      });
      requestAnimationFrame(draw);
    }
    draw();
  }

  /* ---------------- 5+ App integration ---------------- */
  function initPlus() {
    if (!w.plus) { document.addEventListener('plusready', initPlus, false); return; }
    try {
      plus.navigator.setStatusBarStyle('light');
      plus.navigator.setStatusBarBackground('#06070f');
      plus.screen.lockOrientation('portrait-primary');
    } catch (e) {}
    plus.key.addEventListener('backbutton', function () {
      if (A.$('#modal').classList.contains('is-open')) { A.closeModal(); return; }
      if (A.$('#game-layer').classList.contains('is-open')) {
        if (A.$('#pause-overlay').classList.contains('is-open')) { UI.lastGame = null; quitGame(); }
        else A.$('#btn-pause').click();
        return;
      }
      if (UI.screen === 'home') { plus.runtime.quit(); return; }
      if (UI.screen === 'editor' && UI.editor) UI.editor.pause();
      show('home');
    });
  }

  /* ---------------- update check ---------------- */
  // GET A.VERSION_URL -> "1.0.2" | "1.0.2|120" | {"version":"1.0.2","code":120,"url":"...","notes":"..."}
  // any failure is silent: a game that cannot reach its release feed must still start.
  function cmpVersion(a, b) {
    var pa = String(a || '').replace(/^v/i, '').split('.');
    var pb = String(b || '').replace(/^v/i, '').split('.');
    var n = Math.max(pa.length, pb.length);
    for (var i = 0; i < n; i++) {
      var x = parseInt(pa[i], 10) || 0, y = parseInt(pb[i], 10) || 0;
      if (x !== y) return x > y ? 1 : -1;
    }
    return 0;
  }

  function parseRelease(txt) {
    txt = String(txt == null ? '' : txt).trim();
    if (!txt) return null;
    if (txt.charAt(0) === '{') {
      try {
        var o = JSON.parse(txt);
        return {
          version: String(o.version || o.name || '').replace(/^v/i, ''),
          code: parseInt(o.code, 10) || 0,
          url: o.url || '',
          notes: o.notes || o.changelog || ''
        };
      } catch (e) { return null; }
    }
    var parts = txt.split(/[|,\s]+/).filter(Boolean);
    return {
      version: (parts[0] || '').replace(/^v/i, ''),
      code: parseInt(parts[1], 10) || 0,
      url: parts[2] || '',
      notes: ''
    };
  }

  function openSite(url) {
    url = url || A.SITE;
    // 5+ runtime / APK shell: hand the URL to the system browser
    if (w.plus && w.plus.runtime && typeof w.plus.runtime.openURL === 'function') {
      try { w.plus.runtime.openURL(url); return; } catch (e) { }
    }
    if (typeof w.open === 'function') w.open(url, '_blank');
  }

  function promptUpdate(rel) {
    var badge = A.$('#app-version');
    if (badge) badge.classList.add('is-new');
    A.modal({
      title: '发现新版本 v' + rel.version,
      body: (rel.notes ? esc(rel.notes) + '<br>' : '') +
        '<span style="color:#8f99c3">当前版本 v' + A.VERSION + '，请前往官网下载最新版本。</span>',
      okText: '去官网更新',
      cancelText: '以后再说',
      onOk: function () { openSite(rel.url); }
    });
  }

  function checkUpdate() {
    var done = false;

    function settle(txt) {
      if (done) return;
      done = true;
      var rel = parseRelease(txt);
      if (!rel || !rel.version) return;
      var newer = (rel.code && A.VERSION_CODE)
        ? rel.code > A.VERSION_CODE
        : cmpVersion(rel.version, A.VERSION) > 0;
      if (newer) promptUpdate(rel);
    }
    function fail() { done = true; }

    function network() {
      var url = A.VERSION_URL + (A.VERSION_URL.indexOf('?') < 0 ? '?' : '&') + 't=' + Date.now();
      try {
        if (w.fetch) {
          var ctl = w.AbortController ? new w.AbortController() : null;
          var opt = { cache: 'no-store' };
          if (ctl) opt.signal = ctl.signal;
          setTimeout(function () { if (ctl && !done) ctl.abort(); }, 6000);
          w.fetch(url, opt).then(function (r) {
            if (!r || !r.ok) { fail(); return ''; }
            return r.text().then(function (t) { settle(t); }, fail);
          }, fail);
          return;
        }
      } catch (e) { /* fall through to XHR */ }

      try {
        var xhr = new XMLHttpRequest();
        xhr.open('GET', url, true);
        xhr.timeout = 6000;
        xhr.onload = function () {
          if (xhr.status >= 200 && xhr.status < 300) settle(xhr.responseText);
          else fail();
        };
        xhr.onerror = xhr.ontimeout = fail;
        xhr.send();
      } catch (e) { /* offline: nothing to do */ }
    }

    // the APK shell fetches the release file natively (a file:// page is not always
    // allowed to reach it cross-origin), so prefer its cache and only then go to HTTP
    var bridge = w.AngeloxNative;
    if (bridge && typeof bridge.getVersionText === 'function') {
      var tries = 0;
      (function poll() {
        var txt = '';
        try { txt = bridge.getVersionText() || ''; } catch (e) { txt = ''; }
        if (txt) { settle(txt); return; }
        if (++tries > 6) { network(); return; }
        setTimeout(poll, 900);
      })();
      return;
    }
    network();
  }

  /* ---------------- boot ---------------- */
  function boot() {
    initAurora();
    refreshHomeStats();
    bindSettings();

    A.$('#go-play').addEventListener('click', function () { show('select'); });
    A.$('#go-create').addEventListener('click', function () { show('charts'); });
    A.$('#go-settings').addEventListener('click', function () { show('settings'); });
    var gh = A.$('#go-github');
    if (gh) gh.addEventListener('click', function () {
      A.vibrate(6);
      openSite(A.REPO);
    });
    // any external <a> in the page (the repo link inside 关于, notes…) also goes
    // through openSite, so a WebView never navigates the game page away
    document.addEventListener('click', function (e) {
      var t = e.target;
      var a = t && t.closest ? t.closest('a[href^="http"]') : null;
      if (!a) return;
      e.preventDefault();
      openSite(a.getAttribute('href'));
    });
    A.$('#go-about').addEventListener('click', function () {
      A.modal({
        title: 'Angelox',
        body:
          '作者 Kibrel Heart；<br>' +
          '<span style="color:#8f99c3">操作：2K 用 ← / →（或 D / F），4K 用 D / F / J / K；手机上直接点按轨道；长条音符要按住到尾巴。键位数和键位都能在设置里改。</span>' +
          '<br><span style="color:#8f99c3">判定保护：按早了一点点（0.16–0.30 秒）也算数，音符到线时照记 GOOD，连击不断。</span>' +
          '<br><span style="color:#6f789e;font-size:12px">版本 v' + A.VERSION + ' · <a href="' + A.REPO + '" target="_blank" rel="noopener" style="color:#a5b0d8">GitHub 仓库</a></span>',
        hideCancel: true, okText: '我悟了'
      });
    });
    A.$('#select-new').addEventListener('click', newChart);
    A.$('#charts-new').addEventListener('click', newChart);
    A.$('#charts-import').addEventListener('click', function () { A.$('#file-chart').click(); });

    A.$$('[data-back]').forEach(function (b) {
      b.addEventListener('click', function () {
        if (UI.editor && UI.screen === 'editor') UI.editor.pause();
        show(b.dataset.back);
      });
    });

    A.$('#speed-down').addEventListener('click', function () {
      A.settings.speed = A.clamp(+(A.settings.speed - 0.1).toFixed(1), 1, 5);
      A.saveSettings(); renderDetail();
    });
    A.$('#speed-up').addEventListener('click', function () {
      A.settings.speed = A.clamp(+(A.settings.speed + 0.1).toFixed(1), 1, 5);
      A.saveSettings(); renderDetail();
    });

    A.$('#btn-play').addEventListener('click', function () {
      if (!UI.song) return;
      startGame(UI.song, UI.diff, false);
    });

    // game layer buttons
    A.$('#btn-pause').addEventListener('click', function () {
      if (!UI.game) return;
      if (UI.game.state === 'paused') { UI.game.resume(); A.$('#pause-overlay').classList.remove('is-open'); }
      else {
        UI.game.pause();
        A.$('#pause-info').textContent = '连击 ' + UI.game.combo + ' · 分数 ' + A.padScore(UI.game.score);
        A.$('#pause-overlay').classList.add('is-open');
      }
    });
    A.$('#btn-resume').addEventListener('click', function () {
      if (UI.game) UI.game.resume();
      A.$('#pause-overlay').classList.remove('is-open');
    });
    A.$('#btn-restart').addEventListener('click', function () {
      var last = UI.lastGame;
      if (UI.game) { UI.game.stop(); UI.game = null; }
      A.$('#pause-overlay').classList.remove('is-open');
      if (last) startGame(last.song, last.diff, last.custom);
    });
    A.$('#btn-quit').addEventListener('click', function () {
      UI.lastGame = null;
      quitGame();
    });

    // result
    A.$('#res-retry').addEventListener('click', function () {
      var last = UI.lastGame;
      if (!last) { show('select'); return; }
      startGame(last.song, last.diff, last.custom);
    });
    A.$('#res-select').addEventListener('click', function () { show('select'); });
    A.$('#res-home').addEventListener('click', function () { show('home'); });

    // file pickers
    A.$('#file-audio').addEventListener('change', function (e) {
      var f = e.target.files && e.target.files[0];
      e.target.value = '';
      if (f) importAudio(f);
    });
    A.$('#file-json').addEventListener('change', function (e) {
      var f = e.target.files && e.target.files[0];
      e.target.value = '';
      if (!f) return;
      var reader = new FileReader();
      reader.onload = function () {
        openEditor(function (ed) { ed.importJSON(String(reader.result)); });
      };
      reader.readAsText(f);
    });
    A.$('#ed-json').addEventListener('click', function () { A.$('#file-json').click(); });
    A.$('#file-chart').addEventListener('change', function (e) {
      var f = e.target.files && e.target.files[0];
      e.target.value = '';
      if (f) importChartFile(f);
    });

    // pause with esc
    w.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && UI.game && A.$('#game-layer').classList.contains('is-open')) {
        A.$('#btn-pause').click();
      }
    });

    // auto pause when hidden
    document.addEventListener('visibilitychange', function () {
      if (document.hidden && UI.game && UI.game.state === 'play') A.$('#btn-pause').click();
    });

    // default select song
    UI.song = A.BUILTIN[0];
    UI.diff = 'normal';
    if (UI.song && !UI.song.charts[UI.diff]) UI.diff = 'easy';
    renderSongs();
    show('home');
    A.app = UI;
    initPlus();
    checkUpdate();
  }

  if (document.readyState === 'complete' || document.readyState === 'interactive') {
    setTimeout(boot, 0);
  } else {
    document.addEventListener('DOMContentLoaded', boot);
  }

})(window);
