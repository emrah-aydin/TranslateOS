## TranslateOS v0.4.0

**Dosya:** `com.translateos.app_0.4.0_all.ipk` (anahtarsız, kişisel dosyasız paket)

```bash
ares-install --device tv com.translateos.app_0.4.0_all.ipk
ares-launch  --device tv com.translateos.app
```

### Yenilikler
- Adım adım **kurulum sihirbazı** (kumandanın yön tuşlarıyla): HDMI girişi → Gemini anahtarı (QR) → çeviri yeri → hazır
- Butonlu **menü** (OK): çeviri yeri, HDMI, anahtar, sihirbaz, çıkış
- Anlaşılır hata mesajları (402 kredi bitti, 429 sınır, 400/401/403 anahtar)
- Tanıtım/sosyal medya öğeleri kaldırıldı; **ortak sunucu ve telemetri varsayılan olarak kapalı** (kendi anahtarınla çalışır)
- Hata ayıklama günlüğü: TV'de `/tmp/translateos.log`

### webOS 5.x uyumluluğu
Node.js 8.12 / Chromium 68 düzeltmeleri (`jpeg-js`, `ws@7`, `url.URL`, flex `gap` yedeği, `\p{Script=Latin}` regex'i). Ayrıntı: `docs/WEBOS-5-uyumluluk.md`.

### ⚠️ Not
webOS 5.6.2 dışındaki TV'lerde test edilmedi. Sonuçlarını issue olarak paylaş.
