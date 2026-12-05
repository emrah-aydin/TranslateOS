<p align="center"><img src="docs/img/tos-subs-logo.png" width="128" alt="tos-subs logo"></p>

# tos-subs

🇬🇧 English · 🇹🇷 [Türkçe](README.tr.md)

**Real-time game subtitle translation on your LG webOS TV.** 

tos-subs reads the subtitles from the screen of whatever is connected over HDMI (PS5, Xbox, PC…), detects their language automatically, translates them into the language you pick and draws the translation over the picture. No PC, camera or capture card needed — everything runs on the TV itself.


> ⚠️ **Prepared for webOS versions between 4 – 25  and not yet widely tested.** If you try it on your device, please share your result as an [issue](../../issues).

## Features

- 🌍 **Any language to any language:** the subtitle language is detected automatically; translate into any of **24 languages** — Turkish, English, Spanish, French, German, Italian, Portuguese, Dutch, Polish, Romanian, Indonesian, Vietnamese, Russian, Ukrainian, Greek, Arabic, Persian, Hebrew, Hindi, Thai, Japanese, Korean, Chinese (Simplified / Traditional)
- 🗣️ **Interface in 7 languages**, following your TV's language: English, Turkish, Spanish, German, French, Portuguese, Russian. Arabic, Hebrew and Persian translations are shown right-to-left
- 🧭 **Step-by-step setup wizard** driven by the remote's arrow keys: language, HDMI input, Gemini key, subtitle position
- 🎮 Translation can appear below, above or over the original subtitle
- 🧠 Uses Google Gemini: one request both reads and translates the subtitle strip
- 💾 Translated sentences are remembered on the TV (separately per language), so a repeated line always gets the same translation
- 🎭 Speaker names are kept when the game shows them
- 📺 On-screen menu: position, HDMI input, target language, Gemini key, interface language, wizard, exit
- 💬 Clear error messages (credit used up, invalid key, rate limit…) and smart retry pauses instead of hammering the API
- 📊 **Diagnostics screen** (menu): delay, requests, cache share, memory, auto-restarts — all local ([docs/PERFORMANCE.md](docs/PERFORMANCE.md))
- 🔒 No telemetry and no third-party server: only a small image of the subtitle area goes to Google, **with your own API key**

## Install

Full guide: **[docs/INSTALL.md](docs/INSTALL.md)**

In short:
1. Get a free **Gemini API key** at [aistudio.google.com/apikey](https://aistudio.google.com/apikey).
2. Turn on **Developer Mode** and **Key Server** on the TV.
3. Download the `.ipk` from [Releases](../../releases/latest) and install it:
   ```bash
   npm install -g @webos-tools/cli
   ares-setup-device --add tv --info "{'host':'TV_IP_ADDRESS','port':'9922','username':'prisoner'}"
   ares-novacom --device tv --getkey
   ares-install --device tv com.tossubs.app_0.6.0_all.ipk
   ares-launch  --device tv com.tossubs.app
   ```
4. Follow the wizard on the TV: pick the language to translate into, pick the HDMI input, scan the QR code with your phone to enter the key.

### Upgrading from TranslateOS (≤ 0.5.x)

From 0.6.0 the app has a new identity (`com.tossubs.app`), so it installs **next to** the old `com.translateos.app` instead of replacing it. On first launch it **imports your settings automatically** (Gemini key, languages, subtitle position, translation memory, TV pairing), so you don't set anything up again. Then you can remove the old app. Details: [docs/MIGRATION.md](docs/MIGRATION.md).

## Remote control

| Key | Action |
|---|---|
| **OK** / Green | Menu |
| ◀ ▶ ▲ ▼ | Navigate / change |
| **Yellow** | Cycle subtitle position |
| **Blue** | Gemini key |
| **1–4** | HDMI input |
| **Back** | Previous step / close menu / exit |

## Build the .ipk from source

On a machine with Node.js 14–16 and the webOS CLI:

```bash
git clone https://github.com/tolgakurtuluss/tos-subs.git
cd <repo-name>
npm install
sh tools/build-release.sh        # keyless package → dist/release/*.ipk
```

The script leaves personal/dev files out of the package and aborts if an API key is found inside. The service runs on **Node.js 8.12**, so don't add modern syntax (`??`, `?.`, `\p{…}`, `catch {}`…) to the service code. webOS 5 notes: [docs/WEBOS-5-compat.md](docs/WEBOS-5-compat.md).

Run the checks and tests with `npm run check` and `npm test`. Debugging: the service log is at `/tmp/tos-subs.log` on the TV. Changes per release: [CHANGELOG.md](CHANGELOG.md).

## Supported TVs

| TV | webOS | Status |
|---|---|---|
| LG 55QNED7EB3C | webOS 26 (11.2.0) | ✅ Working |
| LG 50UN73006LA | webOS 5 (5.6.2) | ✅ Working |
| Other LG webOS TVs | 4.x – 25 | 🟡 Targeted, awaiting test reports |

[Report your TV here](../../issues/new?template=tv-compatibility.yml).

## Notes on languages

- Quality depends on Gemini. Source and target can be any of the supported languages; if a subtitle is already in the target language it is left alone.
- The TV must have fonts for the target script. LG TVs include fonts for most scripts, but if a script shows as empty boxes, please open an issue with your model.
- Profanity is translated with the same strength as in the original (nothing is censored or added).

## Contributing

[Open an issue](../../issues) for bugs and ideas; see [CONTRIBUTING.md](CONTRIBUTING.md) for code. **To add an interface language**, translate one block in `app/i18n.js`.

## License

[GNU AGPL v3.0](LICENSE). This project is a modified version of TranslateOS by Emrah AYDIN (Copyright © 2026), released under AGPL-3.0; the copyright notice is kept as the license requires. Anyone who distributes a modified version or offers it as a service must publish its source under the same license.

Third party: [jpeg-js](https://github.com/jpeg-js/jpeg-js) (BSD-3-Clause), [ws](https://github.com/websockets/ws) (MIT), [aiowebostv](https://github.com/home-assistant-libs/aiowebostv) (Apache-2.0, pairing notice), Google Gemini API.

tos-subs is an independent project and is not affiliated with Rockstar Games, Take-Two, Sony Interactive Entertainment or LG Electronics. All trademarks belong to their respective owners.
