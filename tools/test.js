#!/usr/bin/env node
// tos-subs testleri (TV gerekmez): `npm test`
//  1) service/perf.js birim testleri  2) servis, webOS bileşenleri taklit edilerek yüklenir ve bakım/ölçüm/bekçi mantığı sınanır
var fs = require('fs'), os = require('os'), path = require('path'), Module = require('module');
var root = path.join(__dirname, '..');
var failed = 0, passed = 0;
function ok(name, cond, extra) { if (cond) passed++; else { failed++; console.log('FAIL ' + name + (extra ? ' → ' + extra : '')); } }
function eq(name, a, b) { ok(name, a === b, JSON.stringify(a) + ' ≠ ' + JSON.stringify(b)); }

// ---------- 1) perf.js ----------
var perf = require(path.join(root, 'service/perf.js'));
(function () {
  var P = perf.create({ window: 5 });
  [100, 200, 300, 400, 500].forEach(function (v) { P.add('x', v); });
  var s = P.stat('x');
  eq('perf: ortalama', s.avg, 300); eq('perf: p50', s.p50, 300); eq('perf: p95', s.p95, 500); eq('perf: max', s.max, 500); eq('perf: n', s.n, 5);
  P.add('x', 1000);   // pencere 5: en eskisi (100) düşer
  s = P.stat('x'); eq('perf: pencere taşınca n sabit', s.n, 5); eq('perf: pencere taşınca max', s.max, 1000); eq('perf: son değer', s.last, 1000); eq('perf: yeni ortalama', s.avg, 480);
  P.add('x', -5); P.add('x', NaN); P.add('x', Infinity); eq('perf: geçersiz değerler yok sayılır', P.stat('x').n, 5);
  eq('perf: ölçüm yokken n=0', P.stat('yok').n, 0);
  P.count('memHits', 3); P.count('fpHits', 1); P.count('sigHits', 1); P.count('newTr', 5);
  eq('perf: cache payı', P.servedShare(), 0.5);
  eq('perf: çeviri yokken cache payı null', perf.create().servedShare(), null);
  P.count('framesAnalyzed', 10); P.count('framesUnchanged', 4); P.count('framesEmpty', 3);
  eq('perf: elenen kare payı', P.skippedShare(), 0.7);
  P.mark('lastCapture', 1000); eq('perf: son kare yaşı', P.agoSec('lastCapture', 4000), 3); eq('perf: hiç kare yok → null', P.agoSec('baska'), null);
  eq('perf: tepe değer', (P.peak('rss', 80), P.peak('rss', 120), P.peak('rss', 100)), 120);
  var snap = P.snapshot(5000);
  ok('perf: snapshot alanları', snap.counters.memHits === 3 && snap.stats.x.n === 5 && 'uptimeSec' in snap && 'servedShare' in snap && 'lastCaptureSec' in snap);
})();
(function () {
  var B = perf.createBackoff({ random: function () { return 0.5; } });   // 0,5 → sapma çarpanı tam 1,0
  var t = 1000000;
  eq('backoff: başta pasif', B.active(t), false);
  eq('backoff: 1. hata 1 sn', B.fail({ message: 'timeout' }, t).delay, 1000);
  eq('backoff: 2. hata 2 sn', B.fail({ message: 'timeout' }, t).delay, 2000);
  eq('backoff: 3. hata 4 sn', B.fail({ code: 'ENOTFOUND' }, t).delay, 4000);
  eq('backoff: 4. hata 8 sn', B.fail({ status: 503 }, t).delay, 8000);
  eq('backoff: 5. hata 16 sn', B.fail({ status: 500 }, t).delay, 16000);
  eq('backoff: tavan 20 sn', B.fail({ status: 500 }, t).delay, 20000);
  ok('backoff: aktif/pasif zamanla', B.active(t + 19999) && !B.active(t + 20000));
  eq('backoff: kalan süre', B.state(t + 5000).remainingMs, 15000);
  B.ok(); eq('backoff: başarıdan sonra sıfırlanır', B.state(t).fails, 0); eq('backoff: başarıdan sonra pasif', B.active(t), false);
  eq('backoff: sıfırlanınca yine 1 sn', B.fail({ message: 'x' }, t).delay, 1000);
  [401, 402, 403].forEach(function (c) { var r = B.fail({ status: c }, t); eq('backoff: ' + c + ' → auth 60 sn', r.delay, 60000); eq('backoff: ' + c + ' türü', r.kind, 'auth'); });
  eq('backoff: 400 + API key → auth', B.fail({ status: 400, message: 'API key not valid' }, t).kind, 'auth');
  var c4 = B.fail({ status: 400, message: 'Bad image' }, t); eq('backoff: 400 diğer → client 5 sn', c4.delay, 5000);
  eq('backoff: 429 → 15 sn', B.fail({ status: 429 }, t).delay, 15000);
  eq('backoff: 429 Retry-After', B.fail({ status: 429, retryAfterMs: 7000 }, t).delay, 7000);
  eq('backoff: Retry-After tavanı 60 sn', B.fail({ status: 429, retryAfterMs: 999999 }, t).delay, 60000);
  B.reset(); eq('backoff: reset (yeni anahtar)', B.active(t), false);
  var J = perf.createBackoff({ random: function () { return 0; } }), lo = J.fail({ message: 'x' }, 0).delay;
  var J2 = perf.createBackoff({ random: function () { return 1; } }), hi = J2.fail({ message: 'x' }, 0).delay;
  ok('backoff: sapma ±%20', lo === 800 && hi === 1200, lo + '/' + hi);
})();
(function () {
  var m = {}; for (var i = 0; i < 150; i++) m['k' + i] = i;
  var n = perf.capObject(m, 100);
  eq('capObject: kalan ≤ sınır', Object.keys(m).length <= 100, true); eq('capObject: %10 pay bırakır', Object.keys(m).length, 90); eq('capObject: atılan', n, 60);
  ok('capObject: en eskiler gitti, yeniler kaldı', !('k0' in m) && 'k149' in m);
  eq('capObject: sınır altında dokunmaz', perf.capObject({ a: 1 }, 10), 0);
  var q = { 1: true, 50: true, 120: true }; eq('pruneSeqKeys: silinen', perf.pruneSeqKeys(q, 100), 2); ok('pruneSeqKeys: yeni kalır', 120 in q && !(1 in q));
  var a = { eski: 1000, yeni: 99000 }; eq('pruneByAge: silinen', perf.pruneByAge(a, 60000, 100000), 1); ok('pruneByAge: yeni kalır', 'yeni' in a && !('eski' in a));
})();

// ---------- 2) Servis (webOS bileşenleri taklit) ----------
var tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tossubs-test-'));
(function () {
  ['index.js', 'perf.js', 'package.json', 'services.json', 'registration.json'].forEach(function (f) { fs.copyFileSync(path.join(root, 'service', f), path.join(tmp, f)); });
  var src = fs.readFileSync(path.join(tmp, 'index.js'), 'utf8');
  fs.writeFileSync(path.join(tmp, 'index.js'), src + "\n;module.exports.__t = { housekeeping: housekeeping, perfSnapshot: perfSnapshot, perfLine: perfLine, pipelineStalled: pipelineStalled, PERF: PERF, BACKOFF: BACKOFF," +
    " get cacheByEn() { return cacheByEn; }, set cacheByEn(v) { cacheByEn = v; }, get sigCache() { return sigCache; }, set sigCache(v) { sigCache = v; }," +
    " underBoxReq: underBoxReq, retried: retried, setReqSeq: function (v) { reqSeq = v; }, setRunning: function (v) { running = v; }, setLoopAt: function (v) { lastLoopAt = v; }, setMemMax: function (v) { MEM_MAX = v; }, getMemoryDirty: function () { return memoryDirty; } };\n");
  var realLoad = Module._load;
  Module._load = function (request) {
    if (request === 'webos-service') {
      return function Service() { this.handlers = {}; this.activityManager = { create: function () {}, complete: function () {} }; this.call = function () {}; this.subscribe = function () { return { on: function () {} }; };
        this.register = function (n, f) { this.handlers[n] = f; global.__svc = this; }; };
    }
    if (request === 'ws') return function () {};
    if (request === 'jpeg-js') return { decode: function () { throw new Error('stub'); } };
    return realLoad.apply(this, arguments);
  };
  var svc;
  try { svc = require(path.join(tmp, 'index.js')); } catch (e) { ok('servis yüklenir', false, e.stack.split('\n').slice(0, 3).join(' | ')); return; }
  Module._load = realLoad;
  var t = svc.__t, h = global.__svc.handlers;
  ok('servis yüklenir, uç noktalar kayıtlı', typeof h.perf === 'function' && typeof h.stats === 'function' && typeof h.setLanguage === 'function');
  var res; h.perf({ respond: function (o) { res = o; } });
  ok('perf uç noktası: alanlar', res && res.returnValue === true && res.system && 'rssMb' in res.system && 'rssPeakMb' in res.system && res.caches && 'sentences' in res.caches && res.backoff && 'active' in res.backoff && res.counters && res.stats && 'lang' in res, JSON.stringify(res).slice(0, 120));
  ok('perfLine metni', /^perf: delay .* rss \d+ MB, restarts 0$/.test(t.perfLine()), t.perfLine());

  // bakım: kalıcı hafıza sınırı
  t.setMemMax(100); var mem = {}; for (var i = 0; i < 150; i++) mem['cümle ' + i] = 'çeviri ' + i; t.cacheByEn = mem;
  t.housekeeping();
  eq('housekeeping: hafıza sınırlandı (%90)', Object.keys(t.cacheByEn).length, 90); ok('housekeeping: bellek "kirli" işaretlendi (dosyaya yazılır)', t.getMemoryDirty() === true);
  ok('housekeeping: yeni cümleler kaldı', 'cümle 149' in t.cacheByEn && !('cümle 0' in t.cacheByEn));
  // görüntü önbelleği yaşı
  var now = Date.now(); t.sigCache = [{ sig: {}, out: {}, at: now }, { sig: {}, out: {}, at: now - 16 * 60000 }, { sig: {}, out: {}, at: now - 60000 }];
  t.housekeeping(); eq('housekeeping: 15 dk\'dan eski görüntü önbelleği atılır', t.sigCache.length, 2);
  // istek numarasına bağlı işaretler
  t.setReqSeq(500); t.underBoxReq[10] = true; t.underBoxReq[450] = true; t.retried[20] = true; t.retried[499] = true; t.housekeeping();
  ok('housekeeping: eski seq işaretleri atılır, yeniler kalır', !(10 in t.underBoxReq) && 450 in t.underBoxReq && !(20 in t.retried) && 499 in t.retried);
  // bekçi
  t.setRunning(true); t.setLoopAt(Date.now() - 31000); eq('bekçi: 31 sn ilerlemeyen döngü takıldı sayılır', t.pipelineStalled(), true);
  t.setLoopAt(Date.now() - 5000); eq('bekçi: 5 sn önce ilerleyen döngü sağlıklı', t.pipelineStalled(), false);
  t.setRunning(false); t.setLoopAt(Date.now() - 999999); eq('bekçi: çalışmayan servis (kullanıcı durdurdu) yeniden başlatılmaz', t.pipelineStalled(), false);
  // kablolama (yanlışlıkla silinmesin)
  var code = fs.readFileSync(path.join(root, 'service/index.js'), 'utf8');
  ['BACKOFF.fail(', 'BACKOFF.ok()', 'BACKOFF.active()', 'gen === loopGen', 'myGen === loopGen', "PERF.add('e2eMs'", "PERF.add('captureMs'", "PERF.count('requests')", 'pruneState()', 'housekeeping()', 'restartPipeline('].forEach(function (k) { ok('kablolama: ' + k, code.indexOf(k) >= 0); });
  ok('kablolama: eski sabit 429 beklemesi kalmadı', code.indexOf('backoffUntil') < 0);
  ok("kablolama: inFlight eksiye düşemez", code.indexOf('inFlight = Math.max(0, inFlight - 1)') >= 0);
})();

try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (e) {}
console.log((failed ? '✗ ' : '✓ ') + passed + ' test geçti' + (failed ? ', ' + failed + ' BAŞARISIZ' : ''));
process.exit(failed ? 1 : 0);
