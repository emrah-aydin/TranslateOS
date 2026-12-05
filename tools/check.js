#!/usr/bin/env node
// tos-subs kaynak denetimi (bağımlılık: acorn). `npm run check` ve build-release.sh bunu çalıştırır.
//  1) Kimlik tutarlılığı: uygulama/servis kimlikleri, sürüm numaraları, eski adın kalıntıları
//  2) Söz dizimi: servis Node 8.12 (ES2017) ile uyumlu olmalı
//  3) Arayüz çevirileri: tüm diller İngilizce ile aynı anahtarlara sahip olmalı
//  4) Dil listeleri: TV arayüzündeki LANG_LIST ile servisteki LANGS aynı kodlara sahip olmalı
var fs = require('fs'), path = require('path');
var root = path.join(__dirname, '..');
var errors = [];
function read(p) { return fs.readFileSync(path.join(root, p), 'utf8'); }
function json(p) { return JSON.parse(read(p)); }
function fail(msg) { errors.push(msg); }
function eq(what, a, b) { if (a !== b) fail(what + ': "' + a + '" beklenen "' + b + '"'); }

// 1) Kimlik
var APP_ID = 'com.tossubs.app', SVC_ID = APP_ID + '.service';
var appinfo = json('app/appinfo.json'), svc = json('service/services.json'), svcPkg = json('service/package.json'), rootPkg = json('package.json');
eq('app/appinfo.json id', appinfo.id, APP_ID);
eq('service/services.json id', svc.id, SVC_ID);
eq('service/services.json services[0].name', svc.services && svc.services[0] && svc.services[0].name, SVC_ID);
eq('service/package.json name', svcPkg.name, SVC_ID);
var idx = read('service/index.js'), appJs = read('app/app.js');
var m = idx.match(/new Service\('([^']+)'\)/); eq('service/index.js Service()', m && m[1], SVC_ID);
m = appJs.match(/var SVC = 'luna:\/\/([^/']+)\//); eq('app/app.js SVC', m && m[1], SVC_ID);
eq('package.json name', rootPkg.name, 'tos-subs');
eq('sürüm: appinfo ↔ service/package.json', appinfo.version, svcPkg.version);
eq('sürüm: appinfo ↔ package.json', appinfo.version, rootPkg.version);
['tv-app/appinfo.json', 'tv-overlay-test/appinfo.json'].forEach(function (p) { if (json(p).id.indexOf('com.tossubs.') !== 0) fail(p + ': kimlik com.tossubs.* olmalı'); });
['tv-service/services.json'].forEach(function (p) { if (json(p).id.indexOf('com.tossubs.') !== 0) fail(p + ': kimlik com.tossubs.* olmalı'); });
// Eski adın kalıntıları: yalnızca bilinçli yerlerde (eski kurulumdan geçiş kodu, atıf satırları) kalabilir.
function scan(dir) {
  fs.readdirSync(path.join(root, dir)).forEach(function (name) {
    var rel = dir + '/' + name, full = path.join(root, rel);
    if (name === 'node_modules' || name === 'lib') return;
    if (fs.statSync(full).isDirectory()) return scan(rel);
    if (!/\.(js|json|html|css)$/.test(name) || name === 'package-lock.json') return;
    var inMig = false;
    read(rel).split('\n').forEach(function (line, i) {
      if (line.indexOf('// --- v0.6.0') === 0) inMig = true;
      if (line.indexOf('// Kullanıcı ayarları') === 0) inMig = false;
      if (/translateos/i.test(line) && !inMig && !/status\.migrated|based on TranslateOS/.test(line)) fail(rel + ':' + (i + 1) + ': eski ad "TranslateOS" kalmış');
    });
  });
}
scan('app'); scan('service');

// 2) Söz dizimi (Node 8.12 = ES2017)
var acorn = require('acorn');
['service/index.js', 'service/perf.js', 'app/app.js', 'app/i18n.js'].forEach(function (p) {
  try { acorn.parse(read(p), { ecmaVersion: 2017, allowHashBang: true }); } catch (e) { fail(p + ': ES2017 söz dizimi hatası: ' + e.message); }
});

// 3) i18n
var win = {}; new Function('window', read('app/i18n.js'))(win);
var en = Object.keys(win.I18N.en);
Object.keys(win.I18N).forEach(function (l) {
  var k = Object.keys(win.I18N[l]);
  en.filter(function (x) { return k.indexOf(x) < 0; }).forEach(function (x) { fail('app/i18n.js [' + l + '] eksik anahtar: ' + x); });
  k.filter(function (x) { return en.indexOf(x) < 0; }).forEach(function (x) { fail('app/i18n.js [' + l + '] fazla anahtar: ' + x); });
});

// 4) Dil listeleri
var ls = appJs.indexOf('var LANG_LIST = ['), appCodes = [];
appJs.slice(ls, appJs.indexOf('];', ls)).replace(/\['([A-Za-z-]+)', '[^']+', '[^']+'\]/g, function (a, c) { appCodes.push(c); });
var si = idx.indexOf('var LANGS = {'), svcCodes = [];
idx.slice(si, idx.indexOf('};', si)).replace(/(?:^|[ ,{])'?([a-z]{2}(?:-[A-Z]{2})?)'?: \[/g, function (a, c) { svcCodes.push(c); });
eq('dil listeleri (uygulama ↔ servis)', appCodes.sort().join(','), svcCodes.sort().join(','));

if (errors.length) { console.error('✗ ' + errors.length + ' sorun:\n  - ' + errors.join('\n  - ')); process.exit(1); }
console.log('✓ kimlik, söz dizimi (ES2017), çeviriler ve dil listeleri tutarlı (sürüm ' + appinfo.version + ', ' + appCodes.length + ' dil, ' + Object.keys(win.I18N).length + ' arayüz dili)');
