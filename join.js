/* =============================================================
   ضم أجزاء الحلقة في ملف واحد — داخل المتصفح نفسه
   كل الأجزاء من نفس الترميز، فتُلصق بالنسخ المباشر (-c copy)
   بدون إعادة ترميز: سريع، والجودة زي ما هي بالظبط.
   المشغّل (ffmpeg.wasm) مستضاف مع الموقع في مجلد ffmpeg/ عشان
   يشتغل من نفس الأصل، والـ wasm بيُحمَّل مرة واحدة ويتخزن.
   ============================================================= */
(function () {
  'use strict';

  var BASE = 'ffmpeg/';
  var WRAPPER = BASE + 'ffmpeg.js';
  var CORE_JS = BASE + 'ffmpeg-core.js';
  var CORE_WASM = BASE + 'ffmpeg-core.wasm';

  var enginePromise = null;

  function abs(path) {
    return new URL(path, location.href).href;
  }

  function loadScript(src) {
    return new Promise(function (resolve, reject) {
      var s = document.createElement('script');
      s.src = src;
      s.onload = function () { resolve(); };
      s.onerror = function () { reject(new Error('تعذّر تحميل مشغّل الضم')); };
      document.head.appendChild(s);
    });
  }

  function ensureEngine(report) {
    if (enginePromise) return enginePromise;
    enginePromise = (function () {
      report('engine');
      return loadScript(WRAPPER).then(function () {
        if (!(window.FFmpegWASM && window.FFmpegWASM.FFmpeg)) {
          throw new Error('مشغّل الضم مش متاح');
        }
        var ff = new window.FFmpegWASM.FFmpeg();
        report('engine-core');
        return ff.load({ coreURL: abs(CORE_JS), wasmURL: abs(CORE_WASM) }).then(function () {
          return ff;
        });
      });
    })();
    enginePromise.catch(function () { enginePromise = null; });
    return enginePromise;
  }

  function reset() {
    var p = enginePromise;
    enginePromise = null;
    if (!p) return;
    p.then(function (ff) {
      try { ff.terminate(); } catch (e) { /* مش مشكلة */ }
    }).catch(function () { /* المشغّل ما اتحمّلش أصلاً */ });
  }

  /* بنجهّز المخزن بحجم الجزء مقدّمًا (لو السيرفر باعت الطول)، فالنسخة
     الواحدة بس هي اللي بتتشال في الذاكرة بدل نسختين */
  function fetchWithProgress(url, onBytes, signal) {
    return fetch(url, { signal: signal }).then(function (res) {
      if (!res.ok) throw new Error('HTTP ' + res.status);
      var total = Number(res.headers.get('content-length')) || 0;
      if (!res.body || !res.body.getReader) {
        return res.arrayBuffer().then(function (buf) {
          var data = new Uint8Array(buf);
          onBytes(data.length, data.length);
          return data;
        });
      }
      var reader = res.body.getReader();
      var buf = total > 0 ? new Uint8Array(total) : null;
      var chunks = [];
      var received = 0;
      function finish() {
        if (buf && received === buf.length) return buf;
        if (buf && received < buf.length) return buf.slice(0, received);
        var out = new Uint8Array(received);
        var at = 0;
        for (var i = 0; i < chunks.length; i++) {
          out.set(chunks[i], at);
          at += chunks[i].length;
        }
        return out;
      }
      function pump() {
        return reader.read().then(function (step) {
          if (step.done) return finish();
          var value = step.value;
          if (buf && received + value.length <= buf.length) {
            buf.set(value, received);
          } else {
            /* الطول اللي السيرفر قاله مش مظبوط: نكمّل بالطريقة العادية */
            if (buf) { chunks.push(buf.subarray(0, received)); buf = null; }
            chunks.push(value);
          }
          received += value.length;
          onBytes(received, total);
          return pump();
        });
      }
      return pump();
    });
  }

  function joinEpisode(opts) {
    var parts = opts.parts || [];
    var report = opts.report || function () {};
    var signal = opts.signal;
    var startedAt = Date.now();
    var names = [];
    var ff = null;

    if (!parts.length) return Promise.reject(new Error('مفيش أجزاء'));

    return ensureEngine(report).then(function (engine) {
      ff = engine;
      var total = parts.reduce(function (sum, p) { return sum + (p.size || 0); }, 0);
      var done = 0;

      var overall = function (received) {
        var denom = total || Math.max(received, 1);
        return Math.max(0, Math.min(100, Math.round((received / denom) * 100)));
      };

      var chain = Promise.resolve();
      parts.forEach(function (part, i) {
        chain = chain.then(function () {
          if (signal && signal.aborted) throw new DOMException('اتلغى', 'AbortError');
          report('fetch', { index: i, count: parts.length, percent: overall(done) });
          return fetchWithProgress(part.url, function (received) {
            report('fetch', { index: i, count: parts.length, percent: overall(done + received) });
          }, signal).then(function (data) {
            var name = 'p' + (i + 1) + '.mp4';
            /* writeFile بينقل البيانات للـ worker فبيفضّي المخزن الأصلي،
               فبناخد الحجم قبل ما نكتب */
            var size = data.length;
            return ff.writeFile(name, data).then(function () {
              names.push(name);
              done += size;
              report('fetch', { index: i, count: parts.length, percent: overall(done) });
            });
          });
        });
      });

      return chain.then(function () {
        report('join', { count: parts.length });
        var list = names.map(function (n) { return "file '" + n + "'"; }).join('\n') + '\n';
        return ff.writeFile('list.txt', new TextEncoder().encode(list));
      }).then(function () {
        return ff.exec(['-f', 'concat', '-safe', '0', '-i', 'list.txt', '-c', 'copy', 'out.mp4']);
      }).then(function (code) {
        if (code !== 0) throw new Error('ffmpeg رجع بكود ' + code);
        report('read');
        return ff.readFile('out.mp4');
      }).then(function (out) {
        var blob = new Blob([out], { type: 'video/mp4' });
        var cleanup = names.concat(['list.txt', 'out.mp4']);
        return cleanup.reduce(function (p, n) {
          return p.then(function () { return ff.deleteFile(n).catch(function () {}); });
        }, Promise.resolve()).then(function () {
          var url = URL.createObjectURL(blob);
          var a = document.createElement('a');
          a.href = url;
          a.download = opts.filename || 'episode.mp4';
          a.rel = 'noopener';
          document.body.appendChild(a);
          a.click();
          a.remove();
          var keepFor = Number(opts.revokeAfterMs) > 0 ? Number(opts.revokeAfterMs) : 5 * 60 * 1000;
          setTimeout(function () { URL.revokeObjectURL(url); }, keepFor);
          return { bytes: blob.size, ms: Date.now() - startedAt, parts: parts.length, blob: blob };
        });
      });
    }).catch(function (err) {
      if (err && err.name === 'AbortError') { reset(); throw err; }
      /* أي فشل تاني: المشغّل ممكن يكون بقى في حالة وحشة، فنبدأ من جديد المرة الجاية */
      reset();
      throw err;
    });
  }

  window.AnimeJoin = {
    join: joinEpisode,
    reset: reset,
    supported: function () {
      return typeof WebAssembly !== 'undefined' && typeof Blob !== 'undefined';
    }
  };
})();
