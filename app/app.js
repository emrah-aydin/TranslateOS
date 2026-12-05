// tos-subs ekranı: HDMI görüntüsü uygulamanın içinde, çeviri orijinal altyazının altında/üstünde/yerine.
// Oyun sırasında bu ekrandan çıkılmaz (TV'nin kendi HDMI ekranına geçiş kararmaya yol açıyor).
(function () {
  var W = 1920, H = 1080;
  var KEY = { BACK: 461, RED: 403, GREEN: 404, YELLOW: 405, BLUE: 406, OK: 13 };
  var SVC = 'luna://com.tossubs.app.service/';
  var subEl = document.getElementById('sub');
  var statusEl = document.getElementById('status');
  var menuEl = document.getElementById('menu');
  var badgeEl = document.getElementById('badge');
  var bridges = {};
  var enabled = true, port = 1, statusTimer = null, lastBbox = null, menuTimer = null, menuCloseTimer = null, placement = 'bottom';

  // Her çağrı için tek köprü tutulur (abonelikler çöp toplayıcıya gitmesin).
  function luna(name, uri, params, cb) {
    var b = new PalmServiceBridge();
    bridges[name] = b;
    b.onservicecallback = function (r) { var o; try { o = JSON.parse(r); } catch (e) { o = {}; } if (cb) cb(o); };
    b.call(uri, JSON.stringify(params || {}));
  }

  function status(text, ms) {
    statusEl.textContent = text;
    statusEl.style.display = 'block';
    clearTimeout(statusTimer);
    if (ms) statusTimer = setTimeout(function () { statusEl.style.display = 'none'; }, ms);
  }

  // --- Altyazı kutusu ---
  // Kutu SABİT bir yerde durur: her zaman ekranın tam ortasında ve aynı yükseklikte (kaymasın).
  // Yalnızca genişliği/yüksekliği Türkçe metne göre değişir. GTA altyazısı hep ortada; iki satırlık İngilizcenin
  // üstü ~%88,8, alt kenarı ~%95,5 yükseklikte (ölçüm).
  var ABOVE_BOTTOM = 100;   // px: tek satırlık İngilizcenin (üstü ~%92) hemen üstü. İki satırda kutu İngilizcenin üstüne çıkar.
  var BOTTOM_EDGE = 2;    // px: "En altta" kutusunun ekranın altından uzaklığı
  var COVER_BOTTOM = 36;    // px: İngilizcenin alt kenarının biraz altı; kutu yukarı doğru büyür
  function placeBox(bbox) {
    var padX = 26, padY = 12;
    var b = bbox || { x0: 0.3, x1: 0.7, y0: 0.9, y1: 0.95 };
    subEl.style.left = (W / 2) + 'px';
    subEl.style.transform = 'translateX(-50%)';
    subEl.classList.toggle('bottom', placement === 'bottom');
    if (placement === 'bottom') {
      // En altta: ekranın alt kenarında, sinema altyazısı gibi; İngilizceyi hiç örtmez (GTA 6'da görev yazısının üstüne gelir)
      subEl.style.bottom = BOTTOM_EDGE + 'px';
      subEl.style.maxWidth = '1560px';
      subEl.style.minWidth = '0px';
      subEl.style.minHeight = '0px';
    } else if (placement === 'above') {
      // İngilizcenin üstünde: ikisi birlikte görünür (senkron kontrolü için). Normalde sabit yükseklik;
      // İngilizce daha yukarıdan başlıyorsa (3 satır gibi) kutu o cümle için yukarı çıkar, İngilizceye asla binmez.
      // İngilizcenin hemen üstü (10 px boşluk). Kutu açıkken servis İngilizce alanını sadece büyütür; böylece konuşma
      // boyunca kutu en yüksek konumda sabit kalır, satır sayısı değiştikçe zıplamaz.
      // Tek satırlık İngilizcenin hemen üstü; İngilizce daha yukarıdan başlarsa (2 satır) kutu 10 px boşlukla onun üstüne
      // çıkar. Servis kutu açıkken İngilizce alanını sadece büyüttüğü için konuşma boyunca kutu aşağı-yukarı zıplamaz.
      subEl.style.bottom = Math.max(ABOVE_BOTTOM, Math.round((1 - b.y0) * H + 10)) + 'px';
      subEl.style.maxWidth = '1100px';   // mini haritaya binmesin
      subEl.style.minWidth = '0px';
      subEl.style.minHeight = '0px';
    } else {
      // İngilizcenin yerine: alt kenar sabit; kutu İngilizceden her yönde belirgin biçimde büyük (uçlardaki
      // soluk harfler ve noktalama da kalsın diye ekstra pay)
      var coverPadX = 48 + W * 0.02, coverPadY = 18;
      var halfW = Math.max(Math.abs(b.x0 - 0.5), Math.abs(b.x1 - 0.5)) * W;
      subEl.style.bottom = Math.max(0, COVER_BOTTOM - 10) + 'px';
      // İngilizceyi tam örtecek kadar geniş; Türkçe metin ise 1100 px'te kırılır (mini haritaya gereksiz yere binmesin)
      var coverW = 2 * halfW + 2 * coverPadX;
      subEl.style.minWidth = coverW + 'px';
      subEl.style.maxWidth = Math.max(1100, coverW) + 'px';
      subEl.style.minHeight = Math.max(0, (H - COVER_BOTTOM + 10) - b.y0 * H + coverPadY) + 'px';
    }
  }
  // Kutu koyuluğu: Türkçe varken %90; yeni İngilizceye "göz atarken" bir an %50 (servis net okuyabilsin).
  var ALPHA_TEXT = 0.9, ALPHA_PEEK = 0.6, ALPHA_SOFT = 0.72, alpha = ALPHA_TEXT, hasText = false;   // göz atma: göze daha az belli olsun (alttaki İngilizce 4 kat parlatılarak okunur)
  // Örtü rengi sahneden gelir (koyu ton); kenarlar aynı renkte yumuşak gölgeyle sahneye karışır.
  var bg = [0, 0, 0];
  function paint() {
    var c = bg[0] + ',' + bg[1] + ',' + bg[2];
    subEl.style.background = 'rgba(' + c + ',' + alpha + ')';
    // "Üstte" modunda gölge küçük: alttaki İngilizceye taşmasın
    var sh = placement === 'cover' ? '0 0 26px 16px' : '0 0 14px 6px';
    subEl.style.boxShadow = sh + ' rgba(' + c + ',' + (alpha * 0.9).toFixed(2) + ')';
  }
  function setAlpha(a) { alpha = a; paint(); }
  function reportRect(peek) {
    // Servise kutunun gerçek yerini ve koyuluğunu bildir: altındaki İngilizceyi okumaya devam edebilsin.
    requestAnimationFrame(function () { requestAnimationFrame(function () {
      if (subEl.style.display === 'none') { luna('rect', SVC + 'boxRect', { none: true }); return; }
      var r = subEl.getBoundingClientRect();
      luna('rect', SVC + 'boxRect', { x0: (r.left - 2) / W, y0: (r.top - 2) / H, x1: (r.right + 2) / W, y1: (r.bottom + 2) / H,
        alpha: alpha, hasText: hasText, peek: !!peek, bg: bg });
    }); });
  }
  function showSub(tr, bbox) {
    if (!enabled) return hideSub();
    if (bbox) lastBbox = bbox;
    placeBox(lastBbox);
    // Birden çok cümle: en yenisi (en alttaki) öne çıkar, öncekiler soluk ve küçük kalır
    var parts = String(tr).split('\n');
    subEl.innerHTML = parts.map(function (p, i) {
      var t = p.replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; });
      return '<span class="' + (i === parts.length - 1 ? 'cur' : 'old') + '">' + t + '</span>';
    }).join('');
    hasText = true; setAlpha(ALPHA_TEXT);
    subEl.style.display = 'flex';
    reportRect();
  }
  function pendingSub(bbox, peek) {
    // Yeni İngilizce göründü, Türkçesi yolda: kutu hemen (boş) açılır ya da boşalır.
    // peek: kutu bir an yarı saydam olur ki servis alttaki yeni İngilizceyi net okuyabilsin.
    if (!enabled) return;
    subEl.textContent = '\u00a0';
    hasText = false;
    setAlpha(peek ? ALPHA_PEEK : ALPHA_TEXT);
    if (subEl.style.display === 'none') {
      if (!bbox) return;
      lastBbox = bbox;
      placeBox(bbox);
      subEl.style.display = 'flex';
    }
    reportRect(peek);
  }
  // Sol üst ipucunun Türkçesi: İngilizce kutunun tam üzerinde; (O), (X) gibi tuşlar PlayStation simgesiyle çizilir
  var helpEl = document.getElementById('help');
  var BTN = {
    'X': '<svg class="btn" viewBox="0 0 28 28"><circle cx="14" cy="14" r="12" fill="#1c1c1c" stroke="#fff" stroke-width="1.5"/><path d="M9 9l10 10M19 9L9 19" stroke="#7aa7ff" stroke-width="2.6" stroke-linecap="round"/></svg>',
    'O': '<svg class="btn" viewBox="0 0 28 28"><circle cx="14" cy="14" r="12" fill="#1c1c1c" stroke="#fff" stroke-width="1.5"/><circle cx="14" cy="14" r="5.5" fill="none" stroke="#ff5a6a" stroke-width="2.6"/></svg>',
    '△': '<svg class="btn" viewBox="0 0 28 28"><circle cx="14" cy="14" r="12" fill="#1c1c1c" stroke="#fff" stroke-width="1.5"/><path d="M14 8l6 10H8z" fill="none" stroke="#3fd6a6" stroke-width="2.4" stroke-linejoin="round"/></svg>',
    '□': '<svg class="btn" viewBox="0 0 28 28"><circle cx="14" cy="14" r="12" fill="#1c1c1c" stroke="#fff" stroke-width="1.5"/><rect x="9" y="9" width="10" height="10" fill="none" stroke="#f08ad6" stroke-width="2.4"/></svg>'
  };
  BTN['○'] = BTN['O']; BTN['×'] = BTN['X']; BTN['TRIANGLE'] = BTN['△']; BTN['SQUARE'] = BTN['□']; BTN['CIRCLE'] = BTN['O']; BTN['CROSS'] = BTN['X'];
  function helpHtml(t) {
    var esc = String(t).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; });
    return esc.replace(/\(([^()\s]{1,10})\)/g, function (m, k) {
      var key = k.toUpperCase();
      if (BTN[key] || BTN[k]) return BTN[key] || BTN[k];
      if (/^(L[123]|R[123]|OPTIONS|TOUCHPAD|UP|DOWN|LEFT|RIGHT|SHARE)$/.test(key)) {
        var lab = { UP: '↑', DOWN: '↓', LEFT: '←', RIGHT: '→', TOUCHPAD: 'Dokunmatik', OPTIONS: 'OPTIONS', SHARE: 'SHARE' }[key] || key;
        return '<span class="lbl">' + lab + '</span>';
      }
      return m;
    });
  }
  function reportHelpRect() {
    requestAnimationFrame(function () { requestAnimationFrame(function () {
      if (helpEl.style.display === 'none') { luna('helprect', SVC + 'helpRect', { none: true }); return; }
      var r = helpEl.getBoundingClientRect();
      luna('helprect', SVC + 'helpRect', { x0: (r.left - 2) / W, y0: (r.top - 2) / H, x1: (r.right + 2) / W, y1: (r.bottom + 2) / H, alpha: 0.9 });
    }); });
  }
  function showHelp(h) {
    if (!h || !h.tr || !enabled) { helpEl.style.display = 'none'; reportHelpRect(); return; }
    helpEl.innerHTML = helpHtml(h.tr);
    helpEl.style.left = Math.round(h.x0 * W - 18) + 'px';
    helpEl.style.top = Math.round(h.y0 * H - 14) + 'px';
    helpEl.style.minWidth = Math.round((h.x1 - h.x0) * W + 36) + 'px';
    helpEl.style.minHeight = Math.round((h.y1 - h.y0) * H + 28) + 'px';
    helpEl.style.display = 'block';
    reportHelpRect();
  }
  function hideSub() {
    if (subEl.style.display === 'none') return;
    subEl.style.display = 'none';
    reportRect();
  }

  // --- HDMI ---
  function showHdmi(p) {
    var host = document.getElementById('hdmi');
    host.innerHTML = '';
    var v = document.createElement('video');
    v.autoplay = true;
    var s = document.createElement('source');
    s.setAttribute('type', 'service/webos-external');
    s.setAttribute('src', 'ext://hdmi:' + p);
    v.appendChild(s);
    host.appendChild(v);
  }

  // --- Ekran koruyucu / uyku: oyun oynanırken TV uyumasın ---
  function blockScreenSaver() {
    luna('ss', 'luna://com.webos.service.tvpower/power/registerScreenSaverRequest',
      { subscribe: true, clientName: 'com.tossubs.app' }, function (r) {
        if (r.timestamp) {
          luna('ssr', 'luna://com.webos.service.tvpower/power/responseScreenSaverRequest',
            { clientName: 'com.tossubs.app', ack: false, timestamp: r.timestamp });
        }
      });
  }

  // --- Çok dillilik: arayüz dili (TV'nin dili ya da menüden seçim) ve çeviri hedef dili ---
  var wizEl = document.getElementById('wiz'), wizCard = document.getElementById('wiz-card');
  var store = {
    get: function (k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set: function (k, v) { try { localStorage.setItem(k, v); } catch (e) {} }
  };
  var I18N = window.I18N || { en: {} };
  var UI_CODES = ['en', 'tr', 'es', 'de', 'fr', 'pt', 'ru'];
  function deviceLang() { return String((navigator.languages && navigator.languages[0]) || navigator.language || 'en'); }
  function uiCode() { var o = store.get('ui'); if (o && I18N[o]) return o; var d = deviceLang().slice(0, 2).toLowerCase(); return I18N[d] ? d : 'en'; }
  function t(key, a) {
    var d = I18N[uiCode()], s = (d && d[key]) || I18N.en[key] || key;
    return a === undefined ? s : s.replace('{0}', a);
  }
  // [kod, kendi adı, İngilizce adı] — kodlar service/index.js içindeki LANGS ile aynı olmalı
  var LANG_LIST = [
    ['tr', 'Türkçe', 'Turkish'], ['en', 'English', 'English'], ['es', 'Español', 'Spanish'], ['fr', 'Français', 'French'], ['de', 'Deutsch', 'German'],
    ['it', 'Italiano', 'Italian'], ['pt', 'Português', 'Portuguese'], ['nl', 'Nederlands', 'Dutch'], ['pl', 'Polski', 'Polish'], ['ro', 'Română', 'Romanian'],
    ['id', 'Bahasa Indonesia', 'Indonesian'], ['vi', 'Tiếng Việt', 'Vietnamese'], ['ru', 'Русский', 'Russian'], ['uk', 'Українська', 'Ukrainian'], ['el', 'Ελληνικά', 'Greek'],
    ['ar', 'العربية', 'Arabic'], ['fa', 'فارسی', 'Persian'], ['he', 'עברית', 'Hebrew'], ['hi', 'हिन्दी', 'Hindi'], ['th', 'ไทย', 'Thai'],
    ['ja', '日本語', 'Japanese'], ['ko', '한국어', 'Korean'], ['zh-CN', '简体中文', 'Chinese (Simplified)'], ['zh-TW', '繁體中文', 'Chinese (Traditional)']
  ];
  var RTL = { ar: 1, fa: 1, he: 1 };
  function langInfo(code) { for (var i = 0; i < LANG_LIST.length; i++) if (LANG_LIST[i][0] === code) return LANG_LIST[i]; return LANG_LIST[1]; }
  function defaultTarget() {   // ilk kurulumda TV'nin diline çevir
    var l = deviceLang().replace('_', '-'), low = l.toLowerCase();
    if (/^zh-(tw|hk|hant)/.test(low)) return 'zh-TW';
    if (/^zh/.test(low)) return 'zh-CN';
    var p = low.slice(0, 2); if (p === 'iw') p = 'he'; if (p === 'in') p = 'id';
    for (var i = 0; i < LANG_LIST.length; i++) if (LANG_LIST[i][0] === p) return p;
    return 'en';
  }
  var target = defaultTarget();
  function applyDir() { subEl.dir = RTL[target] ? 'rtl' : 'ltr'; }
  function setTarget(code) { target = code; applyDir(); luna('lang', SVC + 'setLanguage', { lang: code }); }

  var K = { LEFT: 37, UP: 38, RIGHT: 39, DOWN: 40 };
  var PLACE_IDS = ['bottom', 'above', 'cover'];
  var STEP_IDS = ['welcome', 'language', 'hdmi', 'key', 'place', 'ready'];
  var wiz = { open: false, step: 0, r: 0, c: 0, rows: [], hasKey: false, url: '', qr: '', showQr: false, msg: '', single: false, diag: false, perf: null, diagTimer: null };
  var menu = { open: false, i: 0 };

  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function placeIndex() { for (var i = 0; i < PLACE_IDS.length; i++) if (PLACE_IDS[i] === placement) return i; return 0; }
  function placeName(id) { return t('place.' + id); }
  function setPlace(p) {
    placement = p;
    luna('place', SVC + 'setPlacement', { placement: p });
    if (subEl.style.display !== 'none') { placeBox(lastBbox); reportRect(); }
  }
  function setPort(n) {
    port = n; showHdmi(port);
    luna('setinput', SVC + 'setInput', { port: port });   // seçim hatırlansın
  }
  function exitApp() {
    // Çıkış: TV'nin HDMI uygulamasını açıkça başlat (kendiliğinden dönüş siyah ekranda takılıyor).
    luna('stop', SVC + 'stop', {});
    luna('exit', SVC + 'showInput', { port: port });
  }
  function btn(label, act, o) { o = o || {}; return { label: label, sub: o.sub, act: act, sel: o.sel, primary: o.primary, off: o.off, cls: o.cls }; }
  function navRow(list) { list.isNav = true; return list; }

  // Anahtar bilgisi (QR adresi) servisten alınır
  function loadKeyInfo() {
    luna('setup', SVC + 'setupInfo', {}, function (r) {
      wiz.hasKey = !!r.hasKey; wiz.url = r.url || '';
      wiz.qr = '';
      if (wiz.url) { try { var qr = qrcode(0, 'M'); qr.addData(wiz.url); qr.make(); wiz.qr = qr.createSvgTag({ cellSize: 6, margin: 0, scalable: true }); } catch (e) {} }
      if (wiz.open && wiz.step === 3) renderWiz(true);
    });
  }

  // Her adımın içeriği: başlık, açıklama, gövde, buton satırları ve ilk odak
  function wizModel() {
    if (wiz.diag) return diagModel();
    var s = wiz.step, i, j;
    var back = btn(t('btn.back'), function () { if (wiz.single) closeWizard(); else wizGo(s - 1); });
    var next = btn(t('btn.next'), function () { if (wiz.single) closeWizard(); else wizGo(s + 1); }, { primary: true });
    if (s === 0) {
      return { title: '<img src="img/logo-96.png" alt="">tos<b>-subs</b>', lead: t('welcome.lead'), body: '',
        rows: [navRow([btn(t('btn.start'), function () { wizGo(1); }, { primary: true })])], focus: [0, 0] };
    }
    if (s === 1) {   // çeviri dili
      var rows = [], fr = 0, fc = 0, row = [];
      for (i = 0; i < LANG_LIST.length; i++) {
        (function (L, idx) {
          if (L[0] === target) { fr = rows.length; fc = row.length; }
          row.push(btn(L[1], function () { setTarget(L[0]); renderWiz(); }, { sub: L[2], sel: L[0] === target, cls: 'lang' }));
        })(LANG_LIST[i], i);
        if (row.length === 5 || i === LANG_LIST.length - 1) { rows.push(row); row = []; }
      }
      rows.push(navRow([back, next]));
      return { title: t('lang.title'), lead: esc(t('lang.lead')) + '  ✔ ' + esc(t('lang.chosen', langInfo(target)[1])), body: '', rows: rows, focus: [fr, fc] };
    }
    if (s === 2) {   // HDMI
      var opts = [btn(t('hdmi.auto'), function () {
        wiz.msg = t('hdmi.searching'); renderWiz();
        luna('pick', SVC + 'pickInput', {}, function (r) {
          if (r && r.port) { port = r.port; showHdmi(port); luna('setinput', SVC + 'setInput', { port: port }); wiz.msg = t('hdmi.found', port); } else { wiz.msg = t('hdmi.none'); }
          if (wiz.open && wiz.step === 2) renderWiz();
        });
      }, { sub: t('hdmi.autoSub') })];
      for (j = 1; j <= 4; j++) (function (n) { opts.push(btn('HDMI ' + n, function () { setPort(n); wiz.msg = t('hdmi.chosen', n); renderWiz(); }, { sel: port === n })); })(j);
      return { title: t('hdmi.title'), lead: esc(t('hdmi.lead')) + (wiz.msg ? '  ✔ ' + esc(wiz.msg) : ''), body: '', rows: [opts, navRow([back, next])], focus: [0, port] };
    }
    if (s === 3) {   // Gemini anahtarı
      if (wiz.hasKey && !wiz.showQr) {
        return { title: t('key.title'), lead: '', body: '<div class="ok">' + esc(t('key.ready')) + '</div><div class="lead">' + esc(t('key.readyLead')) + '</div>',
          rows: [[btn(t('key.change'), function () { wiz.showQr = true; renderWiz(true); })], navRow([back, next])], focus: [1, 1] };
      }
      var bodyK = '<div class="split"><div class="qr">' + (wiz.qr || '<div style="width:300px;height:300px"></div>') + '</div><div><ol>' +
        '<li>' + esc(t('key.s1')) + '</li><li>' + esc(t('key.s2')) + '</li><li>' + t('key.s3') + '</li></ol>' +
        '<div class="url">' + esc(wiz.url || t('key.preparing')) + '</div></div></div>';
      return { title: t('key.title'), lead: esc(t('key.lead')), body: bodyK,
        rows: [navRow([back, wiz.hasKey ? next : btn(t('btn.next'), null, { off: true })])], focus: [0, 0] };
    }
    if (s === 4) {   // çeviri yeri
      var po = [];
      for (i = 0; i < PLACE_IDS.length; i++) (function (id) { po.push(btn(placeName(id), function () { setPlace(id); renderWiz(); }, { sel: placement === id })); })(PLACE_IDS[i]);
      return { title: t('place.title'), lead: t('place.lead'), body: '<div class="desc">' + esc(t('place.' + PLACE_IDS[placeIndex()] + 'D')) + '</div>',
        rows: [po, navRow([back, next])], focus: [0, placeIndex()] };
    }
    return { title: t('ready.title'), lead: esc(t('ready.lead')),
      body: '<div class="sum"><div><span>' + esc(t('ready.hdmi')) + '</span>HDMI ' + port + '</div><div><span>' + esc(t('ready.key')) + '</span>' + esc(wiz.hasKey ? t('ready.yes') : t('ready.no')) + '</div>' +
        '<div><span>' + esc(t('ready.lang')) + '</span>' + esc(langInfo(target)[1]) + '</div><div><span>' + esc(t('ready.place')) + '</span>' + esc(placeName(placement)) + '</div></div>' +
        '<div class="desc">' + t('ready.tip') + '</div>',
      rows: [navRow([back, btn(t('btn.finish'), function () { store.set('wizDone', '1'); closeWizard(); status(t('toast.ready'), 5000); }, { primary: true })])], focus: [0, 1] };
  }

  // --- Tanılama ekranı (menü › Diagnostics): servisin yerel ölçümleri 2 sn'de bir yenilenir; hiçbir şey dışarı gönderilmez ---
  function dMs(st) { return st && st.n ? st.avg + ' ms' : '–'; }
  function dPct(x) { return x == null ? '–' : Math.round(x * 100) + ' %'; }
  function dDur(sec) { var h = Math.floor(sec / 3600), m = Math.floor(sec % 3600 / 60); return h ? h + ' h ' + m + ' min' : m + ' min ' + (sec % 60) + ' s'; }
  function dRow(label, value) { return '<div class="drow"><span>' + esc(label) + '</span><span>' + esc(value) + '</span></div>'; }
  function diagModel() {
    var p = wiz.perf, body;
    if (!p) body = '<p class="lead">' + esc(t('diag.wait')) + '</p>';
    else {
      var c = p.counters || {}, st = p.stats || {}, sy = p.system || {}, ca = p.caches || {}, e2 = st.e2eMs || { n: 0 }, bo = p.backoff || {}, tx = p.text || {};
      var an = (st.decodeMs && st.decodeMs.n ? st.decodeMs.avg : 0) + (st.sigMs && st.sigMs.n ? st.sigMs.avg : 0);
      body = '<div class="dcols"><div class="dcol"><h3>' + esc(t('diag.trans')) + '</h3>' +
        dRow(t('diag.delay'), e2.n ? e2.avg + ' / ' + e2.p95 + ' ms' : '–') + dRow(t('diag.gemini'), dMs(st.geminiMs)) + dRow(t('diag.requests'), c.requests || 0) +
        dRow(t('diag.cache'), dPct(p.servedShare)) + dRow(t('diag.errors'), c.errors || 0) +
        dRow(t('diag.pause'), bo.active ? t('diag.k.' + bo.kind) + ' (' + Math.ceil(bo.remainingMs / 1000) + ' s)' : t('diag.none')) +
        '</div><div class="dcol"><h3>' + esc(t('diag.pipe')) + '</h3>' +
        dRow(t('diag.capture'), dMs(st.captureMs)) + dRow(t('diag.analyze'), an ? an + ' ms' : '–') + dRow(t('diag.frames'), c.framesAnalyzed || 0) +
        dRow(t('diag.skipped'), dPct(p.skippedShare)) + dRow(t('diag.lastframe'), p.lastCaptureSec == null ? '–' : t('diag.ago', p.lastCaptureSec)) +
        '</div><div class="dcol"><h3>' + esc(t('diag.sys')) + '</h3>' +
        dRow(t('diag.mem'), (sy.rssMb || '–') + ' / ' + (sy.rssPeakMb || '–') + ' MB') + dRow(t('diag.uptime'), dDur(p.uptimeSec || 0)) +
        dRow(t('diag.restarts'), c.watchdogRestarts || 0) + dRow(t('diag.stored'), (ca.sentences || 0) + ' / ' + (ca.shapes || 0)) +
        '</div></div>' + dRow(t('diag.lasterr'), tx.lastError ? String(tx.lastError).slice(0, 110) : t('diag.none'));
    }
    return { title: t('diag.title'), lead: '', body: body, rows: [navRow([btn(t('diag.close'), closeWizard, { primary: true })])], focus: [0, 0] };
  }
  function fetchPerf() {
    luna('perf', SVC + 'perf', {}, function (r) { wiz.perf = r; if (wiz.open && wiz.diag) renderWiz(); });
  }
  function openDiag() {
    if (wiz.open) return;
    toggleMenu(false);
    wiz.open = true; wiz.single = true; wiz.diag = true; wiz.perf = null; wizEl.style.display = 'block';
    badgeEl.style.opacity = '0'; statusEl.style.display = 'none';
    fetchPerf(); clearInterval(wiz.diagTimer); wiz.diagTimer = setInterval(fetchPerf, 2000);
    renderWiz(true);
  }

  function renderWiz(resetFocus) {
    var m = wizModel();
    wiz.rows = m.rows;
    if (resetFocus) { wiz.r = m.focus[0]; wiz.c = m.focus[1]; }
    wiz.r = Math.max(0, Math.min(wiz.r, m.rows.length - 1));
    wiz.c = Math.max(0, Math.min(wiz.c, m.rows[wiz.r].length - 1));
    var dots = '';
    if (!wiz.single) for (var i = 0; i < STEP_IDS.length; i++) dots += '<div class="dot' + (i < wiz.step ? ' done' : i === wiz.step ? ' on' : '') + '"></div>';
    var rowsHtml = '';
    for (var r = 0; r < m.rows.length; r++) {
      rowsHtml += '<div class="' + (m.rows[r].isNav ? 'nav' : 'opts') + '">';
      for (var c = 0; c < m.rows[r].length; c++) {
        var b = m.rows[r][c];
        rowsHtml += '<div class="wbtn' + (b.cls ? ' ' + b.cls : '') + (b.sel ? ' sel' : '') + (b.primary ? ' primary' : '') + (b.off ? ' off' : '') + (r === wiz.r && c === wiz.c ? ' focus' : '') + '">' + esc(b.label) + (b.sub ? '<small>' + esc(b.sub) + '</small>' : '') + '</div>';
      }
      rowsHtml += '</div>';
    }
    wizCard.innerHTML = (dots ? '<div class="dots">' + dots + '</div><div class="stepname">' + (wiz.step + 1) + ' / ' + STEP_IDS.length + ' · ' + esc(t('step.' + STEP_IDS[wiz.step])) + '</div>' : '') +
      '<h2>' + m.title + '</h2>' + (m.lead ? '<p class="lead">' + m.lead + '</p>' : '') + m.body + rowsHtml +
      '<div class="hint">' + esc(t('nav.hint')) + '</div>';
  }
  function wizGo(n) {
    wiz.step = Math.max(0, Math.min(STEP_IDS.length - 1, n)); wiz.msg = ''; wiz.showQr = false;
    if (wiz.step === 3) loadKeyInfo();
    renderWiz(true);
  }
  function openWizard(step, single) {
    if (wiz.open) return;   // sihirbaz zaten açık: adımlar sırayla ilerler
    toggleMenu(false);
    wiz.open = true; wiz.single = !!single; wizEl.style.display = 'block';
    badgeEl.style.opacity = '0'; statusEl.style.display = 'none';
    wiz.step = step || 0; wiz.msg = ''; wiz.showQr = false;
    if (wiz.step === 3) loadKeyInfo();
    renderWiz(true);
  }
  function closeWizard() { clearInterval(wiz.diagTimer); wiz.diag = false; wiz.open = false; wiz.single = false; wizEl.style.display = 'none'; }
  function wizKey(e) {
    var k = e.keyCode, rows = wiz.rows;
    if (k === K.LEFT) wiz.c = Math.max(0, wiz.c - 1);
    else if (k === K.RIGHT) wiz.c = Math.min(rows[wiz.r].length - 1, wiz.c + 1);
    else if (k === K.UP) wiz.r = Math.max(0, wiz.r - 1);
    else if (k === K.DOWN) wiz.r = Math.min(rows.length - 1, wiz.r + 1);
    else if (k === KEY.OK) { var b = rows[wiz.r] && rows[wiz.r][wiz.c]; if (b && !b.off && b.act) b.act(); e.preventDefault(); return; }
    else if (k === KEY.BACK) {
      e.preventDefault();
      if (wiz.single) closeWizard();
      else if (wiz.step > 0) wizGo(wiz.step - 1);
      else if (store.get('wizDone')) closeWizard(); else exitApp();
      return;
    } else return;
    wiz.c = Math.min(wiz.c, rows[wiz.r].length - 1);
    renderWiz(); e.preventDefault();
  }

  // --- Menü (OK / Yeşil) ---
  function menuItems() {
    var uiVals = ['auto'].concat(UI_CODES), cur = store.get('ui') || 'auto';
    return [
      { label: t('menu.place'), value: placeName(placement), cycle: true, act: function (d) { setPlace(PLACE_IDS[(placeIndex() + d + PLACE_IDS.length) % PLACE_IDS.length]); } },
      { label: t('menu.hdmi'), value: 'HDMI ' + port, cycle: true, act: function (d) { setPort(((port - 1 + d + 4) % 4) + 1); } },
      { label: t('menu.lang'), value: langInfo(target)[1] + ' ▸', act: function () { openWizard(1, true); } },
      { label: t('menu.key'), value: (wiz.hasKey ? t('menu.yes') : t('menu.no')) + ' ▸', act: function () { openWizard(3, true); } },
      { label: t('menu.diag'), value: '▸', act: openDiag },
      { label: t('menu.ui'), value: cur === 'auto' ? t('ui.auto') : I18N[cur].name, cycle: true, act: function (d) {
        var i = uiVals.indexOf(cur); if (i < 0) i = 0; var v = uiVals[(i + d + uiVals.length) % uiVals.length];
        store.set('ui', v === 'auto' ? '' : v); } },
      { label: t('menu.wizard'), value: '▸', act: function () { openWizard(0); } },
      { label: t('menu.exit'), value: '▸', act: exitApp }
    ];
  }
  function renderMenu() {
    var items = menuItems(), html = '<h1><img src="img/logo-96.png" alt="">tos<b>-subs</b></h1>';
    for (var i = 0; i < items.length; i++) html += '<div class="mi' + (i === menu.i ? ' focus' : '') + '"><span>' + esc(items[i].label) + '</span><span>' + (items[i].cycle ? '◀ ' : '') + esc(items[i].value) + (items[i].cycle ? ' ▶' : '') + '</span></div>';
    menuEl.innerHTML = html + '<div class="tip">' + t('menu.tip') + '</div><div class="tip" style="font-size:14px;opacity:.7">tos-subs · AGPL-3.0 · based on TranslateOS © 2026 Emrah AYDIN</div>';
  }
  function refreshMenu() {
    luna('stats', SVC + 'stats', {}, function (r) {
      if (r.placement) placement = r.placement;
      if (r.lang && store.get('wizDone')) { target = r.lang; applyDir(); }
      if (r.mode) wiz.hasKey = r.mode === 'own' || wiz.hasKey;
      if (menu.open) renderMenu();
    });
  }
  var menuCloseTimer = null;
  function toggleMenu(show) {
    var open = show === undefined ? !menu.open : show;
    if (open && wiz.open) return;
    menu.open = open; menuEl.style.display = open ? 'block' : 'none';
    clearTimeout(menuCloseTimer);
    if (open) { menu.i = 0; renderMenu(); refreshMenu(); menuCloseTimer = setTimeout(function () { toggleMenu(false); }, 15000); }   // oyunu kapatmasın
  }
  function menuKey(e) {
    var k = e.keyCode, items = menuItems(), it = items[menu.i];
    clearTimeout(menuCloseTimer); menuCloseTimer = setTimeout(function () { toggleMenu(false); }, 15000);
    if (k === K.UP) menu.i = (menu.i + items.length - 1) % items.length;
    else if (k === K.DOWN) menu.i = (menu.i + 1) % items.length;
    else if (k === K.LEFT) { if (it.cycle) it.act(-1); }
    else if (k === K.RIGHT) { if (it.cycle) it.act(1); }
    else if (k === KEY.OK) { if (it.cycle) it.act(1); else it.act(); }
    else if (k === KEY.BACK || k === KEY.GREEN) { toggleMenu(false); e.preventDefault(); return; }
    if (menu.open) renderMenu();
    e.preventDefault();
  }

  // --- Başlangıç ---
  try {
    var lp = JSON.parse(window.PalmSystem && window.PalmSystem.launchParams || '{}') || {};
    if (lp.hdmi >= 1 && lp.hdmi <= 4) port = Number(lp.hdmi);
    if (lp.menu) setTimeout(function () { toggleMenu(true); }, 1500);
  } catch (e) {}

  // Giriş: başlatma parametresiyle verilmediyse, cihaz bağlı olan HDMI girişini servis seçer (en fazla 2,5 sn beklenir)
  var portFixed = !!(lp && lp.hdmi);
  function autoInput() {
    if (portFixed) { showHdmi(port); return; }
    var done = false;
    var t = setTimeout(function () { if (!done) { done = true; showHdmi(port); } }, 2500);
    luna('pick', SVC + 'pickInput', {}, function (r) {
      if (done) { if (r && r.port && r.port !== port) { port = r.port; showHdmi(port); } return; }
      done = true; clearTimeout(t);
      if (r && r.port) port = r.port;
      showHdmi(port);
    });
  }
  autoInput();
  blockScreenSaver();
  // Açılış: sol üstte rozet + kısa tuş ipucu. TV uygulamayı arka planda bekletip yeniden öne getirdiğinde de gösterilir.
  var welcomeTimer = null;
  // İlk açılış: servis önceki (eski adlı) kurulumdan ayarları devraldıysa sihirbaz atlanır, değilse sihirbaz açılır.
  var firstRunTimer = null;
  function firstRun() {
    var done = false;
    function wizard() { if (done) return; done = true; clearTimeout(firstRunTimer); setTarget(target); openWizard(0); }
    firstRunTimer = setTimeout(wizard, 2500);   // servis yanıt vermezse sihirbaz yine açılır
    luna('stats', SVC + 'stats', {}, function (r) {
      if (done) return;
      if (r && r.migrated && r.hasKey) {
        done = true; clearTimeout(firstRunTimer);
        store.set('wizDone', '1');
        if (r.lang) { target = r.lang; applyDir(); }
        if (r.placement) placement = r.placement;
        badgeEl.style.opacity = '1';
        status(t('status.migrated'), 9000);
      } else wizard();
    });
  }
  function welcome() {
    if (wiz.open) return;
    if (!store.get('wizDone')) { firstRun(); return; }   // ilk açılış: eski kurulumdan geçiş ya da adım adım kurulum
    badgeEl.style.opacity = '1';
    clearTimeout(welcomeTimer);
    welcomeTimer = setTimeout(function () { badgeEl.style.opacity = '0'; }, 6000);
    status(t('status.hint'), 7000);
  }
  welcome();
  var lastResume = 0;
  function resumed(params) {
    if (Date.now() - lastResume < 1500) return;   // öne gelme olayı iki kez gelebilir
    lastResume = Date.now();
    try { var p = typeof params === 'string' ? JSON.parse(params) : (params || {}); if (p.menu) setTimeout(function () { toggleMenu(true); }, 1000); } catch (e) {}
    autoInput();             // Geri ile çıkınca HDMI görüntüsü bırakılmıştı; bu arada başka girişe geçilmiş olabilir
    welcome();
    subscribe();             // Geri ile durdurulan çeviriyi hemen yeniden başlat
  }
  document.addEventListener('webOSRelaunch', function (ev) { resumed(ev && ev.detail); });
  var wasHidden = false;
  document.addEventListener('visibilitychange', function () {
    if (document.hidden) { wasHidden = true; return; }
    if (wasHidden) { wasHidden = false; resumed(); }
  });

  function friendlyError(err) {
    err = String(err || '');
    if (/HTTP 402/.test(err)) return t('err.402');
    if (/HTTP 429/.test(err)) return t('err.429');
    if (/HTTP (400|401|403)/.test(err)) return t('err.auth');
    if (/HTTP 404/.test(err)) return t('err.404');
    return t('err.net') + (err ? '  (' + err + ')' : '');
  }
  // Servise abone ol; servis düşer ya da abonelik koparsa kendiliğinden yeniden bağlan.
  var resubTimer = null;
  function subscribe() {
    clearTimeout(resubTimer);
    if (bridges.start) { try { bridges.start.cancel(); } catch (e) {} }   // eski aboneliği kapat (çift bağlantı olmasın)
    luna('start', SVC + 'start', { subscribe: true }, function (r) {
      if (r.returnValue === false) {
        status(t('status.reconnect'), 3000);
        resubTimer = setTimeout(subscribe, 1000);
        return;
      }
      if (r.status === 'pairing') status(t('status.pair'), 0);
      if (r.hasKey !== undefined) wiz.hasKey = !!r.hasKey;
      if (r.status === 'nokey' || (r.status === 'started' && r.hasKey === false && !r.keyless)) openWizard(3, !!store.get('wizDone'));
      if (r.lang && store.get('wizDone')) { target = r.lang; applyDir(); }
      if (r.status === 'keySaved') {
        wiz.hasKey = true;
        if (wiz.open && wiz.step === 3) { wiz.showQr = false; if (wiz.single) { closeWizard(); status(t('key.savedToast'), 3000); } else { wizGo(4); status(t('key.savedToast'), 3000); } }
        else status(t('key.savedToast2'), 4000);
      }
      if (r.status === 'quota') status(t('status.quota'), 10000);
      if (r.status === 'trFail') status(r.online ? friendlyError(r.err) : t('status.offline'), 0);
      if (r.status === 'trOk') status(t('status.ok'), 3000);
      if (r.status === 'captureFailed') status(t('status.capture'), 0);
      if (r.clear) hideSub();
      if (r.pending) pendingSub(r.bbox, r.peek);
      else if (r.peek && subEl.style.display !== 'none') { setAlpha(r.soft ? ALPHA_SOFT : ALPHA_PEEK); reportRect(true); }   // soft: düzenli kontrol, göze daha az belli   // eski Türkçe kalır, kutu bir an açılır
      if (r.peekEnd && subEl.style.display !== 'none') { setAlpha(ALPHA_TEXT); reportRect(); }
      if (r.placement) placement = r.placement;
      if (r.bg) { bg = r.bg; paint(); }
      if (r.help !== undefined) showHelp(r.help);
      if (r.tr) showSub(r.tr, r.bbox);
      else if (r.bbox && !r.pending && subEl.style.display !== 'none') {
        // İngilizce büyüdü (ör. yeni satır geldi): örtü büyüsün / üstteki kutu gerekirse yukarı çıksın
        if (placement === 'cover' || (placement === 'above' && r.bbox.y0 < (lastBbox ? lastBbox.y0 : 1))) { lastBbox = r.bbox; placeBox(r.bbox); reportRect(); }
      }
    });
  }
  subscribe();
  // Bekçi: servis döngüsü durmuşsa yeniden başlat.
  // Servis 30 sn hiç cevap vermezse (takıldı ya da bekçi kapattı) yeniden çağrılır; webOS onu temiz başlatır.
  var lastOk = Date.now();
  setInterval(function () {
    luna('watch', SVC + 'stats', {}, function (r) {
      if (r.returnValue !== false) lastOk = Date.now();
      if (r.placement) placement = r.placement;
      if (r.returnValue === false || r.running === false) subscribe();
    });
    if (Date.now() - lastOk > 30000) { lastOk = Date.now(); status(t('status.restart'), 4000); subscribe(); }
  }, 10000);

  document.addEventListener('keydown', function (e) {
    var k = e.keyCode;
    if (k >= 49 && k <= 52) {   // 1–4: HDMI girişi (her yerde)
      setPort(k - 48); status('HDMI ' + port, 2000);
      if (wiz.open && wiz.step === 1) { wiz.msg = 'HDMI ' + port + ' seçildi'; renderWiz(); }
      if (menu.open) renderMenu();
      return;
    }
    if (wiz.open) { wizKey(e); return; }
    if (menu.open && (k === K.LEFT || k === K.UP || k === K.RIGHT || k === K.DOWN || k === KEY.OK || k === KEY.BACK || k === KEY.GREEN)) { menuKey(e); return; }
    if (k === KEY.YELLOW) {
      setPlace(PLACE_IDS[(placeIndex() + 1) % PLACE_IDS.length]);
      status(t('status.position', t('place.' + placement + 'Long')), 3000);
      if (menu.open) renderMenu();
      e.preventDefault();
    } else if (k === KEY.BLUE) {
      openWizard(3, true); e.preventDefault();
    } else if (k === KEY.GREEN || k === KEY.OK) {
      toggleMenu(); e.preventDefault();
    } else if (k === KEY.BACK) {
      e.preventDefault(); exitApp();
    }
  });
})();
