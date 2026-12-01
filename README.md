<p align="center"><img src="docs/img/translateos-logo.png" width="128" alt="TranslateOS logosu"></p>

# TranslateOS: PS5 Oyunlarına TV'de Anlık Türkçe Altyazı (GTA 5 · GTA 6)

**TranslateOS**, LG webOS akıllı televizyonda çalışan, yapay zekâ destekli bir **gerçek zamanlı oyun altyazı çevirmenidir**. PlayStation 5'teki İngilizce oyunların altyazısını ekrandan okur, **Türkçeye çevirir** ve İngilizce altyazının tam üstüne yazar.

Bilgisayar, kamera, capture card ya da başka bir cihaz gerekmez. PS5 HDMI ile TV'ye bağlı kalır, her şey **televizyonun içinde** çalışır.

> GTA 5 Türkçe altyazı · GTA 6 Türkçe yama · PS5 Türkçe çeviri · LG TV oyun çevirmeni · yapay zekâ ile anlık altyazı

![GTA 5'te TranslateOS ile Türkçe altyazı: sarı Türkçe, önceki cümle üstte soluk](docs/screenshots/gta5-turkce-altyazi-sari.jpg)

*Ekran görüntüsü doğrudan TV'den alınmıştır: PS5'te GTA V, LG QNED TV, TranslateOS açık. Sarı Türkçe İngilizce altyazının yerine yazılıyor; bir önceki cümle üstte küçük ve soluk kalıyor. Varsayılan düzende Türkçe ekranın en altında, sinema altyazısı gibi durur ve İngilizceyi örtmez; Sarı tuşla İngilizcenin üstüne ya da yerine alınabilir.*

### Canlı test sonucu

GTA V'te 10 dakika kesintisiz oynanıp TV'den alınan 570 kare tek tek incelendi:

| Ölçüm | Sonuç |
|---|---|
| Ekrana gelen altyazı | 47 |
| Türkçesi gösterilen | **47 / 47** |
| Boş siyah kutu / hata | 0 / 0 |
| Çeviri süresi (ortanca) | 1,3 sn |

---

## Neler yapıyor?

- 🎮 **Oyun TV'de, altyazı Türkçe.** PS5'te her zamanki gibi oynarsın; İngilizce altyazının yerinde Türkçesi görünür.
- 🧠 **Yapay zekâ ile okuma ve çeviri.** Altyazı bölgesi Google Gemini'ye gider; model tek istekte hem okur hem çevirir.
- 🔥 **Sansürsüz, doğal çeviri.** Sokak ağzı, argo ve küfür yumuşatılmadan, oyundaki sertliğiyle Türkçeye aktarılır. Çeviri yalnızca Türkçedir.
- ⚡ **Hızlı.** Altyazı göründükten yaklaşık 1–1,5 saniye sonra Türkçesi gelir. Daha önce herhangi bir oyuncunun gördüğü cümleler, yazının şeklinden tanınıp Gemini'ye sorulmadan anında gösterilir.
- 🕶️ **Okunaklı çeviri ekranı.** Türkçe sarı ve ekranın en altında, geniş tek satır; İngilizceyi örtmez, beyaz İngilizceden bir bakışta ayrılır. Bir önceki cümle üstte küçük ve soluk durur, kaçırdığın cümleyi orada bulursun. Sarı tuşla Türkçeyi İngilizcenin üstüne ya da yerine alabilirsin.
- 🎭 **Kim konuşuyor belli.** Oyunda konuşmacı adları açıksa Türkçe de adıyla gelir: "Jason: Ne dedi lan?".
- 🗣️ **Hızlı konuşmada da eksiksiz.** Cümleler çeviriden hızlı akarsa Türkçe biraz geriden ama sırayla gelir; hiçbir cümle silinmez. Tek kelimelik ünlemler, iki kişinin aynı anda görünen satırları ve görev yazıları da çevrilir.
- 🔑 **Anahtar gerekmez.** Çeviri TranslateOS sunucusu üzerinden yapılır; isteyen Mavi tuşla kendi ücretsiz Gemini anahtarını girip günlük sınırsız kullanabilir.
- ⏱️ **Okunabilir süre.** Her Türkçe altyazı, uzunluğuna göre en az 2,5–7 saniye ekranda kalır.
- 💾 **Cümle hafızası.** Çevrilen her cümle TV'de saklanır; aynı cümle her zaman aynı Türkçeyle çıkar.
- 🌍 **Ortak hafıza.** Bir oyuncunun çevirdiği cümle herkese anında ve ücretsiz gelir; oyuncu arttıkça çeviri hızlanır, Gemini kullanımı azalır. Sunucuya resim gitmez, sadece İngilizce cümle ve Türkçesi; isim, e-posta ya da IP saklanmaz.
- 📺 **Kumanda ile kontrol.** OK ya da Yeşil: menü · Sarı: Türkçenin yeri (en altta / üstte / yerine) · Mavi: kendi Gemini anahtarını gir · 1–4: HDMI girişi · Geri: çıkış.
- 🔌 **Doğru HDMI girişi kendiliğinden seçilir.** PS5 hangi girişe bağlıysa TranslateOS onu açar; rakam tuşlarıyla seçilen giriş hatırlanır.
- 🔌 **Sadece açınca çalışır.** TV açılınca kendiliğinden başlamaz. Geri tuşuyla tamamen kapanır, arka planda çalışmaz ve TV normal HDMI görüntüsüne döner.
- 🔁 **Developer Mode süresi kendiliğinden uzar.**
- 😴 **TV uyumaz.** Kumandaya dokunmasan da oyun sırasında ekran koruyucu devreye girmez; girerse ekran hemen geri açılır.

## TV menüsü

OK (ya da Yeşil) tuşuyla açılır, 10 saniyede kendiliğinden kapanır: çevirinin yeri, tuşlar ve bağlantılar.

![TranslateOS TV menüsü](docs/screenshots/translateos-menu.jpg)


## GTA 5 ve GTA 6

- **GTA 5 (GTA V):** PS5'te test edildi. Telefon görüşmeleri, görev konuşmaları ve çatışma sırasındaki diyaloglar çevriliyor.
- **GTA 6 (GTA VI):** TranslateOS oyuna özel değildir; ekranda İngilizce altyazı gösteren her oyunda çalışacak şekilde tasarlandı. GTA 6 çıktığında hedefimiz ilk günden Türkçe altyazıyla oynatmak.
- Altyazısı olan diğer PS5 oyunları da çalışmalı. Denediğin oyunları [bize bildir](../../issues).

## Nasıl çalışıyor?

```
PS5 ──HDMI──► LG TV ──► TranslateOS uygulaması (oyun görüntüsü + Türkçe altyazı katmanı)
                         │
                         └─► Arka plan servisi: ekran görüntüsü (saniyede ~2–3 kare)
                               → altyazı bölgesi değişti mi?
                               → Gemini: oku + Türkçeye çevir
                               → Türkçeyi İngilizcenin hemen üstüne yaz
```

Teknik ayrıntılar, ölçümler ve araştırma notları: [docs/ARASTIRMA.md](docs/ARASTIRMA.md)

## Desteklenen TV'ler

| TV | webOS | Durum |
|---|---|---|
| LG 55QNED7EB3C | webOS 11.2 | ✅ Geliştiricinin TV'si, her sürümde test ediliyor |
| LG OLED C3 / C5, LG UT91 | webOS 10.3 – 11.2 | ✅ Kullanıcılar çalıştığını bildirdi |
| LG UN81 (2020) | webOS 5.6 | ✅ Bir kullanıcı çalıştığını bildirdi |
| Diğer eski LG webOS TV'ler | 4.x – 6.x | 🟡 Eski TV uyumluluğu iyileştirildi, geri bildirim bekleniyor |

📋 **Canlı uyumluluk listesi:** [translateos.translate-os.workers.dev/uyumluluk](https://translateos.translate-os.workers.dev/uyumluluk). TranslateOS kurulan her TV, ilk açılışta modelini, webOS sürümünü ve ekran okumanın çalışıp çalışmadığını anonim olarak bildirir (seri numarası, IP ya da görüntü gönderilmez). Liste bu bildirimlerle kendiliğinden büyür.

TV'ni kendin de [buradan bildirebilirsin](../../issues/new?template=tv-uyumluluk.yml).

## Kurulum

📖 **Adım adım rehber: [docs/KURULUM.md](docs/KURULUM.md)** (~10 dakika, bir kez)

Kısaca:
1. TV'de **Developer Mode**'u aç (ücretsiz LG geliştirici hesabıyla), **Key Server**'ı da aç.
2. Kurulum programını aç:
   - **Android telefon (bilgisayar gerekmez):** [son sürümden](https://github.com/emrah-aydin/TranslateOS/releases/latest) `TranslateOS.apk` dosyasını telefona indir ve kur.
   - **Mac:** Terminal'e yapıştır: `curl -fsSL https://raw.githubusercontent.com/emrah-aydin/TranslateOS/main/install.sh | sh`
   - **Windows:** [son sürümden](https://github.com/emrah-aydin/TranslateOS/releases/latest) `TranslateOS-Kurulum.exe` dosyasını indir ve aç.
3. Programı aç. TV'ni kendisi bulur; TV'deki 6 haneli kodu yaz, **Kur**'a bas. TranslateOS TV'de açılır.
4. İlk açılıştaki izni onayla, PS5'te oyunu aç. Hepsi bu; anahtar ya da hesap gerekmez.

### Geliştiriciler için

```bash
npm run setup                                   # ares-cli ve servis bağımlılıkları
sh tools/build-release.sh                       # anahtarsız yayın paketi → dist/release/
npx ares-install -d tv dist/release/*.ipk       # TV'ye kur (cihaz adı: tv)
sh installer/build.sh                            # kurulum programı (Windows .exe + Mac .zip) → dist/installer/
```

Ortak hafıza sunucusu `server/` klasöründe (Cloudflare Workers + D1). Kendi sunucunu kurmak için: `cp server/wrangler.example.toml server/wrangler.toml`, D1 veritabanı oluştur, `schema.sql`'i uygula, `wrangler deploy`. TV'yi kendi sunucuna yönlendirmek için `service/config.local.json` içine `"sharedServer": "https://..."` yaz.

Geliştirme sırasında anahtar ve test ayarları `service/config.local.json` dosyasına yazılabilir (git dışı, yayın paketine girmez).

## Yol haritası

- [x] Windows ve Mac için tek tıklık kurulum programı
- [x] Android telefondan kurulum (bilgisayarsız)
- [x] Developer Mode süresini kendiliğinden uzatma
- [x] İsteğe bağlı: kendi Gemini anahtarını TV'de QR kodla girme
- [x] Ortak çeviri hafızası: bir kişinin çevirdiği cümle herkese anında ve ücretsiz gelsin
- [x] Anahtarsız mod: Gemini anahtarı almadan, günlük sınırla kullanım
- [ ] Sol üstteki görev ve ipucu yazılarının çevirisi (tuş simgeleriyle)
- [ ] Gecikmeyi 1 saniyenin altına indirmek
- [ ] Daha fazla TV modeli ve oyun testi

## Katkıda bulun ⭐

TranslateOS **geliştirmeye açık**. Kod, test, çeviri kalitesi, yeni TV modeli, yeni oyun; her katkı değerli.

- Projeyi beğendiysen **⭐ yıldız ver**. Daha çok kişiye ulaşmasını sağlar.
- Hata ya da öneri için [issue aç](../../issues).
- Kod katkısı için [CONTRIBUTING.md](CONTRIBUTING.md) dosyasını oku ve pull request gönder.

## Geliştirici

**Emrah AYDIN** · Instagram: [@emrahaydin.es](https://instagram.com/emrahaydin.es)

## Teşekkürler

- **Tolga Kurtuluş**: Eski webOS (4/5) TV'ler için uyumluluk düzeltmeleri [tos-subs](https://github.com/tolgakurtuluss/tos-subs) fork'undan bu projeye alındı: eski Node.js sürümüyle çalışma, ekran görüntüsünü boyut belirterek ve eski webOS servisleriyle alma, eski TV tarayıcısında arayüz düzeltmesi. TranslateOS'u [awesome-webos](https://github.com/tolgakurtuluss/awesome-webos) listesine de ekledi. Teşekkürler! 🙏

## Lisans

Copyright (C) 2026 Emrah AYDIN

TranslateOS, [GNU Affero Genel Kamu Lisansı v3.0 (AGPL-3.0)](LICENSE) ile yayınlanmıştır. Kodu kullanabilir, değiştirebilir ve paylaşabilirsin. Değiştirilmiş sürümü dağıtan ya da servis olarak sunan herkes kaynak kodunu aynı lisansla açmak ve bu telif bildirimini korumak zorundadır.

### Üçüncü taraf

- `service/registration.json`, `tv-service/registration.json`: TV eşleşme bildirimi, [aiowebostv](https://github.com/home-assistant-libs/aiowebostv) projesinden (Apache-2.0).
- Kurulum programı: [ssh2](https://github.com/mscdex/ssh2) (MIT), [Node.js](https://nodejs.org) (MIT).
- [@jsquash/jpeg](https://github.com/jamsinclair/jSquash) (Apache-2.0), [jpeg-js](https://github.com/jpeg-js/jpeg-js) (BSD-3-Clause), [ws](https://github.com/websockets/ws) (MIT).
- Çeviri: Google Gemini API. Anahtar repoda tutulmaz.

---

TranslateOS bağımsız bir projedir. Rockstar Games, Take-Two Interactive, Sony Interactive Entertainment veya LG Electronics ile bağlantısı yoktur. GTA, Grand Theft Auto, PlayStation, PS5, LG ve webOS ilgili sahiplerinin ticari markalarıdır. Ekran görüntüleri yalnızca tanıtım amaçlıdır.

---

## English

**TranslateOS** is an AI-powered, real-time game subtitle translator that runs entirely on an LG webOS smart TV. It reads English subtitles from the PS5 (HDMI) picture, translates them into Turkish with Google Gemini, and draws the Turkish subtitle over the original one. No PC, camera or capture card is needed. Tested with GTA 5 on PS5, and built to work with GTA 6 and any game that shows subtitles. Contributions and ⭐ stars are welcome. Licensed under AGPL-3.0. Author: Emrah AYDIN ([@emrahaydin.es](https://instagram.com/emrahaydin.es)).
