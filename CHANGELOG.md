# Changelog

All notable changes to tos-subs. tos-subs is derived from TranslateOS by Emrah AYDIN (AGPL-3.0); entries up to 0.3.x describe the upstream project.

## 0.7.0 — Performance and resilience
- **Diagnostics screen** (menu › Diagnostics): end-to-end delay (avg / p95), Gemini time, requests, share answered without Gemini, frames skipped, capture/analysis time, memory (now / peak), uptime, auto-restarts, last error. All local.
- **Retry backoff:** exponential pause (1 → 20 s) for timeouts/network/5xx, 15 s for rate limits, 60 s for key/credit errors (reset when a new key is saved). Previously only HTTP 429 paused requests, so a depleted credit or lost network re-sent a request on every new frame.
- **Bounded memory:** caps for saved sentences (30 000), image cache (300 / 15 min) and per-request bookkeeping that used to grow forever; shedding above 200 MB.
- **Pipeline watchdog:** restarts capture and the main loop if it makes no progress for 30 s; the old worker-thread watchdog stays.
- `in-flight` counter can no longer go negative after a restart.
- New `service/perf.js` (metrics, backoff, caps) with `npm test` (76 checks, no TV needed); CI and `build-release.sh` run it. `docs/PERFORMANCE.md` explains the pipeline and the numbers.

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
