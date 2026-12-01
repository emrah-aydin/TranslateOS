# Migrating from TranslateOS (≤ 0.5.x) to tos-subs 0.6.0

🇬🇧 English · 🇹🇷 [Türkçe bölüm aşağıda](#türkçe)

tos-subs 0.6.0 has a new app identity, `com.tossubs.app` (service `com.tossubs.app.service`). For webOS this is a **different app**, so it installs next to an existing `com.translateos.app` instead of updating it. Both can stay installed; just don't run both at the same time.

## What is imported automatically

On first launch the new service looks for the old service folder next to its own (`.../services/com.translateos.app.service/`) and **copies** (never moves or modifies):

| What | Files |
|---|---|
| Settings: Gemini key, target language, subtitle position | `settings.json` |
| Translation memory (per language) and subtitle fingerprints | `memory.json`, `memory.<lang>.json`, `fp*.json`, `shared.json` |
| Fallback memory files (used when the service folder is read-only) | `/media/developer/temp/translateos-*.json`, `/tmp/translateos-*.json` → `tos-subs-*.json` |
| TV pairing key (so the TV does not ask for permission again) | `/tmp/translateos_app_client_key` |

If settings were found, the app skips the setup wizard and shows "Settings imported from your previous TranslateOS install". Import only runs when the new service has no `settings.json` yet, so it never overwrites anything and runs once.

The interface language and the "wizard done" flag live in the app's browser storage, which is separate per app, so the interface language falls back to your TV's language.

## Step by step

1. Install the new package: `ares-install --device tv com.tossubs.app_0.6.0_all.ipk`
2. Launch `tos-subs` once from the TV (or `ares-launch --device tv com.tossubs.app`). It imports your settings.
3. Check that translation works.
4. Remove the old app: `ares-install --device tv --remove com.translateos.app`

## If nothing was imported

The old service folder may be somewhere else (for example on a rooted TV). Copy the files by hand over SSH:

```sh
OLD=$(find / -type d -name com.translateos.app.service 2>/dev/null | head -1)
NEW=$(find / -type d -name com.tossubs.app.service 2>/dev/null | head -1)
cp "$OLD"/settings.json "$OLD"/memory*.json "$OLD"/fp*.json "$NEW"/ 2>/dev/null
```

Then reopen tos-subs. Or simply enter the Gemini key again with the Blue button; the translation memory is rebuilt as you play.

## What changed on the TV

| | Before | Now |
|---|---|---|
| App ID | `com.translateos.app` | `com.tossubs.app` |
| Service ID | `com.translateos.app.service` | `com.tossubs.app.service` |
| Log | `/tmp/translateos.log` | `/tmp/tos-subs.log` |
| IPK | `com.translateos.app_<version>_all.ipk` | `com.tossubs.app_<version>_all.ipk` |

---

## Türkçe

tos-subs 0.6.0'ın yeni bir uygulama kimliği var: `com.tossubs.app`. webOS bunu **ayrı bir uygulama** sayar; yani mevcut `com.translateos.app`'in yerine geçmez, yanına kurulur. İkisi birlikte kurulu kalabilir, yalnızca aynı anda çalıştırma.

**Otomatik aktarılanlar:** ayarlar (Gemini anahtarı, hedef dil, altyazı yeri), çeviri hafızası, parmak izi dosyaları ve TV eşleşme anahtarı. Dosyalar **kopyalanır**, eskiler değiştirilmez. Aktarım yalnızca yeni serviste henüz `settings.json` yokken, tek sefer çalışır; ayar bulunursa kurulum sihirbazı atlanır.

**Adımlar:**
1. `ares-install --device tv com.tossubs.app_0.6.0_all.ipk`
2. TV'den tos-subs'ı bir kez aç (ayarlar aktarılır) ve çevirinin çalıştığını kontrol et.
3. Eski uygulamayı kaldır: `ares-install --device tv --remove com.translateos.app`

Hiçbir şey aktarılmadıysa (eski klasör başka yerdeyse) yukarıdaki SSH komutlarıyla `settings.json` ve hafıza dosyalarını elle kopyala ya da Mavi tuşla anahtarı yeniden gir.
