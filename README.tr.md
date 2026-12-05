<p align="center"><img src="docs/img/tos-subs-logo.png" width="128" alt="tos-subs logosu"></p>

# tos-subs

🇬🇧 [English](README.md) · 🇹🇷 Türkçe

LG webOS TV'de HDMI girişinden (PS5, Xbox, PC vb.) gelen **oyun altyazısını ekrandan okuyup istediğin dile çeviren** ve altyazının üstüne yazan uygulama. Altyazının dili otomatik algılanır; **24 hedef dil** desteklenir. Bilgisayar, kamera ya da capture card gerekmez; her şey televizyonun içinde çalışır.

> ⚠️ **webOS 4 ile 25 arasındaki sürümler için hazırlanmıştır ve henüz kapsamlı bir şekilde test edilmemiştir.** Eğer cihazınızda denerseniz, lütfen elde ettiğiniz sonucu bir [sorun kaydı (issue)](../../issues) olarak paylaşın.

## Özellikler

- 🌍 **Her dilden her dile:** altyazının dili otomatik algılanır; Türkçe, İngilizce, İspanyolca, Fransızca, Almanca, İtalyanca, Portekizce, Rusça, Arapça, Japonca, Korece, Çince (Basit/Geleneksel), Hintçe ve daha fazlası (toplam 24) hedef olarak seçilebilir
- 🗣️ **Arayüz 7 dilde** (TV'nin dilini izler): İngilizce, Türkçe, İspanyolca, Almanca, Fransızca, Portekizce, Rusça; Arapça/İbranice/Farsça çeviriler sağdan sola yazılır
- 🧭 **Adım adım kurulum sihirbazı:** dil, HDMI girişi, Gemini anahtarı ve çeviri yeri kumandanın yön tuşlarıyla seçilir
- 🎮 Altyazı okunur, **seçtiğin dile çevrilip** altyazının altına, üstüne ya da yerine yazılır
- 🧠 Altyazı bölgesi Google Gemini'ye gider; tek istekte hem okur hem çevirir
- 💾 Çevrilen cümleler (dil başına ayrı) TV'de saklanır; aynı cümle hep aynı çeviriyle çıkar
- 🎭 Konuşmacı adı açıksa çeviri de adıyla gelir
- 📺 Kumandayla menü: çeviri yeri, HDMI girişi, anahtar, sihirbaz, çıkış
- 💬 Anlaşılır hata mesajları (kredi bitti, anahtar geçersiz, sınır doldu…) ve API'yi yormayan akıllı yeniden deneme molaları
- 📊 **Tanılama ekranı** (menü): gecikme, istek sayısı, önbellek payı, bellek, otomatik yeniden başlatma; hepsi yerel ([docs/PERFORMANCE.md](docs/PERFORMANCE.md))
- 🔒 Başka bir sunucuya veri göndermez; yalnızca altyazı bölgesinin küçük görüntüsü **senin anahtarınla** Google'a gider

## Kurulum

Ayrıntılı rehber: **[docs/KURULUM.md](docs/KURULUM.md)**

Kısaca:
1. [aistudio.google.com/apikey](https://aistudio.google.com/apikey) adresinden ücretsiz **Gemini anahtarı** al.
2. TV'de **Developer Mode**'u ve **Key Server**'ı aç.
3. [Releases](../../releases/latest) sayfasından `.ipk` dosyasını indirip kur:
   ```bash
   npm install -g @webos-tools/cli
   ares-setup-device --add tv --info "{'host':'TV_IP_ADRESI','port':'9922','username':'prisoner'}"
   ares-novacom --device tv --getkey
   ares-install --device tv com.tossubs.app_0.6.0_all.ipk
   ares-launch  --device tv com.tossubs.app
   ```
4. TV'de uygulama açılınca sihirbazı izle: çeviri dilini seç, HDMI girişini seç, anahtarı QR kodla telefondan gir.

### TranslateOS'tan (≤ 0.5.x) yükseltme

0.6.0'dan itibaren uygulamanın yeni bir kimliği var (`com.tossubs.app`); bu yüzden eski `com.translateos.app`'in **yerine geçmez, yanına kurulur**. İlk açılışta **ayarların otomatik aktarılır** (Gemini anahtarı, diller, altyazı yeri, çeviri hafızası, TV eşleşmesi); yeniden kurulum yapmazsın. Sonra eski uygulamayı kaldırabilirsin. Ayrıntı: [docs/MIGRATION.md](docs/MIGRATION.md).

## Kumanda

| Tuş | İşlev |
|---|---|
| **OK** / Yeşil | Menü |
| ◀ ▶ ▲ ▼ | Gezin / değiştir |
| **Sarı** | Çeviri yerini değiştir |
| **Mavi** | Gemini anahtarı |

| **1–4** | HDMI girişi |
| **Geri** | Önceki adım / menüyü kapat / çıkış |

## Kaynaktan .ipk üretme

Node.js 14–16 ve webOS CLI kurulu bir makinede:

```bash
git clone https://github.com/tolgakurtuluss/tos-subs.git
cd <depo-adi>
npm install
sh tools/build-release.sh        # anahtarsız paket → dist/release/*.ipk
```

Betik kişisel/geliştirme dosyalarını pakete koymaz ve pakette API anahtarı kalıp kalmadığını denetler. Servis **Node.js 8.12** üzerinde çalışır; servis koduna modern sözdizimi (`??`, `?.`, `\p{…}`, `catch {}` vb.) eklenmemelidir. webOS 5 uyumluluk notları: [docs/WEBOS-5-uyumluluk.md](docs/WEBOS-5-uyumluluk.md).

Hata ayıklama: TV'de servis günlüğü `/tmp/tos-subs.log` dosyasındadır. Sürüm geçmişi: [CHANGELOG.md](CHANGELOG.md).

## Desteklenen TV'ler

| TV | webOS | Durum |
|---|---|---|
| LG 55QNED7EB3C | webOS 26 (11.2.0) | ✅ Çalışıyor |
| LG 50UN73006LA | webOS 5 (5.6.2) | ✅ Çalışıyor |
| Other LG webOS TVs | 4.x – 25 | 🟡 Hedeflendi, testler bekleniyor |

TV'ni [buradan bildirebilirsin](../../issues/new?template=tv-uyumluluk.yml).

## Katkı

Hata/öneri için [issue aç](../../issues); kod katkısı için [CONTRIBUTING.md](CONTRIBUTING.md). **Arayüze yeni dil eklemek** için `app/i18n.js` dosyasında bir blok çevirmen yeterli.

## Lisans

[GNU AGPL v3.0](LICENSE). Bu proje, Emrah AYDIN'ın (Copyright © 2026) AGPL-3.0 ile yayımladığı TranslateOS'tan türetilmiş, değiştirilmiş bir sürümdür; telif bildirimi lisans gereği korunur. Değiştirilmiş sürümü dağıtan ya da servis olarak sunan herkes kaynak kodunu aynı lisansla açmalıdır.

Üçüncü taraf: [jpeg-js](https://github.com/jpeg-js/jpeg-js) (BSD-3-Clause), [ws](https://github.com/websockets/ws) (MIT), [aiowebostv](https://github.com/home-assistant-libs/aiowebostv) (Apache-2.0, eşleşme bildirimi), Google Gemini API.

tos-subs bağımsız bir projedir; Rockstar Games, Take-Two, Sony Interactive Entertainment veya LG Electronics ile bağlantısı yoktur. Tüm ticari markalar ilgili sahiplerine aittir.
