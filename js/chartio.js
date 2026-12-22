/* ============================================================
 * Angelox · chartio.js
 * 自制谱面的导入 / 导出
 *
 * 导出的容器是一个 .angelox 文件（标准 zip，store 方式不压缩）：
 *   chart.json   { format:"angelox-chart", version:1, title, artist, diff,
 *                  level, bpm, duration, audio, notes }
 *                audio = { kind:"builtin", id } | { kind:"file", name, mime } | null
 *   audio.<ext>  谱面使用的自定义音频（可选）
 *
 * 导入时同时接受 .angelox 和早期编辑器导出的纯 .json 谱面。
 * ============================================================ */
(function (w) {
  var A = (w.AX = w.AX || {});

  /* ---------------- zip: write (store, utf-8 names) ---------------- */
  var crcTable = null;
  function crc32(u8) {
    if (!crcTable) {
      crcTable = new Int32Array(256);
      for (var n = 0; n < 256; n++) {
        var c = n;
        for (var k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
        crcTable[n] = c;
      }
    }
    var crc = -1;
    for (var i = 0; i < u8.length; i++) crc = (crc >>> 8) ^ crcTable[(crc ^ u8[i]) & 0xFF];
    return (crc ^ -1) >>> 0;
  }

  function zipStore(files) {
    var enc = new TextEncoder();
    var now = new Date();
    var dtime = ((now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1)) & 0xFFFF;
    var ddate = (((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate()) & 0xFFFF;

    var locals = [];
    var centrals = [];
    var offset = 0;
    files.forEach(function (f) {
      var name = enc.encode(f.name);
      var data = f.data;
      var crc = crc32(data);
      var size = data.length;

      var lh = new Uint8Array(30 + name.length);
      var dv = new DataView(lh.buffer);
      dv.setUint32(0, 0x04034b50, true);
      dv.setUint16(4, 20, true);       // version needed
      dv.setUint16(6, 0x0800, true);   // utf-8 name
      dv.setUint16(8, 0, true);        // store
      dv.setUint16(10, dtime, true);
      dv.setUint16(12, ddate, true);
      dv.setUint32(14, crc, true);
      dv.setUint32(18, size, true);
      dv.setUint32(22, size, true);
      dv.setUint16(26, name.length, true);
      dv.setUint16(28, 0, true);
      lh.set(name, 30);

      var cd = new Uint8Array(46 + name.length);
      var cv = new DataView(cd.buffer);
      cv.setUint32(0, 0x02014b50, true);
      cv.setUint16(4, 20, true);       // version made by
      cv.setUint16(6, 20, true);       // version needed
      cv.setUint16(8, 0x0800, true);
      cv.setUint16(10, 0, true);
      cv.setUint16(12, dtime, true);
      cv.setUint16(14, ddate, true);
      cv.setUint32(16, crc, true);
      cv.setUint32(20, size, true);
      cv.setUint32(24, size, true);
      cv.setUint16(28, name.length, true);
      cv.setUint16(30, 0, true);       // extra
      cv.setUint16(32, 0, true);       // comment
      cv.setUint32(42, offset, true);  // local header offset
      cd.set(name, 46);

      locals.push(lh, data);
      centrals.push(cd);
      offset += lh.length + size;
    });

    var cdSize = centrals.reduce(function (s, c) { return s + c.length; }, 0);
    var eocd = new Uint8Array(22);
    var ev = new DataView(eocd.buffer);
    ev.setUint32(0, 0x06054b50, true);
    ev.setUint16(8, files.length, true);
    ev.setUint16(10, files.length, true);
    ev.setUint32(12, cdSize, true);
    ev.setUint32(16, offset, true);

    var total = offset + cdSize + 22;
    var out = new Uint8Array(total);
    var pos = 0;
    locals.concat(centrals, [eocd]).forEach(function (part) {
      out.set(part, pos);
      pos += part.length;
    });
    return out;
  }

  /* ---------------- zip: read (store + deflate) ---------------- */
  function unzipEntry(name, method, data) {
    if (method === 0) return Promise.resolve({ name: name, data: data });
    if (method === 8) {
      if (!w.DecompressionStream) return Promise.reject(new Error('当前环境不支持解压该文件'));
      var stream = new Blob([data]).stream().pipeThrough(new w.DecompressionStream('deflate-raw'));
      return new Response(stream).arrayBuffer().then(function (ab) {
        return { name: name, data: new Uint8Array(ab) };
      });
    }
    return Promise.reject(new Error('不支持的压缩方式'));
  }

  function unzip(buffer) {
    var u8 = new Uint8Array(buffer);
    var dv = new DataView(buffer);
    var eocd = -1;
    var lowest = Math.max(0, u8.length - 22 - 65558);
    for (var i = u8.length - 22; i >= lowest; i--) {
      if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
    }
    if (eocd < 0) throw new Error('不是有效的谱面包');
    var count = dv.getUint16(eocd + 10, true);
    var off = dv.getUint32(eocd + 16, true);
    var dec = new TextDecoder();
    var jobs = [];
    for (var n = 0; n < count; n++) {
      if (off + 46 > u8.length || dv.getUint32(off, true) !== 0x02014b50) break;
      var method = dv.getUint16(off + 10, true);
      var csize = dv.getUint32(off + 20, true);
      var nameLen = dv.getUint16(off + 28, true);
      var extraLen = dv.getUint16(off + 30, true);
      var commentLen = dv.getUint16(off + 32, true);
      var lho = dv.getUint32(off + 42, true);
      var name = dec.decode(u8.subarray(off + 46, off + 46 + nameLen));
      var localNameLen = dv.getUint16(lho + 26, true);
      var localExtraLen = dv.getUint16(lho + 28, true);
      var start = lho + 30 + localNameLen + localExtraLen;
      jobs.push(unzipEntry(name, method, u8.subarray(start, start + csize)));
      off += 46 + nameLen + extraLen + commentLen;
    }
    return Promise.all(jobs);
  }

  /* ---------------- helpers ---------------- */
  var EXT_BY_MIME = {
    'audio/mpeg': 'mp3', 'audio/mp3': 'mp3', 'audio/wav': 'wav', 'audio/x-wav': 'wav',
    'audio/ogg': 'ogg', 'audio/flac': 'flac', 'audio/x-flac': 'flac',
    'audio/mp4': 'm4a', 'audio/aac': 'aac', 'audio/webm': 'weba'
  };

  function extFor(blob) {
    var t = (blob && blob.type || '').split(';')[0].trim().toLowerCase();
    if (EXT_BY_MIME[t]) return EXT_BY_MIME[t];
    return 'mp3';
  }

  function mimeForName(name) {
    var ext = String(name || '').split('.').pop().toLowerCase();
    for (var k in EXT_BY_MIME) if (EXT_BY_MIME[k] === ext) return k;
    return 'audio/mpeg';
  }

  function safeName(title) {
    var s = String(title || '自制谱面').replace(/[\\/:*?"<>|\r\n\t]/g, '_').replace(/^\s+|\s+$/g, '');
    if (!s) s = '自制谱面';
    return s.slice(0, 60);
  }

  function toInt(v, dflt) {
    var n = Math.round(+v);
    return isFinite(n) ? n : dflt;
  }

  function normNotes(raw) {
    if (!Array.isArray(raw)) throw new Error('谱面里没有音符数据');
    var out = [];
    raw.forEach(function (n) {
      if (!n || n.length < 2) return;
      var t = toInt(n[0], -1);
      var lane = toInt(n[1], -1);
      var type = toInt(n[2], 0);
      var dur = toInt(n[3], 0);
      if (t < 0 || lane < 0) return;
      if (lane > 3) lane = 3;
      if (type !== 0 && type !== 1) type = 0;
      if (type === 1 && dur < 0) dur = 0;
      out.push([t, lane, type, type === 1 ? dur : 0]);
    });
    if (!out.length) throw new Error('谱面里没有音符数据');
    out.sort(function (a, b) { return a[0] - b[0]; });
    return A.foldNotes ? A.foldNotes(out) : out;
  }

  /* ---------------- save a blob (native bridge first, then <a download>) ---------------- */
  function saveBlob(name, blob) {
    return new Promise(function (resolve, reject) {
      var native = w.AngeloxNative;
      if (native && typeof native.saveFile === 'function' && blob.size < 40 * 1024 * 1024) {
        try {
          var reader = new FileReader();
          reader.onload = function () {
            var res = '';
            try {
              res = String(native.saveFile(name, String(reader.result).split(',')[1] || ''));
            } catch (e) { res = 'err:' + (e && e.message ? e.message : e); }
            if (res.indexOf('ok:') === 0) resolve({ name: name, path: res.slice(3) });
            else reject(new Error(res.slice(4) || '保存失败'));
          };
          reader.onerror = function () { reject(new Error('读取文件失败')); };
          reader.readAsDataURL(blob);
          return;
        } catch (e) { /* fall through to browser download */ }
      }
      try {
        var a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = name;
        document.body.appendChild(a);
        a.click();
        setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 4000);
        resolve({ name: name, path: '' });
      } catch (e) {
        reject(new Error('当前环境无法保存文件'));
      }
    });
  }

  /* ---------------- export ---------------- */
  function exportChart(chart) {
    if (!chart) return Promise.reject(new Error('没有可导出的谱面'));
    var manifest = {
      format: 'angelox-chart',
      version: 1,
      title: chart.title || '自制谱面',
      artist: chart.artist || '自制',
      diff: chart.diff || 'hard',
      level: chart.level || 9,
      bpm: chart.bpm || 0,
      duration: chart.duration || 0,
      audio: null,
      notes: (chart.notes || []).map(function (n) {
        return [toInt(n[0], 0), toInt(n[1], 0), toInt(n[2], 0), toInt(n[3], 0)];
      })
    };
    var files = [];
    var audioJob = Promise.resolve();

    if (chart.audio && chart.audio.type === 'builtin') {
      var song = (A.BUILTIN || []).find(function (s) { return s.id === chart.audio.id; });
      manifest.audio = { kind: 'builtin', id: chart.audio.id };
      if (!song) manifest.audio = null;   // 内置曲已不存在，导出为纯谱面
    } else if (chart.audio && chart.audio.type === 'custom') {
      audioJob = A.getAudio(chart.audio.id).then(function (blob) {
        if (!blob) return;
        var name = 'audio.' + extFor(blob);
        manifest.audio = { kind: 'file', name: name, mime: blob.type || mimeForName(name), size: blob.size };
        return blob.arrayBuffer().then(function (ab) {
          files.push({ name: name, data: new Uint8Array(ab) });
        });
      }).catch(function () { /* 音频读不出来就只导谱面 */ });
    }

    return audioJob.then(function () {
      files.unshift({ name: 'chart.json', data: new TextEncoder().encode(JSON.stringify(manifest)) });
      var bytes = zipStore(files);
      var blob = new Blob([bytes], { type: 'application/zip' });
      return saveBlob(safeName(chart.title) + '.angelox', blob).then(function (r) {
        r.hasAudio = !!manifest.audio && manifest.audio.kind === 'file';
        return r;
      });
    });
  }

  /* ---------------- import ---------------- */
  function normalize(man, audioAsset) {
    if (!man || typeof man !== 'object') throw new Error('谱面文件格式不正确');
    var warnings = [];
    var builtinId = null;
    var ref = man.audio || null;

    if (ref && ref.kind) {
      if (ref.kind === 'builtin') builtinId = ref.id || null;
    } else if (ref && ref.type) {                  // 旧版编辑器导出的 { type, id }
      if (ref.type === 'builtin') builtinId = ref.id || null;
      else warnings.push('原谱面使用的自定义音频没有打包在文件里');
    }
    if (builtinId && !(A.BUILTIN || []).some(function (s) { return s.id === builtinId; })) {
      builtinId = null;
      warnings.push('引用的内置曲不存在，谱面没有音频');
    }
    if (!builtinId && !audioAsset) warnings.push('这个谱面没有音频');

    return {
      title: String(man.title || '导入的谱面').slice(0, 80),
      artist: String(man.artist || '自制').slice(0, 80),
      diff: ['easy', 'normal', 'hard'].indexOf(man.diff) >= 0 ? man.diff : 'hard',
      level: A.clamp ? A.clamp(toInt(man.level, 9), 1, 15) : toInt(man.level, 9),
      bpm: toInt(man.bpm, 0),
      duration: +man.duration || 0,
      notes: normNotes(man.notes),
      builtinAudio: builtinId,
      audio: audioAsset,
      warnings: warnings
    };
  }

  function importFile(file) {
    if (!file) return Promise.reject(new Error('没有选择文件'));
    return file.arrayBuffer().then(function (ab) {
      var u8 = new Uint8Array(ab);
      if (u8.length > 4 && u8[0] === 0x50 && u8[1] === 0x4B) {
        return unzip(ab).then(function (entries) {
          var byName = {};
          entries.forEach(function (e) { byName[e.name] = e; });
          var cj = byName['chart.json'];
          if (!cj) throw new Error('压缩包里没有 chart.json');
          var man = JSON.parse(new TextDecoder().decode(cj.data));
          var asset = null;
          var ref = man.audio || {};
          if (ref.kind === 'file') {
            var ent = byName[ref.name] || entries.filter(function (e) { return /(^|\/)audio\.[a-z0-9]+$/i.test(e.name); })[0];
            if (ent) {
              var mime = ref.mime || mimeForName(ent.name);
              asset = { blob: new Blob([ent.data], { type: mime }), name: ref.name || ent.name };
            }
          }
          return normalize(man, asset);
        });
      }
      var text = new TextDecoder().decode(u8).replace(/^\uFEFF/, '');
      return normalize(JSON.parse(text), null);
    }).catch(function (e) {
      if (e instanceof SyntaxError) throw new Error('不是有效的谱面文件');
      throw e;
    });
  }

  A.IO = {
    exportChart: exportChart,
    importFile: importFile,
    saveBlob: saveBlob,
    /* 供测试/调试 */
    _zipStore: zipStore,
    _unzip: unzip,
    _normalize: normalize
  };

})(window);
