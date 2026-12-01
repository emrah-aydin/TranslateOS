# tos-subs'a katkıda bulunma

🇬🇧 [English](CONTRIBUTING.md) · 🇹🇷 Türkçe

tos-subs'u geliştirmek istediğin için teşekkürler!

## Nasıl katkı verebilirsin?

- **TV testi:** tos-subs'u kendi LG TV'nde dene. Model ve webOS sürümüyle birlikte sonucu bir issue'da paylaş.
- **Oyun testi:** Altyazılı bir oyunda dene. Neyin iyi, neyin kötü çalıştığını yaz.
- **Çeviri kalitesi:** Yanlış veya garip çevirileri ekran görüntüsü ve hedef dille bildir.
- **Arayüz çevirileri:** `app/i18n.js` dosyasında bir dil ekle ya da düzelt (bir bloğu kopyalayıp değerleri çevir; eksik anahtarlar İngilizceye düşer). Telefondaki kurulum sayfasının metinleri `service/index.js` içindeki `PHONE_I18N`'dedir.
- **Kod:** Hata düzeltmeleri, hız iyileştirmeleri ve yeni özellikler.

## Kod katkısı

1. Repoyu fork'la ve yeni bir dal aç: `git checkout -b ozellik/kisa-aciklama`
2. Değişikliğini yap. Mümkünse TV'de dene.
3. Commit mesajında ne yaptığını ve nedenini kısaca yaz.
4. Pull request aç; ne değiştiğini ve nasıl test ettiğini anlat.

## Kurallar

- **Gizli bilgi gönderme.** API anahtarı, TV eşleşme anahtarı, IP adresi ve kişisel bilgi commit'e girmez. `local/`, `service/config.local.json` ve `tv-app/debug-config.js` git dışındadır; öyle kalsın.
- **Dil.** Yeni kod yorumları ve arayüz metinleri İngilizce olsun (arayüz metinleri `app/i18n.js` üzerinden). Eski yorumlar Türkçe kalabilir.
- **Servisi Node 8.12 uyumlu tut** (`??`, `?.`, `\p{…}`, isteğe bağlı `catch` bağlama, nesne yayılımı yok). `npm run check` (build betiği ve CI de çalıştırır) kodu ES2017 olarak ayrıştırır; kimlik, çeviri ve dil listelerini denetler.
- **Stabilite önce gelir.** Oyun görüntüsünün kararmasına ya da donmasına yol açabilecek değişiklikleri TV'de mutlaka dene.

## Lisans

Gönderdiğin her katkı, projenin lisansı olan [AGPL-3.0](LICENSE) altında yayınlanır.
