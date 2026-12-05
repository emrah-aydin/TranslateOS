'use strict';
// tos-subs performans ölçümü ve dayanıklılık yardımcıları.
// Saf JavaScript (Node 8.12 uyumlu, webOS'tan bağımsız): `npm test` bunları TV olmadan sınar.

// --- Ölçüm: kayan pencereli süreler, sayaçlar, zaman damgaları ---
function create(opts) {
  opts = opts || {};
  var cap = opts.window || 60;
  var rings = {}, counters = {}, marks = {}, texts = {}, peaks = {}, startedAt = Date.now();

  function stat(name) {
    var r = rings[name];
    if (!r || !r.a.length) return { n: 0 };
    var s = r.a.slice().sort(function (a, b) { return a - b; }), n = s.length, sum = 0;
    for (var i = 0; i < n; i++) sum += s[i];
    function pct(p) { return s[Math.min(n - 1, Math.max(0, Math.ceil(p / 100 * n) - 1))]; }
    return { n: n, avg: Math.round(sum / n), p50: pct(50), p95: pct(95), max: s[n - 1], last: r.last };
  }
  return {
    add: function (name, v) {
      if (!(v >= 0) || v === Infinity) return;
      var r = rings[name] || (rings[name] = { a: [], i: 0, last: 0 });
      if (r.a.length < cap) r.a.push(v); else { r.a[r.i] = v; r.i = (r.i + 1) % cap; }
      r.last = v;
    },
    count: function (name, inc) { counters[name] = (counters[name] || 0) + (inc === undefined ? 1 : inc); },
    get: function (name) { return counters[name] || 0; },
    mark: function (name, t) { marks[name] = t === undefined ? Date.now() : t; },
    agoSec: function (name, now) { return marks[name] ? Math.max(0, Math.round(((now === undefined ? Date.now() : now) - marks[name]) / 1000)) : null; },
    text: function (name, v) { texts[name] = String(v); },
    peak: function (name, v) { if (!(name in peaks) || v > peaks[name]) peaks[name] = v; return peaks[name]; },
    stat: stat,
    // Gemini'ye gitmeden karşılanan çeviri payı (0–1); hiç çeviri yoksa null
    servedShare: function () {
      var served = (counters.memHits || 0) + (counters.fpHits || 0) + (counters.sigHits || 0), total = served + (counters.newTr || 0);
      return total ? served / total : null;
    },
    // Analiz edilen karelerden kaçı Gemini'ye hiç gitmeden elendi (yazı yok / yazı değişmedi)
    skippedShare: function () {
      var a = counters.framesAnalyzed || 0;
      return a ? ((counters.framesUnchanged || 0) + (counters.framesEmpty || 0)) / a : null;
    },
    snapshot: function (now) {
      now = now === undefined ? Date.now() : now;
      var st = {}; Object.keys(rings).forEach(function (k) { st[k] = stat(k); });
      return {
        uptimeSec: Math.round((now - startedAt) / 1000), counters: Object.assign({}, counters), stats: st, text: Object.assign({}, texts),
        lastCaptureSec: this.agoSec('lastCapture', now), servedShare: this.servedShare(), skippedShare: this.skippedShare()
      };
    }
  };
}

// --- Hata sonrası geri çekilme: üstel + sapma; yetki/kredi/oran sınırı hataları sabit uzun bekleme ---
// Amaç: kredi bitti ya da internet yokken her karede istek göndermemek (boşa API çağrısı, CPU, pil).
function createBackoff(o) {
  o = o || {};
  var base = o.base || 1000, max = o.max || 20000, authMs = o.authMs || 60000, rateMs = o.rateMs || 15000, clientMs = o.clientMs || 5000;
  var rnd = o.random || Math.random;
  var fails = 0, until = 0, kind = '';
  function classify(e) {
    var s = e && e.status;
    if (s === 401 || s === 402 || s === 403) return 'auth';                       // anahtar geçersiz / kredi bitti: sık denemenin anlamı yok
    if (s === 400) return /api[ _]?key/i.test(String(e && e.message)) ? 'auth' : 'client';
    if (s === 429) return 'rate';
    return 'transient';                                                            // zaman aşımı, ağ, 5xx
  }
  return {
    classify: classify,
    fail: function (e, now) {
      now = now === undefined ? Date.now() : now;
      fails++; kind = classify(e);
      var d;
      if (kind === 'auth') d = authMs;
      else if (kind === 'rate') d = Math.min(60000, (e && e.retryAfterMs > 0) ? e.retryAfterMs : rateMs);
      else if (kind === 'client') d = clientMs;
      else d = Math.min(max, base * Math.pow(2, Math.min(fails, 10) - 1)) * (0.8 + rnd() * 0.4);   // ±%20 sapma
      d = Math.round(d); until = now + d;
      return { delay: d, kind: kind, fails: fails };
    },
    ok: function () { fails = 0; until = 0; kind = ''; },
    reset: function () { fails = 0; until = 0; kind = ''; },   // yeni anahtar girilince
    active: function (now) { return (now === undefined ? Date.now() : now) < until; },
    until: function () { return until; },
    state: function (now) {
      now = now === undefined ? Date.now() : now;
      return { active: now < until, kind: kind, fails: fails, remainingMs: Math.max(0, until - now) };
    }
  };
}

// --- Bellek sınırları ---
// Nesne haritasında (JS ekleme sırasını korur) en eskileri atar; sınırı aşınca %10 pay bırakır ki her yazışta tekrar taramasın.
function capObject(map, max) {
  var keys = Object.keys(map);
  if (keys.length <= max) return 0;
  var drop = keys.length - Math.floor(max * 0.9);
  for (var i = 0; i < drop; i++) delete map[keys[i]];
  return drop;
}
// İstek numarasına bağlı işaretleri (seq → true) eski numaralardan temizler
function pruneSeqKeys(map, minSeq) {
  var n = 0;
  Object.keys(map).forEach(function (k) { if (Number(k) < minSeq) { delete map[k]; n++; } });
  return n;
}
// Zaman damgalı harita (anahtar → ms): maxAgeMs'den eskileri siler
function pruneByAge(map, maxAgeMs, now) {
  now = now === undefined ? Date.now() : now;
  var n = 0;
  Object.keys(map).forEach(function (k) { if (now - map[k] > maxAgeMs) { delete map[k]; n++; } });
  return n;
}

module.exports = { create: create, createBackoff: createBackoff, capObject: capObject, pruneSeqKeys: pruneSeqKeys, pruneByAge: pruneByAge };
