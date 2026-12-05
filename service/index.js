// tos-subs altyazı servisi (webOS TV 5 / Node.js 8.12 uyumlu).
// Döngü: TV ekran görüntüsü (SSAP executeOneShot) → altyazı bandı değişti mi? → Gemini (oku + çevir) → uygulamaya bildir.
'use strict';
var Service = require('webos-service');
var fs = require('fs');
var path = require('path');
var https = require('https');
var URLCtor = require('url').URL;
var WebSocket = require('ws');
var jpeg = require('jpeg-js');
var perf = require('./perf.js');   // ölçüm, geri çekilme, bellek sınırı yardımcıları (TV'den bağımsız sınanır)
var PERF = perf.create(), BACKOFF = perf.createBackoff();

var service = new Service('com.tossubs.app.service');
console.log('[tos-subs] runtime=' + process.version + ' arch=' + process.arch + ' platform=' + process.platform);
process.on('uncaughtException', function (e) { try { log('ÇÖKME: ' + (e && e.stack || e)); } catch (x) {} });
process.on('unhandledRejection', function (e) { try { log('YAKALANMAYAN: ' + (e && e.stack || e)); } catch (x) {} });
var lastBeat = 0, loopStage = 'başlamadı';
var REGISTRATION = require('./registration.json');

// Bekçi: ayrı bir iş parçacığı ana kısmın kalp atışını izler. Ana kısım 25 sn cevap vermezse (takıldıysa) süreci kapatır;
// TV uygulaması servisi yeniden çağırınca webOS onu temiz başlatır. Ne olduğu watchdog.log dosyasına yazılır.
var WATCHDOG_LOG = path.join(__dirname, 'watchdog.log'), watchdogLast = '', watchdogOn = false;
try { watchdogLast = String(fs.readFileSync(WATCHDOG_LOG, 'utf8')).trim().split('\n').slice(-1)[0] || ''; } catch (e) {}
try {
  var WT = require('worker_threads'), heartbeat = new Int32Array(new SharedArrayBuffer(4));
  Atomics.store(heartbeat, 0, (Date.now() / 1000) | 0);
  setInterval(function () { Atomics.store(heartbeat, 0, (Date.now() / 1000) | 0); }, 1000);
  var wk = new WT.Worker("const { workerData } = require('worker_threads'); const fs = require('fs');" +
    "setInterval(function () { var now = (Date.now() / 1000) | 0; if (now - Atomics.load(workerData.hb, 0) > 25) {" +
    "try { fs.appendFileSync(workerData.log, new Date().toISOString() + ' servis ' + (now - Atomics.load(workerData.hb, 0)) + ' sn cevap vermedi, yeniden başlatıldı\\n'); } catch (e) {}" +
    "process.kill(process.pid, 'SIGKILL'); } }, 5000);", { eval: true, workerData: { hb: heartbeat, log: WATCHDOG_LOG } });
  wk.unref(); watchdogOn = true;
} catch (e) { watchdogLast = 'bekçi başlatılamadı: ' + e.message; }
var CONFIG = {};
try { CONFIG = JSON.parse(fs.readFileSync(path.join(__dirname, 'config.local.json'), 'utf8')); } catch (e) {}   // sadece geliştirme
// --- v0.6.0: com.translateos.app → com.tossubs.app geçişi ---
// Yeni uygulama kimliği ayrı bir klasör ve ayrı bir uygulama demektir. Eski kurulumdan ayarlar (Gemini anahtarı, dil, yerleşim),
// çeviri hafızası ve TV eşleşme anahtarı tek seferlik KOPYALANIR (eski dosyalara dokunulmaz); böylece kullanıcı yeniden kurulum yapmaz.
var LEGACY_SERVICE_DIR = path.join(__dirname, '..', 'com.translateos.app.service');
var MIGRATED_FROM = '';
function copyIfMissing(from, to) {
  try { if (fs.existsSync(to) || !fs.existsSync(from)) return false; fs.writeFileSync(to, fs.readFileSync(from)); return true; } catch (e) { return false; }
}
(function migrateLegacy() {
  var n = 0;
  try {
    if (!fs.existsSync(path.join(__dirname, 'settings.json')) && fs.existsSync(LEGACY_SERVICE_DIR)) {
      fs.readdirSync(LEGACY_SERVICE_DIR).forEach(function (name) {
        if (/^(settings|memory|fp|shared)(\.[A-Za-z-]+)?\.json$/.test(name) && copyIfMissing(path.join(LEGACY_SERVICE_DIR, name), path.join(__dirname, name))) n++;
      });
      if (n) MIGRATED_FROM = 'com.translateos.app';
    }
    ['/media/developer/temp', '/tmp'].forEach(function (dir) {   // servis klasörü yazılamıyorsa kullanılan yedek hafıza dosyaları
      try {
        fs.readdirSync(dir).forEach(function (name) {
          if (/^translateos-(memory|fp)(\.[A-Za-z-]+)?\.json$/.test(name) && copyIfMissing(path.join(dir, name), path.join(dir, name.replace(/^translateos-/, 'tos-subs-')))) n++;
        });
      } catch (e) {}
    });
    copyIfMissing('/tmp/translateos_app_client_key', '/tmp/tos-subs_app_client_key');   // TV eşleşmesi: yeniden onay istenmesin
  } catch (e) {}
})();
// Kullanıcı ayarları (Gemini anahtarı vb.) TV'de saklanır; paketin içinde anahtar YOKTUR.
var SETTINGS_FILE = path.join(__dirname, 'settings.json'), SETTINGS = {};
try { SETTINGS = JSON.parse(fs.readFileSync(SETTINGS_FILE, 'utf8')); } catch (e) {}
if (SETTINGS.geminiKey) CONFIG.geminiKey = SETTINGS.geminiKey;
if (MIGRATED_FROM && !SETTINGS.migratedFrom) { SETTINGS.migratedFrom = MIGRATED_FROM; try { fs.writeFileSync(SETTINGS_FILE + '.tmp', JSON.stringify(SETTINGS)); fs.renameSync(SETTINGS_FILE + '.tmp', SETTINGS_FILE); } catch (e) {} }
// Dosyayı önce geçici adla yazıp yerine taşır: yarım kalmaz, eski dosyanın sahibi/izni engel olmaz.
function writeFileSafe(file, data, cb) {
  var tmp = file + '.tmp';
  fs.writeFile(tmp, data, function (e) {
    if (e) return cb && cb(e);
    fs.rename(tmp, file, function (e2) { if (cb) cb(e2); });
  });
}
function saveSettings() { try { fs.writeFileSync(SETTINGS_FILE + '.tmp', JSON.stringify(SETTINGS)); fs.renameSync(SETTINGS_FILE + '.tmp', SETTINGS_FILE); return true; } catch (e) { return false; } }
var MODEL = CONFIG.model || 'gemini-flash-lite-latest';  // TV'den ölçüm: 0,7–1,0 sn (kalıcı bağlantıyla)
var KEY_FILE = '/tmp/tos-subs_app_client_key';
// Çeviri yeri: 'above' (varsayılan) Türkçe İngilizcenin üstünde · 'cover' Türkçe İngilizcenin yerine (örter). Sarı tuşla değişir, hatırlanır.
var PLACEMENTS = ['bottom', 'above', 'cover'];
var placement = PLACEMENTS.indexOf(SETTINGS.placement || CONFIG.placement) >= 0 ? (SETTINGS.placement || CONFIG.placement) : 'bottom';

// Altyazı bölgesi (kare oranı). Türkçe kutumuz bunun ÜSTÜNDE durur, bu yüzden bu bölgeye girmez.
var EN_REGION_BOTTOM = { x0: 0.12, x1: 0.88, y0: 0.80, y1: 0.945 };   // "En altta": en alttaki görev yazısı ve bizim kutu okunmaz
var EN_REGION = { x0: 0.12, x1: 0.88, y0: 0.84, y1: 1.0 };   // GTA 6: iki konuşmacılı altyazının üst satırı ~%86'da başlar   // üstü: iki satırlık altyazının başı (~%88,8); Türkçe kutu bunun hemen üstünde durur

var subscribers = [];
var running = false;
var stats = { frames: 0, calls: 0, cacheHits: 0, errors: 0 };

function emit(o) {
  subscribers = subscribers.filter(function (m) {
    try { m.respond(Object.assign({ returnValue: true }, o)); return true; } catch (e) { return false; }
  });
}
var FILE_LOG = '/tmp/tos-subs.log';
function fileLog(s) {   // TV'de journalctl yok: hatalar /tmp/tos-subs.log dosyasına da yazılır (tail -f ile izlenebilir)
  try {
    try { if (fs.statSync(FILE_LOG).size > 200000) fs.writeFileSync(FILE_LOG, ''); } catch (e) {}
    fs.appendFileSync(FILE_LOG, new Date().toISOString() + ' ' + s + '\n');
  } catch (e) {}
}
function log(s) {
  console.log('[tos-subs] ' + s); fileLog(s); emit({ log: s });
  if (CONFIG.debugReceiver) {  // isteğe bağlı: geliştirme sırasında günlüğü bilgisayara gönder
    try {
      var hp = CONFIG.debugReceiver.split(':'), data = Buffer.from(JSON.stringify({ log: '[svc] ' + s }));
      var req = require('http').request({ host: hp[0], port: Number(hp[1] || 8790), path: '/log', method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Content-Length': data.length } });
      req.on('error', function () {}); req.end(data);
    } catch (e) {}
  }
}

// Geliştirme: altyazı olaylarını bilgisayardaki alıcıya gönder (local/inbox/olaylar.jsonl, git dışı).
function event(o) {
  if (!CONFIG.debugReceiver) return;
  try {
    o.zaman = new Date().toISOString(); o.surum = 'v29';
    var hp = CONFIG.debugReceiver.split(':'), data = Buffer.from(JSON.stringify(o));
    var req = require('http').request({ host: hp[0], port: Number(hp[1] || 8790), path: '/event', method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Content-Length': data.length } });
    req.on('error', function () {}); req.end(data);
  } catch (e) {}
}

// Geliştirme: kareyi bilgisayardaki alıcıya gönder (config.debugReceiver varsa).
var lastDebugPost = 0;
function debugFrame(buf, tag, force) {
  if (!CONFIG.debugReceiver || !CONFIG.debugFrames) return;
  if (!force && Date.now() - lastDebugPost < 1000) return;
  lastDebugPost = Date.now();
  try {
    var hp = CONFIG.debugReceiver.split(':');
    var req = require('http').request({ host: hp[0], port: Number(hp[1] || 8790), path: '/img?tag=' + encodeURIComponent(tag).slice(0, 80), method: 'POST',
      headers: { 'Content-Type': 'image/jpeg', 'Content-Length': buf.length } });
    req.on('error', function () {}); req.end(buf);
  } catch (e) {}
}

function lunaCall(uri, params) {
  return new Promise(function (resolve) {
    service.call(uri, params, function (m) { resolve(m.payload); });
  });
}
function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
function withTimeout(p, ms, what) {
  return Promise.race([p, new Promise(function (_, rej) { setTimeout(function () { rej(new Error(what + ' zaman aşımı')); }, ms); })]);
}

function httpsGetBuffer(uri) {
  return new Promise(function (resolve, reject) {
    var req = https.get(uri, { rejectUnauthorized: false }, function (res) {
      var chunks = [];
      res.on('data', function (c) { chunks.push(c); });
      res.on('end', function () { resolve(Buffer.concat(chunks)); });
    });
    req.on('error', reject);
    req.setTimeout(5000, function () { req.destroy(new Error('indirme zaman aşımı')); });
  });
}

// --- TV'nin kendi SSAP'ı (localhost reddediliyor, TV'nin ağ adresi kullanılır) ---
function ssapConnect(url) {
  return new Promise(function (resolve, reject) {
    var ws = new WebSocket(url, { rejectUnauthorized: false, handshakeTimeout: 8000 });
    var pending = {}, subs = {}, n = 0, registered = false, signed = true;
    var timer = setTimeout(function () { reject(new Error('eşleşme zaman aşımı')); try { ws.terminate(); } catch (e) {} }, 90000);
    function send(o) { ws.send(JSON.stringify(o)); }
    function register() {
      var key = null; try { key = fs.readFileSync(KEY_FILE, 'utf8').trim(); } catch (e) {}
      var p = JSON.parse(JSON.stringify(REGISTRATION));
      if (!signed) {
        var m = p.manifest; delete m.signatures;
        var perms = {}; m.permissions.concat(m.signed.permissions).forEach(function (x) { perms[x] = 1; });
        m.permissions = Object.keys(perms).sort(); delete m.signed;
      }
      if (key) p['client-key'] = key;
      send({ type: 'register', id: 'reg0', payload: p });
    }
    ws.on('open', register);
    ws.on('error', function (e) { clearTimeout(timer); reject(e); });
    ws.on('close', function (c) {
      if (!registered) { clearTimeout(timer); reject(new Error('bağlantı kapandı ' + c)); }
      Object.keys(pending).forEach(function (id) { pending[id]({ error: 'closed' }); });
      pending = {};
      if (session && session.ws === ws) session = null;
    });
    ws.on('message', function (raw) {
      var m; try { m = JSON.parse(String(raw)); } catch (e) { return; }
      if (m.id === 'reg0') {
        if (m.type === 'registered') {
          registered = true; clearTimeout(timer);
          try { fs.writeFileSync(KEY_FILE, m.payload['client-key']); } catch (e) {}
          resolve({
            ws: ws,
            request: function (uri, payload) {
              return new Promise(function (res2) {
                var id = 'r' + (n++); pending[id] = res2;
                send({ type: 'request', id: id, uri: uri, payload: payload || {} });
                setTimeout(function () { if (pending[id]) { delete pending[id]; res2({ error: 'timeout' }); } }, 8000);
              });
            },
            // Abonelik: TV her değişiklikte aynı id ile yeni mesaj yollar
            subscribe: function (uri, payload, cb) {
              var id = 's' + (n++); subs[id] = cb;
              send({ type: 'subscribe', id: id, uri: uri, payload: payload || {} });
            }
          });
        } else if (m.type === 'error' && signed) { signed = false; register(); }
        else if (m.type === 'error') { clearTimeout(timer); reject(new Error('kayıt hatası: ' + JSON.stringify(m.error))); }
        else if (m.payload && m.payload.pairingType === 'PROMPT') { emit({ status: 'pairing' }); }
        return;
      }
      if (pending[m.id]) { var f = pending[m.id]; delete pending[m.id]; f(m.type === 'error' ? { error: m.error } : m.payload); }
      else if (subs[m.id]) { try { subs[m.id](m.type === 'error' ? { error: m.error } : (m.payload || {})); } catch (e) {} }
    });
  });
}

// --- TV ekran koruyucuya geçmesin ---
// Kumandaya bir süre basılmayınca TV "Screen Saver" moduna geçip ekranı karartıyor (PS5 kolu sayılmıyor).
// 1) TV sormadan önce "hayır" deriz, 2) yine de geçerse ekranı hemen geri açarız. Sadece çeviri çalışırken.
var screenGuardTimer = null, lastScreenFix = 0;
function screenOn(s, why) {
  if (!running || Date.now() - lastScreenFix < 1500) return;
  lastScreenFix = Date.now();
  s.request('ssap://com.webos.service.tvpower/power/turnOnScreen', {}).then(function (r) {
    log('Ekran koruyucu kapatıldı (' + why + '): ' + JSON.stringify(r).slice(0, 80));
  });
}
// Ekran koruyucuyu TV'nin kendi yoluyla daha açılmadan reddet (SSAP üzerinden bu yöntem yok; TV içinden luna ile var).
var ssGuard = { registered: false, denied: 0, last: '' };
function blockScreenSaver() {
  try {
    var sub = service.subscribe('luna://com.webos.service.tvpower/power/registerScreenSaverRequest', { subscribe: true, clientName: 'com.tossubs.app' });
    sub.on('response', function (m) {
      var r = m.payload || {};
      if (r.subscribed) ssGuard.registered = true;
      if (r.returnValue === false) { ssGuard.last = 'hata: ' + (r.errorText || ''); log('Ekran koruyucu engeli kurulamadı: ' + (r.errorText || '')); }
      if (r.timestamp) {
        service.call('luna://com.webos.service.tvpower/power/responseScreenSaverRequest',
          { clientName: 'com.tossubs.app', ack: false, timestamp: r.timestamp }, function (a) {
            ssGuard.denied++; ssGuard.last = JSON.stringify(a.payload || {}).slice(0, 80);
            log('Ekran koruyucu açılmadan engellendi: ' + ssGuard.last);
          });
      }
    });
    sub.on('cancel', function () { ssGuard.registered = false; setTimeout(blockScreenSaver, 5000); });
  } catch (e) { ssGuard.last = 'hata: ' + e.message; }
}
blockScreenSaver();

function keepScreenOn(s) {
  s.subscribe('ssap://com.webos.service.tvpower/power/registerScreenSaverRequest', { subscribe: true, clientName: 'com.tossubs.app' }, function (r) {
    if (r && r.timestamp && running) {
      s.request('ssap://com.webos.service.tvpower/power/responseScreenSaverRequest', { clientName: 'com.tossubs.app', ack: false, timestamp: r.timestamp })
        .then(function (a) { log('Ekran koruyucu isteği reddedildi: ' + JSON.stringify(a).slice(0, 80)); });
    }
  });
  s.subscribe('ssap://com.webos.service.tvpower/power/getPowerState', { subscribe: true }, function (r) {
    if (r && r.state === 'Screen Saver') screenOn(s, 'bildirim');
  });
  // Yedek: bildirim gelmezse diye 5 sn'de bir kontrol
  clearInterval(screenGuardTimer);
  screenGuardTimer = setInterval(function () {
    if (!running || session !== s) return;
    s.request('ssap://com.webos.service.tvpower/power/getPowerState', {}).then(function (r) {
      if (r && r.state === 'Screen Saver') screenOn(s, 'kontrol');
    });
  }, 5000);
}

var session = null;
async function getSession() {
  if (session) return session;
  var net = await lunaCall('luna://com.palm.connectionmanager/getStatus', {});
  var ips = [];
  ['wired', 'wifi'].forEach(function (k) { if (net && net[k] && net[k].ipAddress) ips.push(net[k].ipAddress); });
  if (!ips.length) throw new Error('TV ağ adresi bulunamadı');
  for (var i = 0; i < ips.length; i++) {
    try { session = await ssapConnect('wss://' + ips[i] + ':3001'); log('Ekran erişimi hazır'); emit({ status: 'ready' }); keepScreenOn(session); return session; }
    catch (e) { log('SSAP ' + ips[i] + ': ' + e.message); }
  }
  throw new Error('Ekran erişimi kurulamadı');
}

async function captureFrame() {
  var s = null, last = null;
  try { s = await getSession(); } catch (e) { last = { error: e.message }; }
  // webOS 4/5 firmware'lerinde DISPLAY yakalama bazı sürümlerde width/height verilmeden
  // CAPTURE_ERROR_03 döndürüyor. Önce hafif 960x540, gerekirse 1920x1080 dene.
  var sizes = [{ width: 960, height: 540 }, { width: 1920, height: 1080 }];
  if (s) {
    for (var i = 0; i < sizes.length; i++) {
      var payload = { path: '/tmp/tos-subs-capture.jpg', method: 'DISPLAY', format: 'JPG',
        width: sizes[i].width, height: sizes[i].height };
      try {
        var r = await s.request('ssap://tv/executeOneShot', payload);
        if (r && r.imageUri) return await httpsGetBuffer(r.imageUri);
        last = r;
        log('SSAP yakalama ' + sizes[i].width + 'x' + sizes[i].height + ' başarısız: ' + JSON.stringify(r).slice(0, 140));
      } catch (e) { last = { error: e.message }; }
    }
  }
  // Bazı eski webOS sürümleri SSAP yerine legacy Luna capture servislerinden birini sunar.
  // Servis erişimi reddedilirse bu denemeler zararsız biçimde başarısız olur ve hata loglanır.
  var endpoints = ['luna://com.webos.service.capture/executeOneShot', 'luna://com.webos.service.tv.capture/executeOneShot'];
  for (var j = 0; j < endpoints.length; j++) {
    try {
      var lp = await lunaCall(endpoints[j], { path: '/tmp/tos-subs-capture.jpg', method: 'DISPLAY',
        format: 'JPG', width: 960, height: 540 });
      if (lp && lp.returnValue) {
        var local = await new Promise(function (resolve, reject) {
          fs.readFile('/tmp/tos-subs-capture.jpg', function (err, data) { if (err) reject(err); else resolve(data); });
        });
        if (local && local.length) { log('Screen capture OK (legacy Luna service)'); return local; }
      }
      last = lp;
    } catch (e) { last = { error: e.message }; }
  }
  throw new Error('ekran yakalama başarısız: ' + JSON.stringify(last).slice(0, 180));
}

// webOS TV 5'in Node.js 8.12 sürümü dynamic import / ESM tabanlı mozjpeg modülünü
// ayrıştıramaz. Bu nedenle eski Node sürümlerinde de çalışan saf JS jpeg-js kullanılır.
async function initDecoder() {
  log('Uyumlu JPEG çözücü hazır (jpeg-js; Node ' + process.version + ')');
}
function decodeJpeg(buf) {
  return Promise.resolve(jpeg.decode(buf, { useTArray: true }));
}

// --- Bölge, imza, kırpma ---
// Türkçe kutu İngilizcenin ÜSTÜNE %90 koyulukla çizilir. Göze siyah görünür; ekran görüntüsünde altındaki İngilizce
// çok soluk kalır. Kutunun içindeki pikseller 10 kat parlatılarak İngilizce yine okunur, parlak Türkçe yazı yok sayılır.
var BOX_ALPHA = 0.9, BOX_GAIN = 1 / (1 - BOX_ALPHA), OWN_TEXT_LUM = 110;
function regionBox(img, R) {
  var x0 = Math.round(img.width * R.x0), x1 = Math.round(img.width * R.x1);
  var y0 = Math.round(img.height * R.y0), y1 = Math.round(img.height * R.y1);
  return { x0: x0, y0: y0, w: x1 - x0, h: y1 - y0 };
}
function lum(d, i) { return (d[i] * 3 + d[i + 1] * 6 + d[i + 2]) / 10; }
function lumOf(c) { return (c[0] * 3 + c[1] * 6 + c[2]) / 10; }
// Kutu altındaki gerçek renk: gözlenen = alfa·kutu + (1−alfa)·oyun  →  oyun = (gözlenen − alfa·kutu) / (1−alfa)
function unmix(v, boxC, sp) { return Math.max(0, Math.min(255, (v - sp.alpha * boxC) * sp.gain)); }
function neighborOffsets(rowBytes) { return [-8, 8, -2 * rowBytes, 2 * rowBytes, -8 + 2 * rowBytes, 8 - 2 * rowBytes]; }
function farOffsets(rowBytes) {
  var o = [];
  for (var dy = -3; dy <= 3; dy += 1) for (var dx = -3; dx <= 3; dx += 1) if (dx || dy) o.push(dy * rowBytes + dx * 4);
  return o;
}
// Kutu dışında: beyaz, renksiz ve yakınında belirgin koyu kenar (altyazı gölgesi) olan piksel.
function isTextPixel(d, i, off) {
  var r = d[i], g = d[i + 1], b = d[i + 2];
  var mx = Math.max(r, g, b), mn = Math.min(r, g, b);
  if (!(mn > 175 && mx - mn < 45)) return false;
  var L = lum(d, i);
  for (var k = 0; k < off.length; k++) { var j = i + off[k]; if (j >= 0 && j < d.length && lum(d, j) < L - 115) return true; }
  return false;
}
// Kutu içinde: parlak piksel bizim Türkçe yazımızdır (yok say); soluk olanlar 10 kat parlatılıp aynı ölçüye vurulur.
function isTextPixelShaded(d, i, off, far) {
  var L = lum(d, i);
  if (L > OWN_TEXT_LUM) return false;
  // Bizim Türkçe harflerin kenar yumuşatması da soluk görünür: parlak bir pikselin 3 px yakınındaysa İngilizce sayma.
  for (var q = 0; q < far.length; q++) { var jj = i + far[q]; if (jj >= 0 && jj < d.length && lum(d, jj) > OWN_TEXT_LUM * 0.8) return false; }
  var A = L * BOX_GAIN;
  if (A < 175) return false;
  for (var k = 0; k < off.length; k++) {
    var j = i + off[k];
    if (j >= 0 && j < d.length) { var Lj = lum(d, j); if (Lj <= OWN_TEXT_LUM && Lj * BOX_GAIN < A - 115) return true; }
  }
  return false;
}
function shadePx(img, sh) {
  if (!sh) return null;
  var alpha = sh.alpha || BOX_ALPHA;
  return { x0: Math.floor(sh.x0 * img.width), y0: Math.floor(sh.y0 * img.height), x1: Math.ceil(sh.x1 * img.width), y1: Math.ceil(sh.y1 * img.height),
    gain: 1 / (1 - alpha), alpha: alpha, ownText: sh.hasText !== false, bg: sh.bg || [0, 0, 0],
    ownThr: Math.max(OWN_TEXT_LUM * 0.8, 255 * (1 - alpha) + alpha * lumOf(sh.bg || [0, 0, 0]) + 70) };
}
// Bölgeyi 64x8 hücreye böler, hücrelerdeki yazı piksel oranını ve yazının kapladığı alanı (bbox) döndürür.
// Kutu varken ve yokken AYNI ölçü çıksın diye: kutu altındaki pikseller önce normal parlaklığına geri getirilir
// (x10), bizim Türkçe harfler ve 3 px çevresi "bilinmiyor" sayılır; sonra tüm bölgeye tek kural uygulanır.
function signature(img, box, sh) {
  var GX = 64, GY = 8, cells = new Float32Array(GX * GY), total = 0, d = img.data;
  var W = box.w, Hh = box.h, N = W * Hh, sp = shadePx(img, sh);
  var L = new Float32Array(N), C = new Float32Array(N);   // L: parlaklık (-1 = bilinmiyor), C: renklilik
  var own = sp ? new Uint8Array(N) : null;
  for (var y = 0; y < Hh; y++) {
    var py = box.y0 + y;
    for (var x = 0; x < W; x++) {
      var px = box.x0 + x, i = (py * img.width + px) * 4, k = y * W + x;
      var r = d[i], g = d[i + 1], bb = d[i + 2], l = (r * 3 + g * 6 + bb) / 10;
      var c = Math.max(r, g, bb) - Math.min(r, g, bb);
      if (sp && px >= sp.x0 && px < sp.x1 && py >= sp.y0 && py < sp.y1) {
        if (sp.ownText && l > sp.ownThr) { own[k] = 1; L[k] = -1; continue; }
        var ur = unmix(r, sp.bg[0], sp), ug = unmix(g, sp.bg[1], sp), ub = unmix(bb, sp.bg[2], sp);
        l = (ur * 3 + ug * 6 + ub) / 10; c = Math.max(ur, ug, ub) - Math.min(ur, ug, ub);
      }
      L[k] = l; C[k] = c;
    }
  }
  if (own) {   // Türkçe harflerin 3 px çevresi de bilinmiyor
    var mark = new Uint8Array(N);
    for (k = 0; k < N; k++) if (own[k]) {
      var oy = (k / W) | 0, ox = k - oy * W;
      for (var dy = -3; dy <= 3; dy++) for (var dx = -3; dx <= 3; dx++) {
        var yy = oy + dy, xx = ox + dx; if (yy >= 0 && yy < Hh && xx >= 0 && xx < W) mark[yy * W + xx] = 1;
      }
    }
    for (k = 0; k < N; k++) if (mark[k]) L[k] = -1;
  }
  // Hücre bazında "bilinmiyor" oranı: Türkçe harflerin kapattığı hücreler karşılaştırmaya girmez.
  var unk = new Float32Array(GX * GY);
  for (y = 0; y < Hh; y++) { var gyu = Math.min(GY - 1, (y * GY / Hh) | 0); for (x = 0; x < W; x++) if (L[y * W + x] < 0) unk[gyu * GX + Math.min(GX - 1, (x * GX / W) | 0)]++; }
  var cols = new Uint16Array(W), xs = [], ys = [];
  // İnce çizgi testi: altyazı harfleri 1–4 px kalınlığında, İKİ yanında koyu gölge olan çizgilerdir.
  // Güneşli kaldırım, beton, gökyüzü gibi geniş açık alanlar ve tek taraflı kenarlar sayılmaz.
  function darkAt(xx, yy, ref) { if (xx < 0 || xx >= W || yy < 0 || yy >= Hh) return false; var q = L[yy * W + xx]; return q >= 0 && q < ref - 100; }
  for (y = 0; y < Hh; y++) {
    var gy = Math.min(GY - 1, (y * GY / Hh) | 0);
    for (x = 0; x < W; x++) {
      k = y * W + x; var lv = L[k];
      if (lv < 175 || C[k] > 60) continue;              // beyaz ve renksiz değil
      var lD = false, rD = false, uD = false, dD = false;
      for (var t = 1; t <= 4; t++) {
        if (!lD && darkAt(x - t, y, lv)) lD = true;
        if (!rD && darkAt(x + t, y, lv)) rD = true;
        if (!uD && darkAt(x, y - t, lv)) uD = true;
        if (!dD && darkAt(x, y + t, lv)) dD = true;
      }
      if (!((lD && rD) || (uD && dD))) continue;
      cells[gy * GX + Math.min(GX - 1, (x * GX / W) | 0)]++; total++; cols[x]++;
      if (xs.length < 20000) { xs.push(x); ys.push(y); }
    }
  }
  var per = (W / GX) * (Hh / GY);
  var hidden = new Uint8Array(GX * GY);
  for (k = 0; k < cells.length; k++) { cells[k] /= per; hidden[k] = unk[k] / per > 0.3 ? 1 : 0; }
  // Yazı alanı: önce EN YOĞUN YATAY ŞERİDİ (yazı satırı/satırları) bul, sonra sadece o şeritte sütun kümelerine bak.
  // Böylece çakıl, kaldırım gibi her yere yayılmış zemin gürültüsü alanı büyütmez.
  var rowsAll = new Uint16Array(Hh);
  for (k = 0; k < xs.length; k++) rowsAll[ys[k]]++;
  var peak = 0, peakY = -1;
  for (y = 0; y < Hh; y++) { var sm = rowsAll[y] + (y > 0 ? rowsAll[y - 1] : 0) + (y < Hh - 1 ? rowsAll[y + 1] : 0); if (sm > peak) { peak = sm; peakY = y; } }
  var bbox = null;
  if (peakY >= 0 && peak >= 6) {
    // Zemin gürültüsü = satır sayımlarının ortancası; yazı satırı bunun belirgin üstünde olmalı.
    var sorted = Array.from(rowsAll).sort(function (p, q) { return p - q; }), median = sorted[sorted.length >> 1];
    var thr = Math.max(3, median * 1.6, rowsAll[peakY] * 0.15);
    // Eşiği geçen satırlardan şeritler (içte en fazla 2 satır boşluk)
    var bands = [], cb = null;
    for (y = 0; y < Hh; y++) {
      if (rowsAll[y] >= thr) { if (cb && y - cb.y1 <= 3) { cb.y1 = y; cb.sum += rowsAll[y]; } else { cb = { y0: y, y1: y, sum: rowsAll[y] }; bands.push(cb); } }
    }
    var main = null; bands.forEach(function (bd) { if (!main || bd.sum > main.sum) main = bd; });
    if (!main) main = { y0: peakY, y1: peakY, sum: rowsAll[peakY] };   // gürültülü karede hiçbir satır eşiği geçmezse en yoğun satırı kullan
    var rb0 = main.y0, rb1 = main.y1, lineGap = Math.round(img.height * 0.03);
    // İkinci satır: yakında (satır arası kadar), en az 3 satır kalınlığında ve yeterince dolu bir şerit
    bands.forEach(function (bd) {
      if (bd === main || bd.y1 - bd.y0 < 2 || bd.sum < main.sum * 0.12) return;
      if (bd.y0 > rb1 && bd.y0 - rb1 <= lineGap) rb1 = bd.y1;
      else if (bd.y1 < rb0 && rb0 - bd.y1 <= lineGap) rb0 = bd.y0;
    });
    rb0 = Math.max(0, rb0 - 2); rb1 = Math.min(Hh - 1, rb1 + 2);   // harf üst/alt uzantıları
    var colsB = new Uint16Array(W), inBand = 0;
    for (k = 0; k < xs.length; k++) if (ys[k] >= rb0 && ys[k] <= rb1) { colsB[xs[k]]++; inBand++; }
    var gapMax = Math.round(img.width * 0.03), runs = [], cur = null, lastX = -1e9;
    for (x = 0; x < W; x++) {
      if (colsB[x] < 1) continue;
      if (cur && x - lastX <= gapMax) { cur.x1 = x; cur.n += colsB[x]; }
      else { cur = { x0: x, x1: x, n: colsB[x] }; runs.push(cur); }
      lastX = x;
    }
    var mid = W / 2, best = null, bestScore = -1;
    runs.forEach(function (rn) {
      var dist = rn.x0 <= mid && rn.x1 >= mid ? 0 : Math.min(Math.abs(rn.x0 - mid), Math.abs(rn.x1 - mid));
      var score = rn.n / (1 + dist / (W * 0.1));
      if (score > bestScore) { bestScore = score; best = rn; }
    });
    if (best) {
      var inBox = 0;
      for (k = 0; k < xs.length; k++) if (xs[k] >= best.x0 && xs[k] <= best.x1 && ys[k] >= rb0 && ys[k] <= rb1) inBox++;
      bbox = {
        x0: (box.x0 + best.x0) / img.width, x1: (box.x0 + best.x1 + 1) / img.width,
        y0: (box.y0 + rb0) / img.height, y1: (box.y0 + rb1 + 1) / img.height,
        fill: inBox / ((best.x1 - best.x0 + 1) * (rb1 - rb0 + 1)), share: total ? inBox / total : 0,
        bandShare: inBand ? inBox / inBand : 0      // yazı satırındaki piksellerin ne kadarı ortadaki yazı bloğunda
      };
      // Parmak izi: yazı bloğundaki piksellerin 120x16 ızgaradaki yerleri + bloğun piksel boyutu.
      // Aynı cümle her sahnede aynı yazı tipiyle aynı yere çizildiği için parmak izi sahneden bağımsızdır.
      var FW = 120, FH = 16, bits = new Uint8Array(FW * FH), bw = best.x1 - best.x0 + 1, bh = rb1 - rb0 + 1;
      for (k = 0; k < xs.length; k++) if (xs[k] >= best.x0 && xs[k] <= best.x1 && ys[k] >= rb0 && ys[k] <= rb1)
        bits[Math.min(FH - 1, ((ys[k] - rb0) * FH / bh) | 0) * FW + Math.min(FW - 1, ((xs[k] - best.x0) * FW / bw) | 0)] = 1;
      bbox.fp = { w: bw, h: bh, bits: bits };
    }
  }
  return { cells: cells, hidden: hidden, density: total / N, bbox: bbox, rows: rowsAll };
}
// Sahne rengi: dikdörtgendeki yazı olmayan piksellerin ortalaması (kare oranı cinsinden dikdörtgen).
function sceneColor(img, r) {
  var x0 = Math.max(0, Math.floor(r.x0 * img.width)), x1 = Math.min(img.width, Math.ceil(r.x1 * img.width));
  var y0 = Math.max(0, Math.floor(r.y0 * img.height)), y1 = Math.min(img.height, Math.ceil(r.y1 * img.height));
  var R = 0, G = 0, B = 0, n = 0, d = img.data;
  for (var y = y0; y < y1; y += 2) for (var x = x0; x < x1; x += 2) {
    var i = (y * img.width + x) * 4, l = (d[i] * 3 + d[i + 1] * 6 + d[i + 2]) / 10;
    if (l > 170) continue;
    R += d[i]; G += d[i + 1]; B += d[i + 2]; n++;
  }
  return n ? [R / n, G / n, B / n] : null;
}

// Parmak izi benzerliği (0..1): boyutlar neredeyse aynı olmalı, sonra ızgara noktalarının örtüşmesi (Dice).
function fpSim(a, b) {
  if (!a || !b || Math.abs(a.w - b.w) > 5 || Math.abs(a.h - b.h) > 5) return 0;
  var inter = 0, na = 0, nb = 0;
  for (var i = 0; i < a.bits.length; i++) { if (a.bits[i]) na++; if (b.bits[i]) nb++; if (a.bits[i] && b.bits[i]) inter++; }
  return na + nb ? 2 * inter / (na + nb) : 0;
}

// Oransal fark: 0 = aynı yazı, 1 = tamamen farklı. Ölçüm (GTA V): aynı cümle ardışık karelerde 0,02–0,07;
// farklı cümleler 0,33–0,87.
function sigDiff(a, b) {
  if (!a || !b) return 1;
  var d = 0, s = 0;
  for (var i = 0; i < a.cells.length; i++) {
    if ((a.hidden && a.hidden[i]) || (b.hidden && b.hidden[i])) continue;   // Türkçe harfin örttüğü hücre
    d += Math.abs(a.cells[i] - b.cells[i]); s += a.cells[i] + b.cells[i];
  }
  return s ? d / s : 0;
}
var CHANGED = 0.2, SAME = 0.12, STILL_SAME = 0.35;
// Kutuyu önceden açmak için yeterince "altyazı gibi" mi: yoğun, ortalanmış, satır yüksekliğinde.
function looksLikeSubtitle(sig) {
  var b = sig.bbox; if (!b || sig.density < 0.0008) return false;   // GTA 6'nın küçük yazısında "No." gibi kısa satırlar da geçsin
  var h = (b.y1 - b.y0) * 540, w = (b.x1 - b.x0) * 960, cx = (b.x0 + b.x1) / 2;
  // Altyazı ekranın tam ortasındadır (ölçüm: hep 0,50); bu sıkı kural sayesinde desenli zeminde diğer sınırlar gevşek tutulabilir.
  return h >= 7 && h <= 48 && w >= 16 && w / h >= 1.5 && Math.abs(cx - 0.5) < 0.06 &&
    b.fill >= 0.035 && b.fill <= 0.6 && (b.share >= 0.6 || (b.bandShare >= 0.5 && sig.density < 0.03));
}
// Gemini'ye giden kırpım: sadece yazının olduğu alan (+pay), gri tonlu, küçük → Wi-Fi'da daha hızlı yükleme ve işlem.
// Kutu içi parlatılır, bizim Türkçe yazı silinir; böylece model alttaki İngilizceyi okur.
function tightBox(img, box, bbox, sh) {
  if (!bbox) return box;
  var padX = Math.round(img.width * 0.03), padY = Math.round(img.height * 0.02);
  var x0 = Math.max(box.x0, Math.floor(bbox.x0 * img.width) - padX), x1 = Math.min(box.x0 + box.w, Math.ceil(bbox.x1 * img.width) + padX);
  var y0 = Math.max(box.y0, Math.floor(bbox.y0 * img.height) - padY), y1 = Math.min(box.y0 + box.h, Math.ceil(bbox.y1 * img.height) + padY);
  // Türkçe kutu İngilizcenin ÜSTÜNDEyse (örtmüyorsa) kırpım kutunun altından başlasın: kutunun kenarı görüntüyü bozmasın.
  if (sh && sh.y1 * img.height <= bbox.y0 * img.height + 2) y0 = Math.max(y0, Math.ceil(sh.y1 * img.height) + 1);
  return { x0: x0, y0: y0, w: x1 - x0, h: Math.max(1, y1 - y0) };
}
function cropForGemini(img, box, sh) {
  var out = Buffer.alloc(box.w * box.h * 4), d = img.data, sp = shadePx(img, sh);
  for (var y = 0; y < box.h; y++) {
    var py = box.y0 + y;
    for (var x = 0; x < box.w; x++) {
      var px = box.x0 + x, i = (py * img.width + px) * 4, o = (y * box.w + x) * 4;
      if (sp && px >= sp.x0 && px < sp.x1 && py >= sp.y0 && py < sp.y1) {
        if (sp.ownText && lum(d, i) > sp.ownThr) { out[o] = out[o + 1] = out[o + 2] = 0; }
        else { out[o] = unmix(d[i], sp.bg[0], sp); out[o + 1] = unmix(d[i + 1], sp.bg[1], sp); out[o + 2] = unmix(d[i + 2], sp.bg[2], sp); }
      } else { out[o] = d[i]; out[o + 1] = d[i + 1]; out[o + 2] = d[i + 2]; }
      var g = (out[o] * 3 + out[o + 1] * 6 + out[o + 2]) / 10;   // gri ton: altyazı beyaz, renk gerekmez
      out[o] = out[o + 1] = out[o + 2] = g;
      out[o + 3] = 255;
    }
  }
  return jpeg.encode({ data: out, width: box.w, height: box.h }, 82).data;
}


// --- Sol üst ipucu / görev kutusu ("Run towards ... press (O) ...") ---
// Sol üstte yazı belirince ya da değişince o bölge Gemini'ye ayrı bir talimatla gider; Türkçesi İngilizce kutunun TAM
// ÜZERİNE, %90 koyu bir kutuyla yazılır (tuş simgeleri uygulamada çizilir). Altyazıdaki gibi kutunun altındaki İngilizce
// 10 kat parlatılarak okunmaya devam eder; değişirse yeniden çevrilir, kaybolursa Türkçe de kalkar.
var HELP_ENABLED = CONFIG.help === true;   // şimdilik kapalı (v2): açmak için config.local.json { "help": true }
var HELP_REGION = { x0: 0.02, x1: 0.50, y0: 0.02, y1: 0.36 };
var HELP_PROMPT = '';   // buildPrompts() hedef dile göre doldurur
var help = { shownSig: null, rebase: false, visible: false, busy: false, lastCheck: 0, emptyCount: 0, shade: null };
function helpHide(why) {
  if (!help.visible) return;
  help.visible = false; help.shade = null; help.shownSig = null; emit({ help: null });
  if (why) log('ipucu kaldırıldı (' + why + ')');
}
function helpTick(img) {
  if (!HELP_ENABLED || !running || help.busy || Date.now() - help.lastCheck < 250) return;   // her karede bak (gecikme az olsun)
  help.lastCheck = Date.now();
  var sh = help.visible ? help.shade : null;
  var box = regionBox(img, HELP_REGION), sig = signature(img, box, sh);
  var has = sig.bbox && sig.density > 0.004 && sig.bbox.x0 < 0.12 && (sig.bbox.x1 - sig.bbox.x0) > 0.06;
  if (!has) { if (++help.emptyCount >= 2) helpHide('ipucu bitti'); return; }
  help.emptyCount = 0;
  if (help.rebase && sh) { help.shownSig = sig; help.rebase = false; return; }   // kutu çizildikten sonraki ilk ölçü: karşılaştırma tabanı
  if (help.shownSig && sigDiff(sig, help.shownSig) < CHANGED) return;           // aynı ipucu hâlâ ekranda
  help.busy = true;
  var b = sig.bbox, pad = 0.012;
  var full = regionBox(img, { x0: Math.max(0, b.x0 - pad), x1: Math.min(1, b.x1 + pad), y0: Math.max(0, b.y0 - pad * 1.6), y1: Math.min(1, b.y1 + pad * 1.6) });
  var jpg = cropForGemini(img, full, sh), t0 = Date.now(), seenSig = sig, bb = b;
  var body = { contents: [{ parts: [{ inline_data: { mime_type: 'image/jpeg', data: Buffer.from(jpg).toString('base64') } }, { text: HELP_PROMPT }] }] };
  var tm = thinkingMode[MODEL] === undefined ? 'level' : thinkingMode[MODEL];
  // Aynı anda iki istek: önce dönen kullanılır (ipuçları seyrek; gecikme önemli)
  var raced = new Promise(function (resolve, reject) {
    var left = 2, done = false;
    function ok(r) { if (r.status === 200 && !done) { done = true; resolve(r); } else if (--left === 0 && !done) resolve(r); }
    function bad(e) { if (--left === 0 && !done) reject(e); }
    geminiRequest(JSON.parse(JSON.stringify(body)), tm, MODEL).then(ok, bad);
    geminiRequest(JSON.parse(JSON.stringify(body)), tm, MODEL).then(ok, bad);
  });
  raced.then(function (res) {
    if (res.status !== 200) { log('ipucu çevirisi alınamadı (' + res.status + ')'); return; }
    var j = JSON.parse(res.text), text = j.candidates && j.candidates[0] && j.candidates[0].content.parts.map(function (p) { return p.text || ''; }).join('');
    var o = {}; try { o = JSON.parse(text || '{}'); } catch (e) {} if (Array.isArray(o)) o = o[0] || {};   // model bazen [{...}] döndürüyor
    var en = String(o.src || o.en || '').trim(), tr = String(o.out || o.tr || '').trim();
    if (!en || !tr || !cleanOut(tr.replace(/[△□○×]/g, ''))) { if (!help.visible) help.shownSig = seenSig; return; }
    var known = memLookup(normEn(en)); if (known) tr = known; else remember(en, tr);
    help.shownSig = seenSig; help.rebase = true; help.visible = true;
    emit({ help: { tr: tr, x0: bb.x0, y0: bb.y0, x1: bb.x1, y1: bb.y1 } });
    log('ipucu ' + (Date.now() - t0) + ' ms: ' + en + ' → ' + tr);
    event({ tur: 'ipucu', en: en, tr: tr, ms: Date.now() - t0 });
  }).catch(function (e) { log('ipucu hatası: ' + e.message); }).then(function () { help.busy = false; });
}
service.register('helpRect', function (m) {
  var p = m.payload || {};
  help.shade = p.none ? null : { x0: p.x0, y0: p.y0, x1: p.x1, y1: p.y1, alpha: p.alpha || BOX_ALPHA, hasText: true, bg: [0, 0, 0] };
  m.respond({ returnValue: true });
});

// --- Gemini ---
// --- Çeviri dili: kaynak dil otomatik algılanır, hedef dil ayarlanabilir (varsayılan: Türkçe) ---
// code → [İngilizce ad (talimat için), alfabe]. TV arayüzündeki dil listesiyle (app/app.js LANG_LIST) aynı kodları kullanır.
var LANGS = {
  tr: ['Turkish', 'latin'], en: ['English', 'latin'], es: ['Spanish', 'latin'], fr: ['French', 'latin'], de: ['German', 'latin'],
  it: ['Italian', 'latin'], pt: ['Portuguese', 'latin'], nl: ['Dutch', 'latin'], pl: ['Polish', 'latin'], ro: ['Romanian', 'latin'],
  id: ['Indonesian', 'latin'], vi: ['Vietnamese', 'latin'], ru: ['Russian', 'cyrillic'], uk: ['Ukrainian', 'cyrillic'],
  el: ['Greek', 'greek'], ar: ['Arabic', 'arabic'], fa: ['Persian', 'arabic'], he: ['Hebrew', 'hebrew'], hi: ['Hindi', 'devanagari'],
  th: ['Thai', 'thai'], ja: ['Japanese', 'cjk'], ko: ['Korean', 'cjk'], 'zh-CN': ['Simplified Chinese', 'cjk'], 'zh-TW': ['Traditional Chinese', 'cjk']
};
var LANG = LANGS[SETTINGS.lang] ? SETTINGS.lang : 'tr';
var PROMPT = '', CLEAN_OUT = /^$/;
var SCRIPT_RANGES = {
  latin: '', cyrillic: '\\u0400-\\u052F', greek: '\\u0370-\\u03FF\\u1F00-\\u1FFF',
  arabic: '\\u0600-\\u06FF\\u0750-\\u077F\\u08A0-\\u08FF\\uFB50-\\uFDFF\\uFE70-\\uFEFF\\u200C-\\u200F\\u202A-\\u202E',
  hebrew: '\\u0590-\\u05FF\\uFB1D-\\uFB4F\\u200E\\u200F', devanagari: '\\u0900-\\u097F\\u200C\\u200D', thai: '\\u0E00-\\u0E7F',
  cjk: '\\u3000-\\u30FF\\u3400-\\u4DBF\\u4E00-\\u9FFF\\uF900-\\uFAFF\\uAC00-\\uD7AF\\u1100-\\u11FF\\u3130-\\u318F\\uFF00-\\uFFEF'
};
// Çeviride yalnızca hedef alfabe (+ Latin: özel adlar), rakam ve noktalama olmalı; bozuk/yanlış alfabe varsa gösterme.
// (Node 8.12'de \p{Script=...} yok: aralıklar elle yazıldı.)
var CLEAN_BASE = 'A-Za-z\\u00C0-\\u00D6\\u00D8-\\u00F6\\u00F8-\\u024F\\u1E00-\\u1EFF\\d\\s.,!?\'"“”‘’…\\-–—:;()%&/*+#@¡¿«»„‚‹›ªº♪♫';
var TR_EXTRA = 'Turkish tone examples: swear words that ARE in the source must be rendered strongly (\"Shut the fuck up\" = \"Kapa çeneni amına koyayım\", \"piece of shit\" = \"bok herif\", ' +
  '\"motherfucker\" = \"orospu çocuğu\", \"fuck!\" = \"siktir!\"), but NEVER add \"amk\", \"amına koyayım\", \"siktir\", \"defol\" unless the source has a matching word. ' +
  'Mild words stay mild: \"whoa\"/\"jeez\" = \"vay be\"/\"hay Allah\", \"man\"/\"dude\"/\"bro\" = \"dostum\"/\"kanka\", \"heck\" = \"ne halt\", \"get out/get in\" = \"çık/bin\". ' +
  'Mission objectives are neutral commands (\"Get in the sea plane\" = \"Deniz uçağına bin\"). ' +
  'Use correct standard Turkish spelling (TDK rules), e.g. \"terk edilmiş\", \"her şey\", \"bir şey\" are written separately. ';
function buildPrompts() {
  var T = LANGS[LANG][0];
  PROMPT = 'This is the bottom strip of a video game frame. If it contains a dialogue subtitle (usually white, centered, possibly two lines) in any language ' +
    '(detect the language yourself), return the exact subtitle text as \"src\" and its ' + T + ' translation as \"out\". ' +
    'Rules: translate ONLY into ' + T + ', never into any other language. If the subtitle is already written in ' + T + ', return empty strings. ' +
    'Do not censor, soften, skip or summarize anything. Keep the tone EXACTLY: swear words, slurs and insults that ARE in the source must be translated with ' +
    'equally strong, natural ' + T + ' ones, never softened, but NEVER add swearing, insults or crude words that are not in the source. Mild interjections and slang stay mild. ' +
    'Mission objectives are neutral commands. If the text is still appearing or its last word is visibly cut off, return empty strings. ' +
    'Keep names and places as they are. Make it sound like natural spoken ' + T + ' game subtitles, with correct standard spelling and grammar. ' +
    (LANG === 'tr' ? TR_EXTRA : '') +
    'A dialogue subtitle is a spoken line, not a lone character name. If two speakers\' lines are shown together (the second line is often grey), ' +
    'return BOTH: in \"src\" the two lines separated by \\n, and in \"out\" their two translations separated by \\n, in the same order. Single-word exclamations and very short lines ' +
    '(e.g. \"Yay!\", \"Who?\", \"Shit.\") are dialogue too and must be translated. Short mission objectives shown in the same place (e.g. \"Get a car.\", ' +
    '\"Lose the Cops.\") count as subtitles too, but if a thin spoken dialogue line is also visible (objectives are bold, usually below it, often with a coloured word), return ONLY the dialogue line. Ignore HUD, minimap, location or street names, big mission titles, ' +
    'phone screens, signs, license plates and any text that is already in ' + T + ' (that is our own overlay). Part of the subtitle may be faint because it sits behind a ' +
    'semi-transparent box; read it carefully. If the text is unreadable, garbled or not real words, return empty strings ' +
    'instead of guessing. If a line starts with a speaker name label (e.g. \"JASON:\" or a coloured name), put the name in \"spk\" (without the colon) and leave it OUT of \"src\" and \"out\"; ' +
    'for two speakers put both names in \"spk\" separated by \\n in the same order; if there is no name label, \"spk\" is empty. ' +
    'Put the ISO 639-1 code of the source language in \"lang\" (e.g. \"en\"). ' +
    'Reply only JSON in this order: {\"spk\": \"...\", \"lang\": \"...\", \"src\": \"...\", \"out\": \"...\"}. If there is no subtitle, reply {\"src\": \"\", \"out\": \"\"}.';
  HELP_PROMPT = 'This is the top-left corner of a video game screen. If it contains a help, tip or mission instruction text box, ' +
    'return the exact text as \"src\" and its natural ' + T + ' translation as \"out\" in JSON {\"src\":\"...\",\"out\":\"...\"}. Controller button icons ' +
    'must be written as (X), (O), (△), (□), (L1), (R1), (L2), (R2), (L3), (R3), (OPTIONS), (TOUCHPAD), (UP), (DOWN), (LEFT), (RIGHT) ' +
    'in both texts, placed where they belong grammatically in ' + T + '. Translate ONLY into ' + T + ', uncensored' + (LANG === 'tr' ? ', using correct TDK spelling' : '') + '. ' +
    'Keep names and places as they are. If there is no such text box, return {\"src\":\"\",\"out\":\"\"}.';
  CLEAN_OUT = new RegExp('^[' + CLEAN_BASE + (SCRIPT_RANGES[LANGS[LANG][1]] || '') + ']+$');
}
buildPrompts();

// Oyun diyalogları (küfür, şiddet) çeviride engellenmesin.
var SAFETY = ['HARM_CATEGORY_HARASSMENT', 'HARM_CATEGORY_HATE_SPEECH', 'HARM_CATEGORY_SEXUALLY_EXPLICIT', 'HARM_CATEGORY_DANGEROUS_CONTENT']
  .map(function (c) { return { category: c, threshold: 'BLOCK_NONE' }; });

// Okunan metin gerçekten İngilizce mi? (Kutu altından bozuk okuma "Eisdeforal" gibi anlamsız çıkabiliyor.)
var COMMON = ('anything something nothing everything else cool good great nice okay yeah yes hey hi hello thanks thank please sorry well sure fine really still much many more most some any every other another again also always never ever maybe time day night people guy guys money car house home work job place thing things way life world woman girl boy kid friend mom dad help talk call wait move hold leave stay listen hear feel try start love hate kill die dead gun cops police shoot drive walk eat drink sleep play pay buy sell find lose win open close turn show bring send meet mean believe remember forget understand happen matter trouble problem deal sound wrong big small little long old new young first last next only own same better best bad worse sick cold hot fast slow crazy funny stupid sweet pretty happy sad tired ready alright fucking anyway everyone everybody someone somebody nobody anyone guess whatever though because since until while the a an and or but to of in on at for with you your yours i me my mine we us our he him his she her they them ' +
  'their it its is are was were be been being am do does did done have has had not no yes this that these those what who ' +
  'why how where when there here come go get got gonna wanna just like man homie bro dude ok okay right now all out up down ' +
  'off back can could will would should shall may might must let lets so if then than too very really know think want need ' +
  'see look said say tell told take make made give put keep stop run shit fuck fucking damn hell ass bitch nigga motherfucker ' +
  'hey hi hello oh yeah well hold on over from into about some any one two more much good bad big little ain\'t don\'t i\'m ' +
  'it\'s that\'s you\'re we\'re they\'re can\'t won\'t didn\'t isn\'t wasn\'t i\'ll you\'ll we\'ll gotta').split(' ');
var COMMON_SET = {}; COMMON.forEach(function (w) { COMMON_SET[w] = 1; });
COMMON.concat(('get got go going gone come came take took make made know knew think thought see saw look want need like love ' +
  'give gave tell told say said call called work help talk walk drive car money time day night guy guys man men woman people ' +
  'friend family home house place way thing things life world job deal fine sure wait please thanks sorry fuck mad crazy ' +
  'dead kill killed shoot gun cops police boss kid kids son mother father brother sister wife name new old little long ' +
  'first last next ever never always still again only even also because about after before around through while until').split(' '))
  .forEach(function (w) { COMMON_SET[w] = 1; });
function looksEnglish(t) {
  var words = String(t).toLowerCase().replace(/[^a-z' ]+/g, ' ').split(/\s+/).filter(Boolean)
    .map(function (w) { return w.replace(/('(ve|re|ll|s|d|m|t)|n't|in')$/, '').replace(/'/g, ''); });
  if (!words.length) return false;
  var common = words.filter(function (w) { return COMMON_SET[w]; }).length;
  var weird = words.filter(function (w) { return w.length > 3 && !/[aeiouy]/.test(w); }).length;
  if (weird / words.length > 0.25) return false;
  if (words.length <= 2) return common >= 1 || /[!?.]$/.test(String(t).trim());
  return common / words.length >= 0.2;
}
// Kaynak dil artık otomatik algılanıyor: İngilizce olduğu bildirilmişse eski İngilizce denetimi, diğer dillerde genel harf oranı denetimi
function looksReadable(t, srcLang) {
  t = String(t).trim(); if (!t) return false;
  var letters = t.replace(/[\s\d\u0000-\u002F\u003A-\u0040\u005B-\u0060\u007B-\u00BF\u2000-\u206F\u3000-\u303F\uFF00-\uFF0F]/g, '').length;
  if (letters < 1 || letters / t.replace(/\s/g, '').length < 0.5) return false;
  if (/^en/i.test(srcLang || '')) return looksEnglish(t);
  return true;
}
function looksTurkish(t, en) {
  t = String(t).trim(); if (!t) return false;
  if (normEn(t) === normEn(en)) return false;                    // çevrilmemiş
  return true;
}

// Kalıcı bağlantı: her istekte yeniden TLS el sıkışması yapılmasın (TV işlemcisinde pahalı).
var geminiAgent = new https.Agent({ keepAlive: true, keepAliveMsecs: 10000, maxSockets: 4 });
var proxyAgent = new https.Agent({ keepAlive: true, keepAliveMsecs: 10000, maxSockets: 4 });
// Anahtarsız mod: TV'nin kendi Gemini anahtarı yoksa istekler ortak sunucudan geçer (sunucunun anahtarıyla).
var keylessReady = false, quotaUntil = 0;
function canTranslate() { return !!CONFIG.geminiKey || keylessReady; }
function geminiTarget(p) {
  if (CONFIG.geminiKey) return { host: 'generativelanguage.googleapis.com', path: p, agent: geminiAgent, headers: { 'x-goog-api-key': CONFIG.geminiKey } };
  return { host: new URLCtor(SHARED_URL).hostname, agent: proxyAgent,
    path: p.replace('/v1beta/models/', '/v1/gemini/').replace('?alt=sse', ''),
    headers: { 'x-device': SETTINGS.device || '', 'x-token': SETTINGS.deviceToken || '' } };
}
// Sunucu "kota doldu" (429) ya da "kimlik geçersiz" (401) derse
function proxyStatus(status, text) {
  if (CONFIG.geminiKey) return;
  if (status === 429 && /quota/.test(text || '')) {
    var global = /global/.test(text || '');
    if (Date.now() > quotaUntil) { log('Ortak çeviri kotası doldu (' + (global ? 'herkes' : 'bu TV') + ')'); emit({ status: 'quota', scope: global ? 'global' : 'device' }); }
    quotaUntil = Date.now() + 15 * 60000;
  }
  if (status === 401) { keylessReady = false; delete SETTINGS.device; delete SETTINGS.deviceToken; saveSettings(); setupKeyless().catch(function () {}); }
}
async function setupKeyless() {
  if (CONFIG.geminiKey) return true;
  if (!SHARED_URL) { keylessReady = false; return false; }
  var ok = await sharedRegister();
  if (ok) {
    var r = await sharedReq('GET', '/v1/stats');
    keylessReady = !!(r.json && r.json.keyless);
  }
  log(keylessReady ? 'Anahtarsız mod: çeviri ortak sunucudan' : 'Anahtarsız mod kullanılamıyor');
  return keylessReady;
}
function httpsJson(method, pathName, body) {
  return new Promise(function (resolve, reject) {
    var data = body ? Buffer.from(JSON.stringify(body)) : null;
    var tg = geminiTarget(pathName);
    var req = https.request({ host: tg.host, path: tg.path, method: method, agent: tg.agent,
      headers: Object.assign(tg.headers, data ? { 'Content-Type': 'application/json', 'Content-Length': data.length } : {}) },
      function (res) {
        var chunks = [];
        res.on('data', function (c) { chunks.push(c); });
        res.on('end', function () { var t = Buffer.concat(chunks).toString('utf8'); proxyStatus(res.statusCode, t); resolve({ status: res.statusCode, text: t, reused: req.reusedSocket }); });
      });
    req.on('error', reject);
    req.setTimeout(8000, function () { req.destroy(new Error('Gemini zaman aşımı')); });
    if (data) req.write(data);
    req.end();
  });
}
function geminiRequest(body, thinking, model) {
  var cfg = { responseMimeType: 'application/json', temperature: 0, mediaResolution: 'MEDIA_RESOLUTION_LOW' };   // düşük çözünürlük: aynı doğruluk, %59 daha az token, ~0,2 sn daha hızlı (ölçüm)
  body.safetySettings = SAFETY;
  if (thinking === 'level') cfg.thinkingConfig = { thinkingLevel: 'minimal' };
  if (thinking === 'budget') cfg.thinkingConfig = { thinkingBudget: 0 };
  body.generationConfig = cfg;
  return httpsJson('POST', '/v1beta/models/' + (model || MODEL) + ':generateContent', body);
}
var thinkingMode = {};
var prevEn = '';
async function readAndTranslate(jpg, model) {
  model = model || MODEL;
  var tm = thinkingMode[model] === undefined ? 'level' : thinkingMode[model];
  var prompt = PROMPT + (prevEn ? ' Previous subtitle line (context only, do not repeat it unless it is still shown): "' + prevEn + '"' : '');
  var body = { contents: [{ parts: [{ inline_data: { mime_type: 'image/jpeg', data: Buffer.from(jpg).toString('base64') } }, { text: prompt }] }] };
  var t0 = Date.now();
  var res = await geminiRequest(body, tm, model);
  if (res.status === 400 && tm) { thinkingMode[model] = tm === 'level' ? 'budget' : null; return readAndTranslate(jpg, model); }
  if (res.status !== 200) throw Object.assign(new Error('Gemini ' + res.status + ': ' + res.text.slice(0, 160)), { status: res.status });
  var j = JSON.parse(res.text);
  var text = j.candidates && j.candidates[0] && j.candidates[0].content.parts.map(function (p) { return p.text || ''; }).join('');
  var o = JSON.parse(text || '{}'); if (Array.isArray(o)) o = o[0] || {};   // model bazen [{...}] döndürüyor
  var en = String(o.src || o.en || '').trim(), tr = String(o.out || o.tr || '').trim(), rejected = '', sl = String(o.lang || '');
  if (en && !looksReadable(en, sl)) { rejected = 'anlamsız okuma: ' + en; en = ''; tr = ''; }
  else if (en && !looksTurkish(tr, en)) { rejected = 'çeviri geçersiz: ' + tr; en = ''; tr = ''; }
  return { en: en, tr: tr, ms: Date.now() - t0, reused: !!res.reused, rejected: rejected };
}
// --- Akışlı (stream) çeviri: Türkçe tamamlanır tamamlanmaz erken gösterilir; İngilizce arkadan kontrol/hafıza için gelir ---
function geminiStream(body, thinking, onText) {
  return new Promise(function (resolve, reject) {
    var cfg = { responseMimeType: 'application/json', temperature: 0, mediaResolution: 'MEDIA_RESOLUTION_LOW' };   // düşük çözünürlük: aynı doğruluk, %59 daha az token, ~0,2 sn daha hızlı (ölçüm)
    if (thinking === 'level') cfg.thinkingConfig = { thinkingLevel: 'minimal' };
    if (thinking === 'budget') cfg.thinkingConfig = { thinkingBudget: 0 };
    body.generationConfig = cfg; body.safetySettings = SAFETY;
    var data = Buffer.from(JSON.stringify(body));
    var tg = geminiTarget('/v1beta/models/' + MODEL + ':streamGenerateContent?alt=sse');
    var req = https.request({ host: tg.host, path: tg.path, method: 'POST', agent: tg.agent,
      headers: Object.assign(tg.headers, { 'Content-Type': 'application/json', 'Content-Length': data.length }) }, function (res) {
      var buf = '', full = '', raw = '';
      res.setEncoding('utf8');
      res.on('data', function (c) {
        if (res.statusCode !== 200) { raw += c; return; }
        buf += c.replace(/\r/g, '');
        var idx;
        while ((idx = buf.indexOf('\n\n')) >= 0) {
          var ev = buf.slice(0, idx); buf = buf.slice(idx + 2);
          ev.split('\n').forEach(function (line) {
            if (line.indexOf('data:') !== 0) return;
            try {
              var j = JSON.parse(line.slice(5));
              var parts = j.candidates && j.candidates[0] && j.candidates[0].content && j.candidates[0].content.parts;
              if (parts) { full += parts.map(function (p) { return p.text || ''; }).join(''); onText(full); }
            } catch (e) {}
          });
        }
      });
      res.on('end', function () { if (res.statusCode !== 200) proxyStatus(res.statusCode, raw); resolve({ status: res.statusCode, text: res.statusCode === 200 ? full : raw, reused: req.reusedSocket }); });
    });
    req.on('error', reject);
    req.setTimeout(8000, function () { req.destroy(new Error('Gemini zaman aşımı')); });
    req.end(data);
  });
}
var TR_DONE = /"(?:out|tr)"\s*:\s*"((?:[^"\\]|\\.)*)"/;
var EN_DONE = /"(?:src|en)"\s*:\s*"((?:[^"\\]|\\.)*)"/;
var SPK_DONE = /"spk"\s*:\s*"((?:[^"\\]|\\.)*)"/;
var LANG_DONE = /"lang"\s*:\s*"([A-Za-z-]{2,8})"/;
function srcLangOf(txt) { var m = String(txt).match(LANG_DONE); return m ? m[1] : ''; }
function spkOf(txt) { var m = String(txt).match(SPK_DONE); if (!m) return ''; try { return JSON.parse('"' + m[1] + '"').trim(); } catch (e) { return ''; } }
// "JASON" → "Jason"; her satırın başına kendi konuşmacısı
function nameCase(n) { return String(n).toLocaleLowerCase('en').replace(/(^|[\s-])(\S)/g, function (m, a, b) { return a + b.toLocaleUpperCase('en'); }); }   // İngilizce ad: LUCIA → Lucia
function withSpeaker(tr, spk) {
  if (!spk || !tr) return tr;
  var names = spk.split('\n').map(function (x) { return x.trim(); }), lines = String(tr).split('\n');
  if (names.length === lines.length) return lines.map(function (l, i) { return names[i] ? nameCase(names[i]) + ': ' + l : l; }).join('\n');
  return nameCase(names[0]) + ': ' + tr;
}
function cleanOut(t) { return CLEAN_OUT.test(String(t)); }
async function readAndTranslateFast(jpg, onEarly) {
  var model = MODEL, tm = thinkingMode[model] === undefined ? 'level' : thinkingMode[model];
  var prompt = PROMPT + (prevEn ? ' Previous subtitle line (context only, do not repeat it unless it is still shown): "' + prevEn + '"' : '');
  var body = { contents: [{ parts: [{ inline_data: { mime_type: 'image/jpeg', data: Buffer.from(jpg).toString('base64') } }, { text: prompt }] }] };
  var t0 = Date.now(), early = false, enSeen = false;
  var res = await geminiStream(body, tm, function (txt) {
    if (early) return;
    if (!enSeen) {
      var me = txt.match(EN_DONE);
      if (me) {
        enSeen = true; var en = ''; try { en = JSON.parse('"' + me[1] + '"').trim(); } catch (e) {}
        var mem = en && looksReadable(en, srcLangOf(txt)) && memLookup(normEn(en));
        if (mem) { early = true; onEarly(mem, Date.now() - t0, 'hafıza', en, spkOf(txt)); return; }   // bilinen cümle: Türkçeyi bekleme
      }
    }
    var m = txt.match(TR_DONE);
    if (m && enSeen) { early = true; var tr = ''; try { tr = JSON.parse('"' + m[1] + '"').trim(); } catch (e) {}
      var me2 = txt.match(EN_DONE), en2 = ''; try { en2 = me2 ? JSON.parse('"' + me2[1] + '"').trim() : ''; } catch (e) {}
      if (tr && cleanOut(tr) && (!en2 || looksReadable(en2, srcLangOf(txt)))) onEarly(tr, Date.now() - t0, 'yeni', en2, spkOf(txt)); else early = false; }
  });
  if (res.status === 400 && tm) { thinkingMode[model] = tm === 'level' ? 'budget' : null; return readAndTranslateFast(jpg, onEarly); }
  if (res.status !== 200) throw Object.assign(new Error('Gemini ' + res.status + ': ' + String(res.text).slice(0, 160)), { status: res.status });
  var o = {}; try { o = JSON.parse(res.text || '{}'); } catch (e) {} if (Array.isArray(o)) o = o[0] || {};   // model bazen [{...}] döndürüyor
  var en = String(o.src || o.en || '').trim(), tr = String(o.out || o.tr || '').trim(), rejected = '', sl = String(o.lang || '');
  if (en && !looksReadable(en, sl)) { rejected = 'anlamsız okuma: ' + en; en = ''; tr = ''; }
  else if (en && (!looksTurkish(tr, en) || !cleanOut(tr))) { rejected = 'çeviri geçersiz: ' + tr; en = ''; tr = ''; }
  return { en: en, tr: tr, spk: String(o.spk || '').trim(), ms: Date.now() - t0, reused: !!res.reused, rejected: rejected };
}
// Aynı anda 2 istek: önce dönen Türkçe gösterilir (Wi-Fi takılması ve yavaş cevap etkisizleşir). Maliyet önemsiz.
var PARALLEL = CONFIG.parallel || 3;   // kendi anahtarıyla: aynı anda 3 istek, önce dönen gösterilir (Google'ın yavaş kaldığı cümlelerde bekleme kısalır)
function raceTranslate(jpg, onEarly) {
  return new Promise(function (resolve, reject) {
    var fired = false, done = false, fails = 0;
    function early(tr, ms, src, en, spk) { if (!fired) { fired = true; onEarly(tr, ms, src, en, spk); } }
    var par = CONFIG.parallel || (CONFIG.geminiKey ? PARALLEL : 1);   // anahtarsız modda tek istek (ortak kota ve fatura için)
    // Anahtarsız modda yedek: 1,05 sn içinde Türkçe gelmediyse (ölçüm: normali ~0,85–0,95 sn) aynı istek bir kez daha gider, önce dönen kullanılır.
    if (par === 1) setTimeout(function () {
      if (fired || done) return;
      par = 2; stats.hedges = (stats.hedges || 0) + 1;
      readAndTranslateFast(jpg, early).then(function (r) { r.hedged = true; if (!done) { done = true; resolve(r); } },
        function (e) { fails++; if (fails >= par && !done) { done = true; reject(e); } });
    }, 1050);
    for (var i = 0; i < par; i++) {
      readAndTranslateFast(jpg, early).then(function (r) { if (!done) { done = true; resolve(r); } },
        function (e) { fails++; if (fails >= par && !done) { done = true; reject(e); } });
    }
  });
}

// Wi-Fi takılmalarına karşı: istek 1,3 sn'de dönmezse aynısı bir kez daha gönderilir, önce dönen kullanılır.
function hedgedTranslate(jpg) {
  return new Promise(function (resolve, reject) {
    var done = false, failures = 0, started = 1, hedge = null;
    function ok(r) { if (!done) { done = true; clearTimeout(hedge); resolve(r); } }
    function bad(e) { failures++; if (!done && failures >= started) { done = true; clearTimeout(hedge); reject(e); } }
    readAndTranslate(jpg).then(ok, bad);
    hedge = setTimeout(function () {
      if (done) return;
      started++; stats.hedges = (stats.hedges || 0) + 1;
      readAndTranslate(jpg).then(function (r) { r.hedged = true; ok(r); }, bad);
    }, 1300);
  });
}

// Bağlantıyı sıcak tut: boşta kalınca ücretsiz bir model bilgisi isteği.
var lastGemini = 0;
setInterval(function () {
  if (!running || !canTranslate() || Date.now() - lastGemini < 8000) return;
  lastGemini = Date.now();
  if (CONFIG.geminiKey) httpsJson('GET', '/v1beta/models/' + MODEL).catch(function () {});
  else sharedReq('GET', '/').catch(function () {});   // anahtarsız: sunucu bağlantısını sıcak tut (kota harcamaz)
}, 4000);

// Kıyas: config.bench = ["model1", ...] ise açılışta örnek kareyle her modeli 3 kez dener.
async function bench() {
  var sample; try { sample = fs.readFileSync(path.join(__dirname, 'bench.jpg')); } catch (e) { return; }
  var models = CONFIG.bench || [];
  for (var i = 0; i < models.length; i++) {
    var times = [], last = null;
    for (var k = 0; k < 3; k++) {
      try { var r = await readAndTranslate(sample, models[i]); times.push(r.ms + (r.reused ? '' : '*')); last = r.tr; }
      catch (e) { times.push('HATA ' + e.message.slice(0, 60)); }
    }
    log('KIYAS ' + models[i] + ': ' + times.join(' / ') + ' ms  → ' + last);
  }
}

// --- Ana döngü ---
// Görüntü sürekli alınır. Altyazı bölgesi değişince hemen Gemini'ye gider (sonucu beklemeden yakalama sürer).
// Daha yeni bir istek varken gelen eski sonuç gösterilmez. Gösterilen Türkçe, İngilizce kalkınca/değişince hemen kalkar.
var sigCache = [];    // [{sig, out, at}] — benzer görüntü → aynı sonuç (API'ye tekrar gitmez). Boş sonuç en fazla 6 sn geçerli.
var recent = [];      // [{sig, out, at}] son 6 sn'deki sonuçlar: aynı yerde, benzer şekildeki yazı = aynı cümle
function iou(a, b) {
  if (!a || !b) return 0;
  var ix = Math.max(0, Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0)), iy = Math.max(0, Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0));
  var inter = ix * iy, uni = (a.x1 - a.x0) * (a.y1 - a.y0) + (b.x1 - b.x0) * (b.y1 - b.y0) - inter;
  return uni > 0 ? inter / uni : 0;
}
function recentHit(sig) {
  var now = Date.now();
  recent = recent.filter(function (r) { return now - r.at < 6000; });
  for (var i = 0; i < recent.length; i++) {
    var r = recent[i];
    if (r.out.tr && iou(sig.bbox, r.sig.bbox) > 0.85 && sigDiff(sig, r.sig) < 0.35) return r.out;
  }
  return null;
}
var cacheByEn = {};    // aynı İngilizce cümle → aynı çeviri (kalıcı: memory.json)

// --- Parmak izi hafızası: yazının şekli → İngilizce cümle (kalıcı: fp.json) ---
// Aynı cümle tekrar görüldüğünde yapay zekâya sormadan, sadece şekline bakarak hafızadaki Türkçe gösterilir.
var FP_MATCH = 0.88, FP_MATCH_MID = 0.96, fpStore = [], fpDirty = false;
function packBits(bits) { var out = Buffer.alloc(Math.ceil(bits.length / 8)); for (var i = 0; i < bits.length; i++) if (bits[i]) out[i >> 3] |= 1 << (i & 7); return out.toString('base64'); }
function unpackBits(b64, n) { var buf = Buffer.from(b64, 'base64'), bits = new Uint8Array(n); for (var i = 0; i < n; i++) bits[i] = (buf[i >> 3] >> (i & 7)) & 1; return bits; }
// --- Kalıcı cümle hafızası (hedef dil başına ayrı dosya: Türkçe memory.json, diğerleri memory.<dil>.json) ---
var MEMORY_FILE = null;
function normEn(t) {   // harf/rakam dışı her şey boşluk (ASCII için eski davranışla aynı; diğer alfabeler korunur)
  return String(t).toLowerCase().replace(/[\u0000-\u0026\u0028-\u002F\u003A-\u0040\u005B-\u0060\u007B-\u00BF\u2000-\u206F\u3000-\u303F\uFF00-\uFF0F]+/g, ' ').replace(/\s+/g, ' ').trim();
}
var FP_FILE = null;
function loadLangStores(lang) {
  var sfx = lang === 'tr' ? '' : '.' + lang;
  var candidates = [path.join(__dirname, 'memory' + sfx + '.json'), '/media/developer/temp/tos-subs-memory' + sfx + '.json', '/tmp/tos-subs-memory' + sfx + '.json'];
  cacheByEn = {}; MEMORY_FILE = null; fpStore = []; fpDirty = false; memoryDirty = false;
  for (var i = 0; i < candidates.length; i++) {
    try {
      if (fs.existsSync(candidates[i])) { var m = JSON.parse(fs.readFileSync(candidates[i], 'utf8')); Object.keys(m).forEach(function (k) { cacheByEn[k] = m[k]; }); }
      fs.writeFileSync(candidates[i] + '.yaz', 'ok'); fs.unlinkSync(candidates[i] + '.yaz');
      MEMORY_FILE = candidates[i]; break;
    } catch (e) {}
  }
  FP_FILE = MEMORY_FILE ? MEMORY_FILE.replace(/(tos-subs-)?memory(\.[A-Za-z-]+)?\.json$/, function (m, p, l) { return (p || '') + 'fp' + (l || '') + '.json'; }) : null;
  try { if (FP_FILE && fs.existsSync(FP_FILE)) fpStore = JSON.parse(fs.readFileSync(FP_FILE, 'utf8')).map(function (e) { return { w: e.w, h: e.h, bits: unpackBits(e.b, 1920), en: e.en }; }); } catch (e) {}
}
// Hedef dil değişince: bekleyen kayıtlar yazılır, yeni dilin hafızası yüklenir, ekrandaki sonuç ve önbellekler temizlenir.
function applyLanguage(code) {
  try { if (memoryDirty && MEMORY_FILE) fs.writeFileSync(MEMORY_FILE, JSON.stringify(cacheByEn)); } catch (e) {}
  try { if (fpDirty && FP_FILE) fs.writeFileSync(FP_FILE, JSON.stringify(fpStore.map(function (e) { return { w: e.w, h: e.h, b: packBits(e.bits), en: e.en }; }))); } catch (e) {}
  LANG = code; SETTINGS.lang = code; saveSettings();
  buildPrompts(); loadLangStores(code);
  prevEn = ''; sigCache = []; recent = [];
  log('target language: ' + code + ' (' + LANGS[code][0] + ')');
  emit({ clear: true, status: 'lang', lang: code });
}
loadLangStores(LANG);
function fpLookup(fp, need) {
  if (!fp) return null;
  var best = null, bestV = 0, bestShared = false;
  // Önce bu TV'nin kendi şekilleri, sonra herkesin ortak şekilleri (aynı oyun, aynı 960x540 kare: şekil TV'den TV'ye aynı)
  (LANG === 'tr' ? [fpStore, sharedFps] : [fpStore]).forEach(function (store, si) {
    for (var i = 0; i < store.length; i++) {
      var e = store[i], tol = need > FP_MATCH ? 2 : 5; if (Math.abs(e.w - fp.w) > tol || Math.abs(e.h - fp.h) > tol) continue;
      var v = fpSim(fp, e); if (v > bestV) { bestV = v; best = e; bestShared = si === 1; }
    }
  });
  if (!best || bestV < (need || FP_MATCH)) return null;
  var tr = memLookup(normEn(best.en));
  return tr ? { en: best.en, tr: tr, sim: bestV, shared: bestShared } : null;
}
function fpRemember(fp, en) {
  if (!fp || !en) return;
  for (var i = 0; i < fpStore.length; i++) if (fpStore[i].en === en && fpSim(fp, fpStore[i]) > 0.95) return;   // zaten var
  fpStore.push({ w: fp.w, h: fp.h, bits: fp.bits, en: en }); if (fpStore.length > 5000) fpStore.shift();
  fpDirty = true;
  // Ortak şekil hafızasına da gönder (cümleyle birlikte; cümle havuzda zaten varsa sadece şekli eklenir)
  if (!sharedOn() || fp.w < 0.3 * 960) return;   // kısa satırın şekli yanıltıcı: paylaşma
  var k = normEn(en), fpx = { w: fp.w, h: fp.h, b: packBits(fp.bits) };
  for (var j = 0; j < sharedQueue.length; j++) if (normEn(sharedQueue[j].en) === k) { sharedQueue[j].fp = fpx; return; }
  if (sharedFpKeys[k]) return;
  var tr = cacheByEn[k] || sharedByEn[k];
  if (tr && sharedQueue.length < 500) sharedQueue.push({ en: en, tr: tr, fp: fpx });
}
setInterval(function () {
  if (!fpDirty || !FP_FILE) return; fpDirty = false;
  writeFileSafe(FP_FILE, JSON.stringify(fpStore.map(function (e) { return { w: e.w, h: e.h, b: packBits(e.bits), en: e.en }; })), function (e) { if (e) log('parmak izi yazılamadı: ' + e.message); });
}, 7000);

var memoryDirty = false;
// Hatalı kayıt: İngilizce yerine bizim Türkçe yazımız okunmuş, ya da İngilizcede olmayan bir küfür eklenmiş. Hafızaya alınmaz,
// eski hafızadan ve ortak hafızadan gelenler de atılır (önceki sürümün talimatı küfrü abartıyordu).
var TR_SWEAR = /(^|[\s"'.,!?…:;(-])(sik|amk\b|amına|amın\b|ananı|anasını|orospu|piç|yarra|yarağ|defol)/;   // büyük-küçük harfe duyarsız değil: "sık" (ateş et) ≠ "sik"
var EN_SWEAR = /\b(fuck|shit|bitch|ass\b|asses|asshole|dick|damn|hell\b|cunt|prick|bastard|pussy|cock|motherf|piss|crap|screw|whore|slut|jesus|christ|goddamn|bullshit|freakin|frickin|get (out|lost)|beat it|scram|bugger|bloody|twat|wanker|jerk|penis|nuts|balls|b\b|ho\b|hoe|son of a)/i;
function trLower(t) { return String(t || '').replace(/I/g, 'ı').replace(/İ/g, 'i').toLowerCase(); }
function badPair(en, tr) {
  if (LANG !== 'tr') return false;   // bu denetimler Türkçeye özel (küfür/harf)
  if (/[ğşıİĞŞ]/.test(String(en))) return true;
  return TR_SWEAR.test(trLower(tr)) && !EN_SWEAR.test(String(en));
}
function cleanMemory(map) {
  var n = 0; Object.keys(map).forEach(function (k) { if (badPair(k, map[k])) { delete map[k]; n++; } }); return n;
}
function remember(en, tr) {
  var k = normEn(en); if (!k || !tr) return;
  if (badPair(en, tr)) return;
  if (cacheByEn[k] === tr) return;
  cacheByEn[k] = tr; memoryDirty = true;
  if (!sharedByEn[k]) sharedAdd(en, tr);
}
// Önce bu TV'nin kendi hafızası (tutarlılık), sonra herkesin ortak hafızası
function memLookup(k) { return (k && (cacheByEn[k] || (LANG === 'tr' ? sharedByEn[k] : null))) || null; }

// --- Ortak hafıza (isteğe bağlı sunucu) ---
// TV açılışta ortak hafızayı bir kez indirir, sonra yarım saatte bir sadece yenileri alır; bilinen cümleler
// yine TV'nin içinden anında bulunur. Yeni çeviriler 30 sn'de bir toplu gönderilir. Sunucuya resim gitmez,
// sadece İngilizce cümle ve Türkçesi. Kapatmak için settings.json: { "share": false }
var SHARED_URL = CONFIG.sharedServer || '';   // ortak çeviri hafızası/anahtarsız mod: yalnızca config.local.json'da sharedServer verilirse açılır
var sharedByEn = {}, sharedSince = 0, sharedQueue = [], sharedBusy = false, sharedLastSync = 0;
var sharedFps = [], sharedFpKeys = {}, sharedFpRaw = [];
var sharedSeeded = false;
// Bir kerelik: bu TV'de biriken şekilleri (cümlesi bilinen, uzun satır) ortak havuza gönder; 30 sn'de bir 50'şer gider
function seedSharedFps() {
  if (!sharedOn()) return;
  var n = 0;
  for (var i = fpStore.length - 1; i >= 0 && sharedQueue.length < 480; i--) {
    var e = fpStore[i], k = normEn(e.en), tr = cacheByEn[k] || sharedByEn[k];
    if (!tr || sharedFpKeys[k] || e.w < 0.3 * 960) continue;
    sharedFpKeys[k] = 1;   // tekrar kuyruğa girmesin
    sharedQueue.push({ en: e.en, tr: tr, fp: { w: e.w, h: e.h, b: packBits(e.bits) } }); n++;
  }
  if (n) log('Ortak şekil hafızasına gönderilmek üzere ' + n + ' şekil sıraya alındı');
}   // ortak şekil hafızası: [{ w, h, bits, en }]
function addSharedFps(list) {
  var n = 0, seen = {};
  sharedFpRaw.forEach(function (r) { seen[r[0] + '|' + r[1] + '|' + r[2]] = 1; });
  (list || []).forEach(function (r) {
    var id = r[0] + '|' + r[1] + '|' + r[2]; if (seen[id]) return; seen[id] = 1;
    try { sharedFps.push({ w: r[1], h: r[2], bits: unpackBits(r[3], 1920), en: r[0] }); sharedFpKeys[r[0]] = 1; sharedFpRaw.push(r); n++; } catch (e) {}
  });
  return n;
}
var SHARED_FILE = path.join(__dirname, 'shared.json');
var sharedAgent = new https.Agent({ keepAlive: true, maxSockets: 2 });
try { var sj = JSON.parse(fs.readFileSync(SHARED_FILE, 'utf8')); sharedByEn = sj.lines || {}; sharedSince = sj.since || 0; addSharedFps(sj.fps); } catch (e) {}
setTimeout(function () { var a = cleanMemory(cacheByEn), b = cleanMemory(sharedByEn); if (a) memoryDirty = true; if (a || b) log('hafıza temizlendi: ' + a + ' kendi, ' + b + ' ortak hatalı kayıt atıldı'); }, 1000);
function sharedOn() { return SETTINGS.share !== false && !!SHARED_URL && LANG === 'tr'; }   // ortak hafıza yalnızca Türkçe paketi için
function sharedReq(method, p, body) {
  if (!SHARED_URL) return Promise.resolve({ status: 0 });
  return new Promise(function (resolve) {
    var u = new URLCtor(SHARED_URL + p), data = body ? Buffer.from(JSON.stringify(body)) : null;
    var req = https.request({ hostname: u.hostname, path: u.pathname + u.search, method: method, agent: sharedAgent,
      headers: Object.assign({ 'Accept-Encoding': 'gzip', 'User-Agent': 'tos-subs-tv' }, data ? { 'Content-Type': 'application/json', 'Content-Length': data.length } : {}) },
      function (res) {
        var chunks = []; res.on('data', function (c) { chunks.push(c); });
        res.on('end', function () {
          var buf = Buffer.concat(chunks);
          var done = function (b) { var o = null; try { o = JSON.parse(b.toString('utf8')); } catch (e) {} resolve({ status: res.statusCode, json: o }); };
          if (res.headers['content-encoding'] === 'gzip') require('zlib').gunzip(buf, function (e, out) { done(e ? Buffer.from('') : out); }); else done(buf);
        });
      });
    req.on('error', function () { resolve({ status: 0, json: null }); });
    req.setTimeout(20000, function () { req.destroy(); });
    if (data) req.write(data); req.end();
  });
}
async function sharedRegister() {
  if (SETTINGS.device && SETTINGS.deviceToken) return true;
  var r = await sharedReq('POST', '/v1/register');
  if (r.status === 200 && r.json && r.json.device) { SETTINGS.device = r.json.device; SETTINGS.deviceToken = r.json.token; saveSettings(); log('Ortak hafızaya kayıt olundu'); return true; }
  return false;
}
async function sharedSync() {
  if (!sharedOn() || sharedBusy) return; sharedBusy = true;
  try {
    var full = !sharedSince;
    var r = await sharedReq('GET', '/v1/pack' + (sharedSince ? '?since=' + sharedSince : ''));
    if (r.status === 200 && r.json && r.json.lines) {
      var n = 0; Object.keys(r.json.lines).forEach(function (k) { if (badPair(k, r.json.lines[k])) return; if (sharedByEn[k] !== r.json.lines[k]) n++; sharedByEn[k] = r.json.lines[k]; });
      sharedSince = r.json.now || Date.now(); sharedLastSync = Date.now();
      var nf = addSharedFps(r.json.fps);
      if (!sharedSeeded) { sharedSeeded = true; setTimeout(seedSharedFps, 5000); }
      if (n || nf) writeFileSafe(SHARED_FILE, JSON.stringify({ since: sharedSince, lines: sharedByEn, fps: sharedFpRaw }), function () {});
      log('Ortak hafıza: ' + Object.keys(sharedByEn).length + ' cümle (' + n + ' yeni), ' + sharedFps.length + ' şekil (' + nf + ' yeni)');
      if (full) setTimeout(function () { sharedSync().catch(function () {}); }, 3000);   // tam paket birkaç dk eski olabilir: hemen yenileri de al
    } else log('Ortak hafıza alınamadı (' + r.status + ')');
  } finally { sharedBusy = false; }
}
function sharedAdd(en, tr) {
  if (!sharedOn() || sharedQueue.length > 500) return;
  for (var i = 0; i < sharedQueue.length; i++) if (sharedQueue[i].en === en) return;
  sharedQueue.push({ en: en, tr: tr });
}
async function sharedFlush() {
  if (!sharedOn() || !sharedQueue.length) return;
  if (!(await sharedRegister())) return;
  var batch = sharedQueue.splice(0, 50);
  var r = await sharedReq('POST', '/v1/add', { device: SETTINGS.device, token: SETTINGS.deviceToken, lines: batch });
  if (r.status === 200) { log('Ortak hafızaya gönderildi: ' + (r.json && r.json.added) + ' cümle'); return; }
  if (r.status === 401) { delete SETTINGS.device; delete SETTINGS.deviceToken; saveSettings(); }
  if (r.status !== 429) sharedQueue = batch.concat(sharedQueue).slice(0, 500);   // olmadıysa sonra tekrar dene
}
setInterval(function () { if (running) sharedFlush().catch(function () {}); }, 30000);

// --- Uyumluluk raporu (anonim): TV modeli, webOS sürümü, ekran okuma sonucu, süreler ---
// Seri numarası, IP, görüntü ya da kişisel bilgi GÖNDERİLMEZ. Kapatmak için settings.json: { "share": false }
var APP_VERSION = (function () { try { return require('./package.json').version; } catch (e) { return ''; } })();
var compat = { capTimes: [], capSent: false, trSent: false, info: null };
async function tvInfo() {
  if (compat.info) return compat.info;
  var info = { model: '', webos: '', fw: '' };
  try { var s = await getSession(); var r = await s.request('ssap://system/getSystemInfo', {}); info.model = String((r && r.modelName) || '').split('.')[0]; } catch (e) {}
  try { var o = JSON.parse(fs.readFileSync('/var/run/nyx/os_info.json', 'utf8')); info.webos = 'webOS ' + (o.webos_release || ''); info.fw = o.core_os_release || ''; } catch (e) {}
  compat.info = info; return info;
}
async function sendCompat(fields) {
  if (!sharedOn()) return;
  try {
    if (!(await sharedRegister())) return;
    var info = await tvInfo(); if (!info.model) return;
    var body = Object.assign({ device: SETTINGS.device, token: SETTINGS.deviceToken, model: info.model, webos: info.webos, fw: info.fw, app: APP_VERSION }, fields);
    var r = await sharedReq('POST', '/v1/compat', body);
    log('Uyumluluk raporu gönderildi (' + info.model + ', ' + info.webos + '): ' + (r.status === 200 ? 'tamam' : r.status));
  } catch (e) {}
}
function compatCapture(ms) {
  if (compat.capSent || !(ms > 0)) return;
  compat.capTimes.push(ms);
  if (compat.capTimes.length >= 20) {
    compat.capSent = true;
    var avg = compat.capTimes.reduce(function (a, b) { return a + b; }, 0) / compat.capTimes.length;
    sendCompat({ capture: true, captureMs: Math.round(avg) });
  }
}
function compatTranslate(ms) { if (compat.trSent || !(ms > 0)) return; compat.trSent = true; sendCompat({ capture: true, translateMs: Math.round(ms) }); }
setInterval(function () { if (running && Date.now() - sharedLastSync > 30 * 60000) sharedSync().catch(function () {}); }, 60000);
setInterval(function () {
  if (!memoryDirty || !MEMORY_FILE) return;
  memoryDirty = false;
  writeFileSafe(MEMORY_FILE, JSON.stringify(cacheByEn), function (e) { if (e) { memoryDirty = true; log('hafıza yazılamadı: ' + e.message); } });
}, 5000);
var reqSeq = 0, inFlight = 0, lastReqAt = 0, safetyRead = false, freshNext = false, safetyGap = 1800, peekSawEmpty = false, lastTiming = '', retried = {}, underBoxReq = {}, lastPeekAt = 0, lastColorAt = 0, lastColor = null;
var shade = null, rebase = false, peekAckAt = 0;   // ekrandaki Türkçe kutunun yeri (kare oranı) — uygulama bildirir

// Yakalama: iki istek üst üste (TV her biri için ~340 ms harcıyor); en son kare işlenir.
var latest = null, frameSignal = null, capFails = 0;
var loopGen = 0, lastLoopAt = Date.now();   // döngü nesli: bekçi boru hattını yeniden başlatınca eski döngü/işçiler kendiliğinden çıkar
function waitFrame() { return new Promise(function (r) { frameSignal = r; }); }
var lastTrError = '';
var workersAlive = 0, trFails = 0;   // trFails: art arda başarısız çeviri (3'te TV'de uyarı çıkar)
async function captureWorker(delay, gen) {
  workersAlive++;
  try {
  await sleep(delay);
  while (running && gen === loopGen) {
    try {
      var t = Date.now();
      var buf = await withTimeout(captureFrame(), 6000, 'yakalama'); stats.frames++;
      PERF.add('captureMs', Date.now() - t); PERF.mark('lastCapture'); PERF.count('frames');
      latest = { buf: buf, capMs: Date.now() - t, startedAt: t };
      if (frameSignal) { var f = frameSignal; frameSignal = null; f(); }
      capFails = 0;
    } catch (e) {
      stats.errors++; capFails++; log('yakalama hatası: ' + (e && e.message));
      if (capFails === 6) { emit({ status: 'captureFailed' }); if (!compat.capSent) { compat.capSent = true; sendCompat({ capture: false }); } event({ tur: 'uyumsuz', sebep: String(e && e.message).slice(0, 120) }); }
      await sleep(1000);
    }
  }
  } finally { workersAlive--; }
}

async function loop() {
  if (running) return; running = true;
  var myGen = ++loopGen; lastLoopAt = Date.now();
  if (!CONFIG.geminiKey && !(await setupKeyless().catch(function () { return false; }))) { log('No Gemini key: opening setup screen'); emit({ status: 'nokey' }); }
  else if (!CONFIG.geminiKey) emit({ status: 'keyless' });
  await initDecoder(); lastLoopAt = Date.now();
  if (CONFIG.bench && CONFIG.bench.length) { try { await bench(); } catch (e) { log('kıyas hatası: ' + e.message); } }
  if (CONFIG.netTest) {   // TV → Google gidiş-dönüş ve örnek çeviri süresi
    try {
      var pings = [];
      for (var pi = 0; pi < 6; pi++) { var tp = Date.now(); await httpsJson('GET', '/v1beta/models/' + MODEL); pings.push(Date.now() - tp); }
      var gens = [], sample = null; try { sample = fs.readFileSync(path.join(__dirname, 'bench.jpg')); } catch (e) {}
      for (var gi = 0; sample && gi < 3; gi++) { var r = await readAndTranslate(sample); gens.push(r.ms); }
      var net = await lunaCall('luna://com.palm.connectionmanager/getStatus', {});
      log('AĞ TESTİ: bağlantı ' + (net && net.wired && net.wired.state === 'connected' ? 'kablo' : (net && net.wifi && net.wifi.state === 'connected' ? 'wifi' : '?')) +
        ', Google gidiş-dönüş ' + pings.join('/') + ' ms, örnek çeviri ' + gens.join('/') + ' ms');
    } catch (e) { log('ağ testi hatası: ' + e.message); }
  }
  captureWorker(0, myGen); captureWorker(170, myGen);   // 2 istek üst üste (ölçüm: 3 istek kareyi 0,55→0,83 sn yavaşlatıyor, sıklığı artırmıyor)
  var lastSentSig = null, lastReqSig = null, shownSig = null, shown = '', emptyFrames = 0;
  var boxOpen = false, pendingSince = 0, boxBbox = null, peekSince = 0, minUntil = 0;
  // Okuma süresi: Türkçe, İngilizce erken kalksa bile en az bu kadar ekranda kalır (yeni cümle gelirse onun yerine geçer).
  function readTime(tr) { tr = String(tr); var wide = (tr.match(/[\u0E00-\u0E7F\u3040-\u30FF\u3400-\u9FFF\uAC00-\uD7AF]/g) || []).length; return Math.max(2500, Math.min(7000, 1800 + (tr.length + wide * 2) * 55)); }
  function union(a, b) { if (!a) return b; if (!b) return a; return { x0: Math.min(a.x0, b.x0), y0: Math.min(a.y0, b.y0), x1: Math.max(a.x1, b.x1), y1: Math.max(a.y1, b.y1) }; }
  function openBox(msg) { if (!boxOpen) peekSawEmpty = false; boxOpen = true; if (msg.bbox) boxBbox = union(boxBbox, msg.bbox), msg.bbox = boxBbox; msg.placement = placement; emit(msg); }
  function closeBox() { peekSince = 0; if (boxOpen) { event({ tur: 'kapandı', tr: shown }); if (lines.length) prevLine = { tr: lines[lines.length - 1].tr, en: lines[lines.length - 1].en, at: Date.now() }; boxOpen = false; peekSawEmpty = false; shown = ''; lines = []; shownSig = null; pendingSince = 0; boxBbox = null; emit({ clear: true }); } }
  // İngilizce, kutunun örttüğü alandan taştıysa (ör. ikinci satır geldi) kutuyu büyüt.
  function growBox(b) {
    if (!boxOpen || !b || !boxBbox) return;
    var m = 0.004;
    if (b.x0 < boxBbox.x0 - m || b.x1 > boxBbox.x1 + m || b.y0 < boxBbox.y0 - m || b.y1 > boxBbox.y1 + m) {
      boxBbox = union(boxBbox, b); emit({ bbox: boxBbox, placement: placement });
    }
  }
  var latestShownSeq = 0;
  function sendOk() { return !BACKOFF.active() && canTranslate() && Date.now() > quotaUntil && inFlight < 3; }
  // Ekrandaki Türkçe satırlar: yeni cümle eskisini SİLMEZ, altına eklenir. En fazla 3 cümle; her biri okuma süresi kadar
  // (uzunluğuna göre 2,5–7 sn) kalır, süresi dolan üstten düşer. Geç gelen eski cümle, en yeninin üstüne yerleşir.
  var lines = [], recentShown = {}, prevLine = null;   // { tr, en, until } · recentShown: İngilizce → son gösterim · prevLine: kutu kapanırken son cümle
  var incompleteAt = 0;   // son cümle noktalama işaretiyle bitmedi: devamı için yeniden okunacak
  function endsSentence(en) { return /[.!?…]["'”’)\]]*\s*$/.test(String(en || '')); }
  function linesText() { return lines.map(function (e) { return e.tr; }).join('\n'); }
  function pushLine(tr, older, en) {
    var now = Date.now();
    lines = lines.filter(function (e, i) { return e.until > now || i === lines.length - 1; });   // bir önceki cümle hep kalır
    if (!lines.length && prevLine && now - prevLine.at < 20000) lines = [{ tr: prevLine.tr, en: prevLine.en, until: now }];
    // Aynı cümlenin devamı geldiyse (ilk okumada ikinci satır eksikti) son satırı tam haliyle değiştir
    var last = lines[lines.length - 1], ne = normEn(en || '');
    if (!older && last && last.en && ne && ne !== normEn(last.en) && ne.indexOf(normEn(last.en)) === 0) {
      last.tr = tr; last.en = en; last.until = Math.max(last.until, now + readTime(tr));
      log('yarım cümle tamamlandı: ' + en);
      return true;
    }
    for (var i = 0; i < lines.length; i++) if (lines[i].tr === tr) { lines[i].until = Math.max(lines[i].until, now + 1500); return false; }
    var rk = normEn(en || tr);
    if (rk && recentShown[rk] && now - recentShown[rk] < 10000) return false;   // az önce gösterildi, süresi doldu: tekrar yazma
    if (rk) recentShown[rk] = now;
    var e = { tr: tr, en: en || '', until: now + readTime(tr) };
    if (older && lines.length) lines.splice(lines.length - 1, 0, e); else lines.push(e);
    while (lines.length > 3) lines.shift();
    return true;
  }
  function showLines(en, bbox) {
    shown = linesText(); pendingSince = 0;
    minUntil = Math.max.apply(null, lines.map(function (e) { return e.until; }).concat([Date.now() + 1500]));
    openBox({ en: en, tr: shown, bbox: bbox });
  }
  // Birikmesin: uzun oturumlarda sınırsız büyüyen kayıtlar (cümle → son gösterim zamanı)
  function pruneState() { perf.pruneByAge(recentShown, 60000); }
  // Süresi dolan üst satırları düşür (en yeni satır, İngilizce ekrandayken kalır)
  function pruneLines() {
    if (!boxOpen || lines.length < 2) return;
    var now = Date.now(), n = lines.length, keep = lines.filter(function (e, i) { return e.until > now || i >= n - 2; });   // bir önceki + en yeni hep kalır
    if (keep.length < lines.length) { lines = keep; shown = linesText(); emit({ tr: shown, keep: true }); }
  }
  function show(seq, sig, out, ms, bbox) {
    if (ms != null) {   // çeviri geldi
      if (trFails >= 3) emit({ status: 'trOk' }); trFails = 0; BACKOFF.ok();
      PERF.add('e2eMs', ms); if (out && out.ms) PERF.add('geminiMs', out.ms); if (out && out.tr && out.src !== 'hafıza') PERF.count('newTr');
    }
    if (out && out.spk && out.tr) out = Object.assign({}, out, { tr: withSpeaker(out.tr, out.spk) });   // "Jason: …"
    // Hızlı konuşmada çeviriler sırasız dönebilir; hiçbir cümle atılmaz.
    if (seq < latestShownSeq) {
      if (out.tr && pushLine(out.tr, true, out.en)) {
        showLines(out.en, bbox || sig.bbox);
        log('geç gelen önceki cümle de eklendi: ' + (out.en || '-'));
        event({ tur: 'çok_satır', sebep: 'geç gelen', en: out.en, tr: shown });
      }
      return;
    }
    var stale = seq !== reqSeq;
    if (stale && !out.tr) { PERF.count('staleDropped'); return; }                         // eski istekten boş sonuç: ekrandakine dokunma
    latestShownSeq = seq;
    if (out.tr) {
      var added = pushLine(out.tr, false, out.en);
      safetyGap = added ? 1800 : Math.min(5000, safetyGap * 2);   // aynı cümleyi yine bulduysa kontrolü seyrekleştir (boşa istek olmasın)
      incompleteAt = (out.en && !endsSentence(out.en)) ? Date.now() : 0;
      if (added && lines.length > 1) event({ tur: 'çok_satır', satır: lines.length, en: out.en });
      shownSig = stale ? null : sig;
      showLines(out.en, bbox || sig.bbox);
      if (stale) log('geç gelen çeviri gösterildi (sıradaki yolda)');
    }
    else if (shown && Date.now() < minUntil) { pendingSince = 0; emit({ peekEnd: true }); }
    else closeBox();
    if (out.rejected) log('REDDEDİLDİ (' + out.rejected + ')');
    if (out.early && ms > 0 && out.src !== 'hafıza') compatTranslate(ms);
    if (out.early) { log('çeviri ' + ms + ' ms (' + (out.src === 'hafıza' ? 'HAFIZADAN' : 'YENİ') + ', Gemini ' + out.ms + ' ms; ' + lastTiming + '): ' + (out.en ? out.en + ' → ' : '') + out.tr); return; }
    log((ms != null ? 'çeviri ' + ms + ' ms (Gemini ' + out.ms + ' ms' + (out.reused ? '' : ', YENİ BAĞLANTI') + (out.hedged ? ', YEDEK İSTEK KAZANDI' : '') + '; ' + lastTiming + ')' : 'önbellek') + ': ' + (out.en || '(altyazı yok)'));
  }
  while (running && myGen === loopGen) {
    try {
      lastLoopAt = Date.now();
      if (Date.now() - lastBeat > 10000) { lastBeat = Date.now(); housekeeping(); pruneState(); if (Date.now() - lastPerfLog > 60000) { lastPerfLog = Date.now(); log(perfLine()); }
        log('nabız: kare ' + stats.frames + ', istek ' + stats.calls + ', önbellek ' + stats.cacheHits + ', hata ' + stats.errors + ', parmak izi ' + fpStore.length + ' (isabet ' + (stats.fpHits || 0) + '), güvence ' + (stats.safety || 0) + ', bekleyen ' + inFlight + (shade ? ', kutu açık' : '')); }
      loopStage = 'kare bekleniyor';
      if (!latest && workersAlive === 0) { log('ekran okuma durmuştu, yeniden başlatılıyor'); captureWorker(0, myGen); captureWorker(170, myGen); }   // uygulama durup açılınca işçiler kalmasın
      if (!latest) await withTimeout(waitFrame(), 8000, 'kare');
      var fr = latest; latest = null;
      if (!fr) continue;
      loopStage = 'çözme';
      var tDec = Date.now();
      var img = await decodeJpeg(fr.buf); PERF.add('decodeMs', Date.now() - tDec);
      compatCapture(fr.capMs);
      try { helpTick(img); } catch (e) { log('ipucu hatası: ' + e.message); }
      pruneLines();
      var tSig = Date.now();
      var region = EN_REGION;
      if (placement === 'bottom') {
        region = EN_REGION_BOTTOM;
        // Kutu (önceki cümleyle iki satır olunca) yukarı uzayabilir: okuma alanı kutunun hemen üstünde bitsin, kendi Türkçemizi okumayalım
        if (shade && shade.y0 < region.y1) region = { x0: region.x0, x1: region.x1, y0: region.y0, y1: Math.max(region.y0 + 0.03, shade.y0 - 0.004) };
      }
      var box = regionBox(img, region);
      var sh = shade;
      var sig = signature(img, box, sh); PERF.add('sigMs', Date.now() - tSig); PERF.count('framesAnalyzed');
      if (rebase) {
        // Kutu açıldı / büyüdü: maske değiştiği için imza da biraz değişir. Yazı aynıysa bu kareyi yeni referans al;
        // bu arada yeni bir cümle geldiyse referansı bozma ki değişim fark edilsin.
        rebase = false;
        if (sigDiff(sig, lastSentSig) < 0.5) { lastSentSig = sig; if (shown) shownSig = sig; continue; }
      }
      var hasText = looksLikeSubtitle(sig);   // sadece ortalanmış, ince çizgili yazı satırı altyazı sayılır
      debugFrame(fr.buf, (boxOpen ? (shown ? 'TR' : 'BOS-KUTU') : 'kutu-yok') + '_' + (hasText ? 'yazi' : 'bos'));
      if (hasText) growBox(sig.bbox);
      if (boxOpen && Date.now() - lastColorAt > 700) {
        lastColorAt = Date.now();
        // Kutunun hemen üstündeki şeridi örnekle (kutunun kendi rengi karışmasın); kutu yoksa yazı alanını
        var ref = shade ? { x0: shade.x0, x1: shade.x1, y0: Math.max(0, shade.y0 - 0.05), y1: Math.max(0.01, shade.y0 - 0.005) }
                        : (sig.bbox ? { x0: sig.bbox.x0 - 0.03, x1: sig.bbox.x1 + 0.03, y0: sig.bbox.y0 - 0.02, y1: sig.bbox.y1 + 0.02 } : null);
        var col = ref && sceneColor(img, ref);
        if (col) {
          var dark = col.map(function (v) { return Math.round(v * 0.42); });   // koyu ton: beyaz yazı okunur kalsın
          if (!lastColor || Math.abs(dark[0] - lastColor[0]) + Math.abs(dark[1] - lastColor[1]) + Math.abs(dark[2] - lastColor[2]) > 18) {
            lastColor = dark; emit({ bg: dark });
          }
        }
      }
      // Kutu açıkken düzenli göz at: Türkçe kutu İngilizceyi örttüğü için altı "yazı yok" görünebilir ve yeni cümle
      // fark edilmez. Yazı görünsün görünmesin, kutu açık olduğu sürece kutu bir an hafifçe açılır ve net kare okunur.
      if (placement === 'cover' && boxOpen && !peekSince && inFlight === 0 && Date.now() > quotaUntil &&
          Date.now() - Math.max(lastReqAt, lastPeekAt) > safetyGap) {
        peekSince = Date.now(); peekAckAt = 0; lastPeekAt = Date.now(); emit({ peek: true, soft: true });
        freshNext = true; lastSentSig = null; emptyFrames = 0; stats.safety = (stats.safety || 0) + 1; event({ tur: 'güvence_okuması' });
        continue;
      }
      if (!hasText) {
        PERF.count('framesEmpty');
        if (peekSince) {   // göz atma karesinde yazı yok: İngilizce gerçekten bitmiş; kutuyu eski koyuluğuna döndür
          var rdy = peekAckAt && fr.startedAt > peekAckAt;
          if (!rdy && Date.now() - peekSince < 2000) continue;
          peekSince = 0; freshNext = false; peekSawEmpty = true; emit({ peekEnd: true });
        }
        emptyFrames++;
        if (emptyFrames >= 2) {
          lastSentSig = null;
          if (shown && Date.now() < minUntil) { /* okuma süresi dolmadı: Türkçe kalsın */ }
          else if (placement === 'cover' && boxOpen && !peekSawEmpty) {
            // Kutu İngilizceyi örtüyor: "yazı yok" görünmesi yanıltıcı olabilir. Kapatmadan önce net bir kareyle bak.
            if (!peekSince && inFlight === 0) { peekSince = Date.now(); peekAckAt = 0; lastPeekAt = Date.now(); emit({ peek: true, soft: true }); }
          }
          else { reqSeq++; closeBox(); }
        }
      } else {
        emptyFrames = 0; peekSawEmpty = false;
        if (peekSince) {
          var ready = peekAckAt && fr.startedAt > peekAckAt;
          if (!ready && Date.now() - peekSince < 2000) continue;          // göz atma karesini bekle
          peekSince = 0; lastSentSig = null;                                  // bu kareyle istek gönderilsin
        }
        if (pendingSince && Date.now() - pendingSince > 3500) { pendingSince = 0; if (shown) emit({ peekEnd: true }); else closeBox(); }
        // Güvence okuması: Türkçe kutu İngilizceyi örttüğü için, benzer uzunluktaki yeni cümle kutunun altından fark
        // edilmeyebilir. Kutu açıkken 2,2 sn boyunca okuma yapılmadıysa bir kez okunur; yazı aynıysa ekran değişmez.
        safetyRead = false;
        if (incompleteAt && Date.now() - incompleteAt > 600 && inFlight === 0 && !peekSince) {
          incompleteAt = 0;
          if (boxOpen && placement === 'cover') { peekSince = Date.now(); peekAckAt = 0; lastPeekAt = Date.now(); emit({ peek: true }); }
          lastSentSig = null; freshNext = true; event({ tur: 'yarım_cümle_okuması' });
          if (peekSince) continue;
        }
        var changedSig = sigDiff(sig, lastSentSig) > CHANGED; if (!changedSig) PERF.count('framesUnchanged');
        if (changedSig) {   // yeni / farklı yazı
          // Altyazı belirirken solup parlar: uçuşta aynı yazı için istek varsa yenisini gönderme.
          // (Referans güncellenmez: çeviri dönünce yazı hâlâ farklıysa yeni istek gider; arka arkaya gelen cümle kaçmaz.)
          if (inFlight > 0 && sigDiff(sig, lastReqSig) < 0.15) { PERF.count('debounced'); continue; }
          // Kutu altındaki yeni İngilizce önce kutu tam koyuyken okunur (parlatılarak). Bu okuma başarısız olursa
          // kutu bir an %75 koyuluğa iner (göz atma) ve sonraki net kareyle tekrar okunur.
          var underBox = placement === 'cover' && boxOpen && shown && sigDiff(sig, shownSig) > CHANGED;
          // Yeni İngilizce eski Türkçe kutunun ALTINDA belirdi: karanlıkta okumayı denemeden hemen göz at (kutu bir an
          // saydamlaşır, sonraki net kareyle okunur). Karanlık okuma çoğu zaman boş döner ve kısa cümle kaybolurdu.
          if (underBox && !safetyRead && Date.now() - lastPeekAt > 2500) {
            peekSince = Date.now(); peekAckAt = 0; lastPeekAt = Date.now();
            emit({ peek: true }); event({ tur: 'göz_atma', sebep: 'kutu altında yeni yazı' });
            lastSentSig = null; continue;
          }
          var fresh = safetyRead || freshNext; freshNext = false;
          lastSentSig = sig; lastReqSig = sig; lastReqAt = Date.now();
          debugFrame(fr.buf, 'ISTEK', true);
          event({ tur: 'altyazı_görüldü', yakalama_ms: fr.capMs, kutu: boxOpen, yerlesim: placement });
          var seq = ++reqSeq, hit = null;
          if (underBox && !peekSince && Date.now() - lastPeekAt > 3000) underBoxReq[seq] = true;   // göz atmadan sonra tekrar döngüye girmesin
          if (!fresh) for (var c = 0; c < sigCache.length; c++) {
            var sc = sigCache[c];
            if (!sc.out.tr && (boxOpen || Date.now() - (sc.at || 0) > 6000)) continue;   // 'altyazı yok' cevabı kısa süre geçerli: cümle kaybolmasın
            if (sigDiff(sig, sc.sig) < SAME) { hit = sc.out; break; }
          }
          if (safetyRead) { stats.safety = (stats.safety || 0) + 1; event({ tur: 'güvence_okuması' }); }
          // (Not: şekil benzerliğiyle 'aynı cümle' tahmini kısa satırlarda yanlış eşleştirdi; kaldırıldı. Doğruluk önce.)
          lastTiming = 'yakalama ' + fr.capMs + ' ms, çözme ' + (tSig - tDec) + ' ms, imza ' + (Date.now() - tSig) + ' ms';
          // Şekil hafızası: geniş satırda normal eşik; GTA 6'nın küçük yazısındaki orta boy satırlarda (ekranın %16–30'u) çok daha sıkı eşik.
          // Çok kısa satırlarda şekil benzerliği yanıltır, orada her zaman Gemini'ye sorulur.
          var bw = sig.bbox ? sig.bbox.x1 - sig.bbox.x0 : 0;
          var fpHit = !hit && !underBox && !fresh && sig.bbox && bw > 0.16 && fpLookup(sig.bbox.fp, bw > 0.3 ? FP_MATCH : FP_MATCH_MID);
          if (fpHit) {
            hit = { en: fpHit.en, tr: fpHit.tr };
            stats.cacheHits++; stats.fpHits = (stats.fpHits || 0) + 1; PERF.count('fpHits');
            show(seq, sig, hit, null, sig.bbox);
            log('PARMAK İZİ' + (fpHit.shared ? ' (ORTAK HAVUZ)' : '') + ' (benzerlik ' + fpHit.sim.toFixed(2) + '): ' + fpHit.en);
            event({ tur: 'gösterildi', kaynak: 'parmak_izi', en: fpHit.en, tr: fpHit.tr, benzerlik: +fpHit.sim.toFixed(3), gecikme_ms: 0, yakalama_ms: fr.capMs });
          }
          else if (hit) { stats.cacheHits++; PERF.count('sigHits'); show(seq, sig, hit, null, sig.bbox); event({ tur: 'gösterildi', kaynak: 'aynı_görüntü', en: hit.en, tr: hit.tr, gecikme_ms: 0 }); }
          else if (!sendOk()) { PERF.count(BACKOFF.active() || Date.now() <= quotaUntil ? 'backoffSkips' : 'queueFull'); }
          else {
            stats.calls++; inFlight++; lastGemini = Date.now(); PERF.count('requests');
            (function (seq, sig, jpg, tc, bbox) {
              var earlyTr = null, earlySrc = '', earlyEn = '';
              withTimeout(raceTranslate(jpg, function (tr, ems, src, en, spk) {
                // Türkçe hazır (hafızadan ya da yeni çeviri): hemen göster. Sonradan bu metin değiştirilmez.
                earlyTr = tr; earlySrc = src; earlyEn = en || '';
                if (src === 'hafıza') { stats.cacheHits++; PERF.count('memHits'); }
                show(seq, sig, { en: earlyEn, tr: tr, spk: spk || '', ms: ems, reused: true, early: true, src: src }, Date.now() - tc, bbox);
                event({ tur: 'gösterildi', kaynak: src, en: earlyEn, tr: tr, gecikme_ms: Date.now() - tc, gemini_ms: ems });
              }), 8000, 'çeviri').then(function (out) {
                if (earlyTr) {
                  var k2 = normEn(out.en || earlyEn);
                  if (out.en) prevEn = out.en;
                  if (out.rejected && shown === earlyTr) {
                    log('erken gösterilen geri alındı (' + out.rejected + ')'); closeBox();
                    event({ tur: 'geri_alındı', sebep: out.rejected, tr: earlyTr });
                  }
                  if (k2 && !cacheByEn[k2] && earlySrc === 'yeni') remember(out.en || earlyEn, earlyTr);   // gösterilen sürüm hafızaya
                  if (k2 && !underBoxReq[seq] && !out.rejected && sig.bbox) fpRemember(sig.bbox.fp, out.en || earlyEn);
                  if (k2 && cacheByEn[k2] && earlySrc === 'yeni' && cacheByEn[k2] !== earlyTr)
                    event({ tur: 'farklı_çeviri_bilgi', not: 'hafızada başka sürüm var; ekrandaki değiştirilmedi', ekranda: earlyTr, hafizada: cacheByEn[k2], en: out.en });
                  sigCache.unshift({ sig: sig, out: { en: out.en || earlyEn, tr: earlyTr }, at: Date.now() }); if (sigCache.length > 300) sigCache.pop();
                  log('tamamlandı ' + (Date.now() - tc) + ' ms (' + earlySrc + '): ' + (out.en || earlyEn || '-'));
                  return;
                }
                if (!out.en && underBoxReq[seq] && boxOpen) {
                  // Koyu kutunun altından okunamadı: kutu bir an açılsın, net kareyle tekrar okunsun
                  peekSince = Date.now(); peekAckAt = 0; pendingSince = Date.now(); lastPeekAt = Date.now();
                  emit({ peek: true });
                  if (seq === reqSeq) lastSentSig = null;
                  log('kutu altından okunamadı, göz atılıyor');
                  event({ tur: 'göz_atma', sebep: 'kutu altından okunamadı' });
                  return;
                }
                if (!out.en && !retried[seq] && (looksLikeSubtitle(sig) && sig.density > 0.0015 || (boxOpen && placement === 'cover'))) {
                  // Ekranda altyazı var (ya da Türkçe kutu üstünde) ama model "yok" dedi: tekrar sor. Kutu açıksa önce
                  // belirgin göz at (kutu %60'a iner), sonraki net kareyle oku; yeni cümle kutunun altında kaybolmasın.
                  retried[seq + 1] = true;
                  if (seq === reqSeq) lastSentSig = null;
                  if (boxOpen && placement === 'cover' && !peekSince) { peekSince = Date.now(); peekAckAt = 0; lastPeekAt = Date.now(); emit({ peek: true }); freshNext = true; }
                  log('model "altyazı yok" dedi ama ekranda altyazı var; bir kez daha deneniyor');
                  event({ tur: 'tekrar_deneme', sebep: 'model altyazı yok dedi' });
                  return;
                }
                var k = normEn(out.en);
                if (out.en) prevEn = out.en;
                var known = k && memLookup(k); if (known) out.tr = known;   // aynı cümle hep aynı çeviri (kendi ya da ortak hafıza)
                if (k) remember(out.en, out.tr);
                if (k && !underBoxReq[seq] && !out.rejected && sig.bbox) fpRemember(sig.bbox.fp, out.en);
                sigCache.unshift({ sig: sig, out: out, at: Date.now() }); if (sigCache.length > 300) sigCache.pop();   // boş sonuç da: aynı gürültü için tekrar sorma
                recent.push({ sig: sig, out: out, at: Date.now() });
                show(seq, sig, out, Date.now() - tc, bbox);
              }).catch(function (e) {
                stats.errors++; log('translation error: ' + e.message + (e.status ? ' [HTTP ' + e.status + ']' : '') + (e.code ? ' [' + e.code + ']' : ''));
                lastTrError = String(e.message || e).slice(0, 140) + (e.status ? ' [HTTP ' + e.status + ']' : '') + (e.code ? ' [' + e.code + ']' : '');
                trFails++; if (trFails === 3) { lunaCall('luna://com.palm.connectionmanager/getStatus', {}).then(function (net) { emit({ status: 'trFail', online: !!(net && net.isInternetConnectionAvailable), err: lastTrError }); }); }
                var bo = BACKOFF.fail(e); PERF.count('errors'); PERF.count('backoffs'); PERF.text('lastError', lastTrError);
                log('backoff: ' + bo.kind + ' error #' + bo.fails + ', pausing requests ' + bo.delay + ' ms');
                if (seq === reqSeq) lastSentSig = null;  // tekrar denensin
              }).then(function () { inFlight = Math.max(0, inFlight - 1); });
            })(seq, sig, cropForGemini(img, tightBox(img, box, sig.bbox, sh), sh), Date.now(), sig.bbox);
          }
        }
      }
    } catch (e) {
      stats.errors++;
      log('hata: ' + (e && e.message) + ' @ ' + String(e && e.stack || '').split('\n').slice(1, 4).map(function (l) { return l.trim().replace(/^at /, '').replace(/\(.*\/([^/]+:\d+):\d+\)/, '($1)'); }).join(' < '));
      await sleep(500);
    }
  }
}


// --- v0.7.0: bakım, ölçüm uç noktası ve boru hattı bekçisi ---
var MEM_MAX = CONFIG.memoryMax || 30000, SHED_MB = CONFIG.memShedMB || 200, lastPerfLog = 0;
// Her 10 sn (nabızla birlikte): eski işaretleri at, önbellekleri sınırla, bellek yüksekse küçült
function housekeeping() {
  var now = Date.now(), freed = 0, n;
  freed += perf.pruneSeqKeys(underBoxReq, reqSeq - 100) + perf.pruneSeqKeys(retried, reqSeq - 100);
  n = sigCache.length; sigCache = sigCache.filter(function (c) { return now - (c.at || 0) < 900000; }); freed += n - sigCache.length;   // 15 dk'dan eski görüntü önbelleği
  n = perf.capObject(cacheByEn, MEM_MAX); if (n) { memoryDirty = true; freed += n; }                                                    // kalıcı hafıza sınırı
  var rssMb = Math.round(process.memoryUsage().rss / 1048576); PERF.peak('rssMb', rssMb);
  if (rssMb > SHED_MB) { sigCache = sigCache.slice(0, 50); recent = []; PERF.count('memShed'); log('memory high (' + rssMb + ' MB): caches reduced'); }
  return freed;
}
function perfLine() {
  var e = PERF.stat('e2eMs'), g = PERF.stat('geminiMs'), c = PERF.stat('captureMs'), mu = process.memoryUsage();
  function pc(x) { return x == null ? '-' : Math.round(x * 100) + '%'; }
  return 'perf: delay ' + (e.n ? e.avg + '/' + e.p95 : '-') + ' ms (avg/p95), gemini ' + (g.n ? g.avg : '-') + ' ms, capture ' + (c.n ? c.avg : '-') + ' ms, served-from-cache ' + pc(PERF.servedShare()) +
    ', frames-skipped ' + pc(PERF.skippedShare()) + ', requests ' + PERF.get('requests') + ', errors ' + PERF.get('errors') + ', backoffs ' + PERF.get('backoffs') +
    ', rss ' + Math.round(mu.rss / 1048576) + ' MB, restarts ' + PERF.get('watchdogRestarts');
}
function perfSnapshot() {
  var s = PERF.snapshot(), mu = process.memoryUsage(), rssMb = Math.round(mu.rss / 1048576);
  s.system = { rssMb: rssMb, rssPeakMb: PERF.peak('rssMb', rssMb), heapMb: Math.round(mu.heapUsed / 1048576), node: process.version };
  s.caches = { sentences: Object.keys(cacheByEn).length, shapes: fpStore.length, images: sigCache.length };
  s.backoff = BACKOFF.state(); s.running = running; s.inFlight = inFlight; s.lang = LANG; s.model = MODEL;
  return s;
}
service.register('perf', function (m) { m.respond(Object.assign({ returnValue: true }, perfSnapshot())); });
// Boru hattı bekçisi: ana döngü 30 sn'den uzun süre ilerlemediyse (hiçbir şeyi beklemeden takıldıysa) yakalama + döngü yeniden başlatılır.
// (Olay döngüsünün kendisi donarsa eski çalışan-iş-parçacığı bekçisi süreci öldürür; bu ikincisi mantıksal takılmayı yakalar.)
var STALL_MS = 30000;
function pipelineStalled(now) { return running && (now === undefined ? Date.now() : now) - lastLoopAt > STALL_MS; }
function restartPipeline(why) {
  PERF.count('watchdogRestarts'); PERF.text('lastRestart', why);
  log('WATCHDOG: ' + why + '; restarting the capture pipeline');
  running = false; latest = null; inFlight = 0; reqSeq++;   // eski döngü/işçiler nesil değişince kendiliğinden çıkar; geç gelen eski yanıtlar atılır
  loop();
}
setInterval(function () { if (pipelineStalled()) restartPipeline('loop stalled ' + Math.round((Date.now() - lastLoopAt) / 1000) + ' s at "' + loopStage + '"'); }, 5000);

// Eski bir deneme ayarı ve dosyaları kaldıysa silinir.
if (SETTINGS.dub) { delete SETTINGS.dub; saveSettings(); }
try { fs.rmSync(path.join(__dirname, 'dub-cache'), { recursive: true, force: true }); } catch (e) {}

// --- Kurulum sayfası: telefon QR kodu okutup bu sayfadan Gemini anahtarını girer (dil: telefonun tarayıcı dili) ---
var PHONE_I18N = {
  en: { title: 'setup', s1: 'Sign in with your Google account at', s2: 'Create a free key with <b>Create API key</b> and copy it.', s3: 'Paste it below and save.', ph: 'Gemini API key', btn: 'Save to TV', note: 'The key is only stored on this TV.',
    badCode: 'Invalid code. Scan the QR code on the TV again.', short: 'The key looks too short.', saved: 'Key saved. You can go back to the TV, translation has started.', failed: 'The key did not work (error {0}). Make sure you copied it correctly.', net: 'The TV could not reach the internet.' },
  tr: { title: 'kurulum', s1: 'Şu adreste Google hesabınla giriş yap:', s2: '<b>Create API key</b> ile ücretsiz anahtar oluştur ve kopyala.', s3: 'Aşağıya yapıştır ve kaydet.', ph: 'Gemini API anahtarı', btn: 'TV\'ye kaydet', note: 'Anahtar sadece bu TV\'de saklanır.',
    badCode: 'Kod geçersiz. TV ekranındaki QR kodu tekrar okut.', short: 'Anahtar çok kısa görünüyor.', saved: 'Anahtar kaydedildi. TV\'ye dönebilirsin, çeviri başladı.', failed: 'Anahtar çalışmadı (hata {0}). Doğru kopyaladığından emin ol.', net: 'TV internete bağlanamadı.' },
  es: { title: 'configuración', s1: 'Inicia sesión con tu cuenta de Google en', s2: 'Crea una clave gratuita con <b>Create API key</b> y cópiala.', s3: 'Pégala abajo y guarda.', ph: 'Clave de API de Gemini', btn: 'Guardar en la TV', note: 'La clave solo se guarda en esta TV.',
    badCode: 'Código no válido. Escanea de nuevo el código QR de la TV.', short: 'La clave parece demasiado corta.', saved: 'Clave guardada. Puedes volver a la TV, la traducción ha empezado.', failed: 'La clave no funcionó (error {0}). Comprueba que la copiaste bien.', net: 'La TV no pudo conectarse a internet.' },
  de: { title: 'Einrichtung', s1: 'Melde dich mit deinem Google-Konto an unter', s2: 'Erstelle mit <b>Create API key</b> einen kostenlosen Schlüssel und kopiere ihn.', s3: 'Füge ihn unten ein und speichere.', ph: 'Gemini-API-Schlüssel', btn: 'Auf dem TV speichern', note: 'Der Schlüssel wird nur auf diesem TV gespeichert.',
    badCode: 'Ungültiger Code. Scanne den QR-Code auf dem TV erneut.', short: 'Der Schlüssel wirkt zu kurz.', saved: 'Schlüssel gespeichert. Du kannst zum TV zurückkehren, die Übersetzung läuft.', failed: 'Der Schlüssel hat nicht funktioniert (Fehler {0}). Prüfe, ob du ihn richtig kopiert hast.', net: 'Der TV hat keine Internetverbindung.' },
  fr: { title: 'configuration', s1: 'Connecte-toi avec ton compte Google sur', s2: 'Crée une clé gratuite avec <b>Create API key</b> et copie-la.', s3: 'Colle-la ci-dessous et enregistre.', ph: 'Clé API Gemini', btn: 'Enregistrer sur la TV', note: 'La clé est stockée uniquement sur cette TV.',
    badCode: 'Code invalide. Scanne à nouveau le QR code sur la TV.', short: 'La clé semble trop courte.', saved: 'Clé enregistrée. Tu peux retourner à la TV, la traduction a commencé.', failed: 'La clé n\'a pas fonctionné (erreur {0}). Vérifie que tu l\'as bien copiée.', net: 'La TV n\'a pas pu se connecter à internet.' },
  pt: { title: 'configuração', s1: 'Entre com a sua conta Google em', s2: 'Crie uma chave gratuita com <b>Create API key</b> e copie-a.', s3: 'Cole abaixo e salve.', ph: 'Chave de API do Gemini', btn: 'Salvar na TV', note: 'A chave fica guardada apenas nesta TV.',
    badCode: 'Código inválido. Leia novamente o QR code na TV.', short: 'A chave parece curta demais.', saved: 'Chave salva. Pode voltar à TV, a tradução começou.', failed: 'A chave não funcionou (erro {0}). Confira se copiou corretamente.', net: 'A TV não conseguiu acessar a internet.' },
  ru: { title: 'настройка', s1: 'Войдите в аккаунт Google на странице', s2: 'Создайте бесплатный ключ кнопкой <b>Create API key</b> и скопируйте его.', s3: 'Вставьте его ниже и сохраните.', ph: 'Ключ API Gemini', btn: 'Сохранить на ТВ', note: 'Ключ хранится только на этом ТВ.',
    badCode: 'Неверный код. Отсканируйте QR-код на ТВ ещё раз.', short: 'Ключ слишком короткий.', saved: 'Ключ сохранён. Вернитесь к ТВ, перевод начался.', failed: 'Ключ не сработал (ошибка {0}). Проверьте, что скопировали его правильно.', net: 'ТВ не смог подключиться к интернету.' }
};
function phoneStrings(req) {
  var al = String((req && req.headers && req.headers['accept-language']) || '').toLowerCase().split(',');
  for (var i = 0; i < al.length; i++) { var c = al[i].trim().slice(0, 2); if (PHONE_I18N[c]) return Object.assign({ code: c }, PHONE_I18N[c]); }
  return Object.assign({ code: 'en' }, PHONE_I18N.en);
}
var SETUP_PORT = 8891, setupCode = String(Math.floor(100000 + Math.random() * 900000)), setupServer = null;
var SETUP_HEAD = function (L) { return '<!doctype html><html lang="' + L.code + '"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
  '<title>tos-subs ' + L.title + '</title><style>body{font-family:-apple-system,sans-serif;background:#0b1220;color:#e9f2fb;margin:0;padding:24px;max-width:520px}' +
  'h1{font-size:26px;display:flex;align-items:center}h1 img{width:52px;height:52px;margin-right:12px}h1 b{color:#5ec8ff}p,li{color:#a9bccf;line-height:1.5}input{width:100%;box-sizing:border-box;font-size:17px;padding:14px;border-radius:10px;border:1px solid #2b3d55;background:#111a2b;color:#fff}' +
  'button{margin-top:14px;width:100%;font-size:18px;padding:14px;border:0;border-radius:10px;background:#5ec8ff;color:#06121f;font-weight:700}' +
  '.ok{background:#12351f;color:#7ef0a8;padding:12px;border-radius:10px}.err{background:#3a1515;color:#ff9a9a;padding:12px;border-radius:10px}a{color:#5ec8ff}</style></head><body>' +
  '<h1><img src="/logo.png" alt=""><span>tos<b>-subs</b> ' + L.title + '</span></h1>'; };
var SETUP_HTML = function (L, msg) { return SETUP_HEAD(L) + (msg || '') +
  '<ol><li>' + L.s1 + ' <a href="https://aistudio.google.com/apikey" target="_blank">aistudio.google.com/apikey</a></li>' +
  '<li>' + L.s2 + '</li><li>' + L.s3 + '</li></ol>' +
  '<form method="POST" action="/key"><input type="hidden" name="code" value="' + setupCode + '"><input name="key" placeholder="' + L.ph + '" autocomplete="off" autocapitalize="off" spellcheck="false" required>' +
  '<button>' + L.btn + '</button></form><p style="font-size:13px">' + L.note + '</p>' +
  '</body></html>'; };
function startSetupServer() {
  if (setupServer) return;
  setupServer = require('http').createServer(function (req, res) {
    var url = require('url').parse(req.url, true), L = phoneStrings(req);
    function send(code, html) { res.writeHead(code, { 'Content-Type': 'text/html; charset=utf-8' }); res.end(html); }
    if (req.method === 'GET' && url.pathname === '/logo.png') {
      // Servis TV'de kendi korumalı alanında çalışır; logo servisin kendi klasöründe durur
      return fs.readFile(path.join(__dirname, 'logo.png'), function (e, b) {
        if (e) { res.writeHead(404); return res.end(); }
        res.writeHead(200, { 'Content-Type': 'image/png', 'Cache-Control': 'max-age=86400' }); res.end(b);
      });
    }
    if (req.method === 'GET' && url.pathname === '/') {
      if (url.query.c !== setupCode) return send(403, SETUP_HTML(L, '<p class="err">' + L.badCode + '</p>'));
      return send(200, SETUP_HTML(L, ''));
    }
    if (req.method === 'POST' && url.pathname === '/key') {
      var body = '';
      req.on('data', function (c) { body += c; if (body.length > 4000) req.destroy(); });
      req.on('end', function () {
        var q = require('querystring').parse(body), key = String(q.key || '').trim();
        if (q.code !== setupCode) return send(403, SETUP_HTML(L, '<p class="err">' + L.badCode + '</p>'));
        if (key.length < 20) return send(400, SETUP_HTML(L, '<p class="err">' + L.short + '</p>'));
        // Anahtarı denemeden kaydetme: küçük bir istek at
        var t = https.request({ host: 'generativelanguage.googleapis.com', path: '/v1beta/models/' + MODEL, method: 'GET', headers: { 'x-goog-api-key': key } }, function (r) {
          r.resume();
          if (r.statusCode === 200) {
            SETTINGS.geminiKey = key; CONFIG.geminiKey = key; saveSettings(); BACKOFF.reset();
            log('Gemini key saved from phone'); emit({ status: 'keySaved' });
            send(200, SETUP_HTML(L, '<p class="ok">' + L.saved + '</p>'));
          } else send(400, SETUP_HTML(L, '<p class="err">' + L.failed.replace('{0}', r.statusCode) + '</p>'));
        });
        t.on('error', function () { send(500, SETUP_HTML(L, '<p class="err">' + L.net + '</p>')); });
        t.end();
      });
      return;
    }
    send(404, 'not found');
  });
  setupServer.on('error', function (e) { log('setup server could not start: ' + e.message); setupServer = null; });
  setupServer.listen(SETUP_PORT, '0.0.0.0');
}
service.register('setupInfo', function (m) {
  startSetupServer();
  lunaCall('luna://com.palm.connectionmanager/getStatus', {}).then(function (net) {
    var ip = (net && net.wired && net.wired.ipAddress) || (net && net.wifi && net.wifi.ipAddress) || '';
    m.respond({ returnValue: true, url: ip ? 'http://' + ip + ':' + SETUP_PORT + '/?c=' + setupCode : '', hasKey: !!CONFIG.geminiKey, code: setupCode });
  });
});
service.register('forgetKey', function (m) {
  delete SETTINGS.geminiKey; delete CONFIG.geminiKey; saveSettings(); m.respond({ returnValue: true });
  setupKeyless().then(function (ok) { emit({ status: ok ? 'keyless' : 'nokey' }); }, function () { emit({ status: 'nokey' }); });
});

// --- Developer Mode süresini otomatik uzat ---
// TV'deki oturum koduyla LG'nin resmî adresine sorulur; 30 günün altına düştüyse yenilenir (~41 güne döner).
var devmodeHours = null, lastDevmodeCheck = 0;
function getText(url) {
  return new Promise(function (resolve) {
    var req = https.get(url, function (res) { var b = ''; res.on('data', function (c) { b += c; }); res.on('end', function () { resolve(b); }); });
    req.on('error', function () { resolve(''); }); req.setTimeout(8000, function () { req.destroy(); });
  });
}
async function devmodeKeepAlive() {
  if (Date.now() - lastDevmodeCheck < 6 * 3600 * 1000) return;
  lastDevmodeCheck = Date.now();
  var token = '';
  try { token = fs.readFileSync('/var/luna/preferences/devmode_enabled', 'utf8').trim(); } catch (e) { log('Developer Mode kodu okunamadı: ' + e.code); return; }
  if (!/^[0-9a-f]{20,}$/i.test(token)) { log('Developer Mode kodu geçersiz görünüyor'); return; }
  var base = 'https://developer.lge.com/secure/';
  function hoursOf(txt) { try { var m = JSON.parse(txt).errorMsg.match(/^(\d+):(\d+)/); return m ? +m[1] + (+m[2]) / 60 : null; } catch (e) { return null; } }
  var h = hoursOf(await getText(base + 'CheckDevModeSession.dev?sessionToken=' + token));
  if (h == null) { log('Developer Mode süresi sorgulanamadı'); return; }
  if (h < 720) {
    var r = await getText(base + 'ResetDevModeSession.dev?sessionToken=' + token);
    log('Developer Mode süresi yenilendi (' + Math.round(h) + ' saat kalmıştı): ' + String(r).slice(0, 80));
    h = hoursOf(await getText(base + 'CheckDevModeSession.dev?sessionToken=' + token)) || h;
  }
  devmodeHours = h;
  log('Developer Mode: ' + Math.round(h) + ' saat (~' + Math.round(h / 24) + ' gün) kaldı');
  emit({ devmodeHours: Math.round(h) });
}

var keepAlive = null;
service.register('start', function (message) {
  devmodeKeepAlive().catch(function () {});
  if (Date.now() - sharedLastSync > 5 * 60000) sharedSync().catch(function () {});
  if (message.isSubscription) subscribers.push(message);
  log('hafıza: ' + Object.keys(cacheByEn).length + ' cümle, ' + fpStore.length + ' parmak izi (' + (MEMORY_FILE || 'yazılamıyor') + ')');
  log('start çağrıldı (abone: ' + subscribers.length + ', anahtar: ' + (CONFIG.geminiKey ? 'var' : 'YOK') + ', node ' + process.version + ')');
  if (!keepAlive) service.activityManager.create('tos-subs-keepalive', function (a) { keepAlive = a; });
  message.respond({ returnValue: true, status: 'started', model: MODEL, hasKey: !!CONFIG.geminiKey, keyless: !CONFIG.geminiKey && !!SHARED_URL, lang: LANG });
  loop().catch(function (e) { log('döngü durdu: ' + e.message); running = false; });
}, function (message) {
  // abonelik iptal: kimse dinlemiyorsa durdur
  subscribers = subscribers.filter(function (m) { return m !== message; });
  log('abonelik iptal edildi (kalan: ' + subscribers.length + ')');
  if (!subscribers.length) {
    running = false;
    if (keepAlive) { service.activityManager.complete(keepAlive, function () {}); keepAlive = null; }
  }
});
service.register('stop', function (m) { running = false; m.respond({ returnValue: true }); });
service.register('setLanguage', function (m) {
  var c = m.payload && m.payload.lang;
  if (LANGS[c] && c !== LANG) applyLanguage(c);
  m.respond({ returnValue: true, lang: LANG });
});
service.register('setPlacement', function (m) {
  var p = m.payload && m.payload.placement;
  if (PLACEMENTS.indexOf(p) >= 0) { placement = p; SETTINGS.placement = p; saveSettings(); log('yerleşim: ' + p); }
  m.respond({ returnValue: true, placement: placement });
});
service.register('boxRect', function (m) {
  var p = m.payload || {};
  shade = p.none ? null : { x0: p.x0, y0: p.y0, x1: p.x1, y1: p.y1, alpha: p.alpha || BOX_ALPHA, hasText: p.hasText !== false, bg: p.bg || [0, 0, 0] };
  rebase = true;
  if (p.peek) peekAckAt = Date.now();
  m.respond({ returnValue: true });
});
service.register('stats', function (m) { var mig = !!SETTINGS.migratedFrom && !SETTINGS.migratedSeen; if (mig) { SETTINGS.migratedSeen = true; saveSettings(); } m.respond(Object.assign({ returnValue: true, lang: LANG, hasKey: !!CONFIG.geminiKey, migrated: mig, node: process.version, arch: process.arch, watchdog: watchdogLast, watchdogOn: watchdogOn, screenSaverGuard: ssGuard, model: MODEL, stage: loopStage, running: running, memory: Object.keys(cacheByEn).length, shared: Object.keys(sharedByEn).length, mode: CONFIG.geminiKey ? 'own' : (keylessReady ? 'keyless' : 'none'), placement: placement, devmodeHours: devmodeHours }, stats)); });
// --- HDMI girişi: cihaz bağlı olan girişi kendiliğinden seç ---
// Öncelik: kullanıcının son seçtiği giriş (bağlıysa) > oyun konsolu adı taşıyan bağlı giriş > ilk bağlı giriş > HDMI 1
var CONSOLE_RE = /ps5|ps4|playstation|xbox|switch|nintendo|steam|pc|oyun|game/i;
service.register('pickInput', function (m) {
  (async function () {
    var s = await getSession();
    var r = await s.request('ssap://tv/getExternalInputList', {});
    var list = ((r && r.devices) || []).map(function (d) { var mm = /^HDMI_(\d)/.exec(d.id || ''); return mm ? { port: +mm[1], label: d.label || '', connected: !!d.connected } : null; })
      .filter(Boolean);
    var on = list.filter(function (d) { return d.connected; });
    var pick = on.filter(function (d) { return d.port === SETTINGS.hdmi; })[0] || on.filter(function (d) { return CONSOLE_RE.test(d.label); })[0] || on[0];
    log('HDMI girişleri: ' + list.map(function (d) { return d.port + (d.connected ? '+' : '-') + (d.label ? '(' + d.label + ')' : ''); }).join(' ') + ' → ' + (pick ? pick.port : 1));
    return { returnValue: true, port: pick ? pick.port : 1, label: pick ? pick.label : '' };
  })().then(function (o) { m.respond(o); }, function () { m.respond({ returnValue: true, port: SETTINGS.hdmi || 1 }); });
});
service.register('setInput', function (m) {
  var p = Number(m.payload && m.payload.port);
  if (p >= 1 && p <= 4) { SETTINGS.hdmi = p; saveSettings(); }
  m.respond({ returnValue: true });
});
service.register('showInput', function (m) {
  // Uygulamadan çıkarken TV'nin kendi HDMI ekranına güvenli dönüş.
  var id = 'com.webos.app.hdmi' + ((m.payload && m.payload.port) || 1);
  lunaCall('luna://com.webos.applicationManager/launch', { id: id }).then(function (r) { m.respond(r || { returnValue: true }); });
});
module.exports = { _test: { fpSim: fpSim, raceTranslate: raceTranslate, readAndTranslate: readAndTranslate, setPrev: function (p) { prevEn = p; }, tightBox: tightBox, looksEnglish: looksEnglish, looksLikeSubtitle: looksLikeSubtitle, regionBox: regionBox, signature: signature, sigDiff: sigDiff, cropForGemini: cropForGemini, decodeJpeg: decodeJpeg, initDecoder: initDecoder, EN_REGION: EN_REGION } };
