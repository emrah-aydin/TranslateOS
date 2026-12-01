# Kurulum rehberi

🇬🇧 [English](INSTALL.md) · 🇹🇷 Türkçe

TranslateOS, LG webOS TV'ye `.ipk` paketi olarak kurulur. Bu işlem bir kez yapılır (~10 dakika). Kurulumdan sonraki ayarlar (HDMI girişi, Gemini anahtarı, çeviri yeri) TV ekranındaki adım adım sihirbazla yapılır.

## 1. Gemini anahtarı (ücretsiz)

Çeviri Google Gemini ile yapılır; kendi anahtarına ihtiyacın var.

1. [aistudio.google.com/apikey](https://aistudio.google.com/apikey) adresinde Google hesabınla giriş yap.
2. **Create API key** ile anahtar oluştur ve bir kenara kaydet. (Faturalandırma bağlamadığın ücretsiz katman yeterlidir.)

Anahtarı bilgisayara yazmana gerek yok; kurulum sihirbazı TV'de QR kod gösterir, telefonundan yapıştırırsın.

## 2. TV'de Developer Mode

1. LG Content Store'dan **Developer Mode** uygulamasını kur ve (ücretsiz) LG geliştirici hesabınla giriş yap.
2. **Dev Mode Status**'u **On** yap, TV yeniden başlar.
3. Uygulamayı tekrar aç, **Key Server**'ı **On** yap.
4. Ekranda yazan **IP adresini** ve **Passphrase**'i not et.

Developer Mode süreli çalışır. TranslateOS bu süreyi her açılışta kontrol eder ve azaldığında kendiliğinden uzatır.

## 3. `.ipk` dosyasını TV'ye kur

Bilgisayarda [Node.js](https://nodejs.org) (14–16 önerilir) kurulu olmalı.

```bash
npm install -g @webos-tools/cli

ares-setup-device --add tv --info "{'host':'TV_IP_ADRESI','port':'9922','username':'prisoner'}"
ares-novacom --device tv --getkey        # Passphrase'i sorar

ares-install --device tv com.translateos.app_0.5.0_all.ipk
ares-launch  --device tv com.translateos.app
```

İstersen [webOS Dev Manager](https://github.com/webosbrew/dev-manager-desktop) ile de kurabilirsin: TV'yi ekle, `.ipk` dosyasını sürükle-bırak.

## 4. TV'deki kurulum sihirbazı

TranslateOS ilk açıldığında 6 adım sorar. Kumandanın **yön tuşlarıyla** gezip **OK** ile seçersin:

1. **Hoş geldin**
2. **Dil:** hangi dile çevrilsin? (TV'nin dili önceden seçili gelir; altyazının dili otomatik algılanır.)
3. **HDMI girişi:** konsolun takılı olduğu girişi seç (ya da *Otomatik bul*). Arkada oyun görüntüsünü görüyorsan doğrudur.
4. **Gemini anahtarı:** TV'deki QR kodu telefonunla okut, açılan sayfaya anahtarı yapıştırıp **TV'ye kaydet**'e bas. Telefon ve TV aynı Wi-Fi ağında olmalı. Kaydedince ekran kendiliğinden ilerler.
5. **Çeviri yeri:** *En altta*, *Üstte* ya da *Yerine*.
6. **Hazır:** **Çeviriyi başlat**'a bas.

Sihirbazı istediğin zaman menüden yeniden açabilirsin.

## Kumanda

| Tuş | İşlev |
|---|---|
| **OK** / Yeşil | Menüyü aç/kapat (yer, HDMI, çeviri dili, anahtar, arayüz dili, sihirbaz, çıkış) |
| ◀ ▶ ▲ ▼ | Menüde ve sihirbazda gezin / değiştir |
| **Sarı** | Çeviri yerini değiştir |
| **Mavi** | Gemini anahtarı ekranını aç |
| **1–4** | HDMI girişini değiştir |
| **Geri** | Sihirbazda önceki adım, menüde kapat, oyun ekranında çıkış |

## Sorun giderme

- **Ekranda "Gemini kredisi bitmiş" (HTTP 402):** Anahtarın bağlı olduğu projenin kredisi bitmiş. aistudio.google.com'da yeni bir proje için anahtar oluştur, Mavi tuşla gir.
- **"Anahtar kabul edilmedi" (400/401/403):** Anahtar yanlış ya da iptal edilmiş. Mavi tuşla yeniden gir.
- **"İstek sınırına ulaşıldı" (429):** Ücretsiz katman sınırı doldu; biraz bekle ya da başka bir anahtar kullan.
- **"Bu TV ekran görüntüsü vermiyor":** TV modelin desteklenmiyor olabilir. Model ve webOS sürümünle birlikte bir issue aç.
- **Altyazı çıkmıyor:** Oyunda İngilizce altyazının açık olduğundan ve doğru HDMI girişinin seçildiğinden emin ol.
- **Hata ayıklama:** TV'ye SSH ile bağlanıp `tail -f /tmp/translateos.log` ile servis günlüğünü izleyebilirsin.

## Gizlilik

Yalnızca altyazı bölgesinin küçük bir ekran görüntüsü, senin Gemini anahtarınla doğrudan Google'a gönderilir. TranslateOS başka bir sunucuya veri göndermez; ortak sunucu varsayılan olarak kapalıdır. Anahtar TV'de saklanır.
