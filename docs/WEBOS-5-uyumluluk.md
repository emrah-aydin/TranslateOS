# webOS 5.6.2 uyumluluk düzeltmeleri

🇬🇧 [English](WEBOS-5-compat.md) · 🇹🇷 Türkçe

Bu kaynak paketi LG webOS 5.x / Node.js 8.12.x ve Chromium 68 hedefi için hazırlanmıştır.

## Yapılan değişiklikler

- Servis sürümündeki `@jsquash/jpeg` ESM/dynamic-import yolu kaldırıldı. Node.js 8.12 ile ayrıştırma uyumsuzluğu oluşturmaması için `jpeg-js` saf JavaScript çözücüsü kullanılıyor.
- `ws` bağımlılığı Node.js 8 ile uyumlu 7.x serisine alındı.
- `new URL(...)` çağrıları Node.js 8'deki `require('url').URL` üzerinden çalışacak şekilde düzenlendi.
- SSAP `executeOneShot` isteğine açık `width` / `height` eklendi. Önce 960×540, başarısızsa 1920×1080 deneniyor. Eski webOS yakalama servislerinde boyut belirtilmesi gerekebiliyor.
- SSAP başarısız olursa `com.webos.service.capture` ve `com.webos.service.tv.capture` Luna uç noktaları da deneniyor; varsa yakalanan JPEG yerel dosyadan okunuyor.
- IPK hazırlama betiği, servis bağımlılıklarını paketleme öncesinde kuruyor ve host mimarisine ait opsiyonel native eklentileri dışarıda bırakıyor.
- Chromium 68'de flexbox `gap` desteklenmediğinden ilgili arayüz alanlarına margin fallback eklendi.
- Servis açılışında Node sürümü ve mimarisi loglanıyor.

## Önemli sınır

Bu değişiklikler kaynak kodu ve paketleme uyumluluğunu hedefler; gerçek ekran yakalama izni, SSAP eşleştirmesi, HDMI video kaynağı ve Gemini bağlantısı yalnızca hedef TV üzerinde doğrulanabilir. Bu nedenle bu paket webOS 5.6.2 üzerinde test edilmiş/garantili olarak tanımlanmamaktadır.

## IPK oluşturma

Node.js 14–16 kurulu bir geliştirme bilgisayarında webOS CLI kurulu olmalıdır. Ardından depo kökünde:

```sh
npm install
npm install --prefix service --production --no-optional
sh tools/build-release.sh
```

Üretilen IPK dosyası `dist/release/` altında oluşur.

## Ek düzeltme (v0.3.24–0.4.0)

- `service/index.js` içindeki `CLEAN_TR` regex'i `\p{Script=Latin}` (Unicode property escape, Node 10+/V8 6.4+) kullanıyordu. Node.js 8.12'de bu, dosya yüklenirken `SyntaxError` verip servisin hiç başlamamasına yol açabilir. Aynı davranışı veren açık Latin harf aralıklarıyla (`A-Za-z`, `\u00C0–\u024F`, `\u1E00–\u1EFF`) değiştirildi.
- v0.4.0: "Google'a ulaşılamıyor" uyarısı artık gerçek hata nedenini de gösteriyor. Servis günlüğü ayrıca TV'de `/tmp/tos-subs.log` dosyasına yazılıyor (`tail -f /tmp/tos-subs.log`); webOS 5'te `journalctl` günlüğü yok.
- v0.4.0: Ortak sunucu (`sharedServer`) varsayılan olarak kapalı; açmak için `service/config.local.json` içine `"sharedServer": "https://..."` yazılır. Kapalıyken TV başka bir sunucuya bağlanmaz.
- v0.5.0: Çok dil: hedef dil seçimi (24 dil), kaynak dil otomatik algılama, arayüz 7 dil, dil başına ayrı hafıza (memory.<kod>.json), sağdan sola (ar/fa/he); JSON anahtarları src/out/lang (eski en/tr okunmaya devam eder).
- v0.6.0: Yeni kimlik (`com.tossubs.app`), eski kurulumdan otomatik ayar/hafıza/eşleşme aktarımı, `tools/check.js` denetimi. Ayrıntı: [MIGRATION.md](MIGRATION.md).
- v0.7.0: `service/perf.js` (ölçüm, geri çekilme, bellek sınırı), Tanılama ekranı, boru hattı bekçisi, `npm test`. Ayrıntı: [PERFORMANCE.md](PERFORMANCE.md).
