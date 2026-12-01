# Changelog

All notable changes to tos-subs. tos-subs is derived from TranslateOS by Emrah AYDIN (AGPL-3.0); entries up to 0.3.x describe the upstream project.

## 0.6.0 — New identity
- New app identity `com.tossubs.app` / `com.tossubs.app.service`, new name, vendor, logo and icons.
- Automatic migration of settings, translation memory and TV pairing from an existing TranslateOS install (`docs/MIGRATION.md`).
- Runtime files renamed (`/tmp/tos-subs.log`, `/tmp/tos-subs-capture.jpg`, `tos-subs-memory*.json`).
- `tools/check.js` / `npm run check`: identity, version, ES2017 syntax, translation keys and language lists; `build-release.sh` runs it and writes `SHA256SUMS.txt`.
- GitHub Actions: build and checks on push, release with `.ipk` on `v*` tags.
- Removed the inherited Android/desktop installers, `install.sh`, `.vscode` and the stale checksum file.

## 0.5.0 — Any language, any language
- Target language selection (24 languages), automatic source-language detection.
- Interface in 7 languages following the TV, right-to-left display for Arabic, Persian and Hebrew.
- Setup wizard with a language step; per-language translation memory.
- English README and docs, Turkish versions kept.

## 0.4.0 — Clean end-user app
- Step-by-step setup wizard and button menu driven by the remote.
- Clear error messages (credit used up, invalid key, rate limit).
- Promotion/social items and the telemetry/shared-server default removed; the app works with your own Gemini key.

## 0.3.24 — webOS 5.x (5.6.2) compatibility
- Node.js 8.12 / Chromium 68 fixes (`jpeg-js`, `ws@7`, `url.URL`, flex-gap fallback, regex without `\p{…}`).
- SSAP screen capture with explicit size and Luna fallbacks; service log in `/tmp`.
