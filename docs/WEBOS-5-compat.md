# webOS 5.x (5.6.2) compatibility notes

🇬🇧 English · 🇹🇷 [Türkçe](WEBOS-5-uyumluluk.md)

This source targets LG webOS 5.x: **Node.js 8.12** for the service and **Chromium 68** for the app.

## Changes

- The `@jsquash/jpeg` ESM / dynamic-import path was removed; the pure-JavaScript decoder `jpeg-js` is used so nothing fails to parse on Node.js 8.12.
- `ws` was pinned to the 7.x series, which supports Node.js 8.
- `new URL(...)` goes through `require('url').URL` (no global `URL` in Node.js 8).
- The SSAP `executeOneShot` request now sends explicit `width` / `height` (960×540 first, then 1920×1080); older capture services need the size.
- If SSAP fails, the `com.webos.service.capture` and `com.webos.service.tv.capture` Luna endpoints are tried and the captured JPEG is read from the local file.
- The subtitle validation regex used `\p{Script=Latin}` (Node 10+); it is now built from explicit ranges. On Node 8.12 that regex literal was a syntax error that prevented the service from loading.
- Output validation is now per target language (`CLEAN_BASE` + `SCRIPT_RANGES` in `service/index.js`), also without `\p{…}`.
- Chromium 68 has no flexbox `gap`: the UI uses margins.
- The IPK build script installs the service dependencies before packaging and leaves out host-architecture native add-ons.
- The shared server (`sharedServer`) is off by default. To enable it, put `"sharedServer": "https://..."` in `service/config.local.json`. It is only used for Turkish.
- The service log is also written to `/tmp/tos-subs.log` (webOS 5 has no `journalctl` history).

## Multi-language (v0.5.0)

- The JSON exchanged with Gemini uses neutral keys: `spk`, `lang` (detected source language), `src` (original text), `out` (translation). Older `en`/`tr` keys are still accepted when reading.
- Memory files are per target language: Turkish keeps `memory.json` / `fp.json`; other languages use `memory.<code>.json` / `fp.<code>.json`.
- The Turkish-specific tone examples, TDK spelling rule and profanity sanity check only apply when the target language is Turkish.
- The English-looking-text heuristic is only applied when Gemini reports the source language as English.

## Identity change (v0.6.0)

- App ID `com.translateos.app` → `com.tossubs.app`, service ID `com.translateos.app.service` → `com.tossubs.app.service`. webOS treats a new ID as a different app, so both can be installed side by side.
- On first start the new service copies `settings.json`, `memory*.json`, `fp*.json` and `shared.json` from the sibling directory of the old service, plus the old memory files under `/media/developer/temp` and `/tmp` and the SSAP pairing key. Old files are never modified. See [MIGRATION.md](MIGRATION.md).
- Runtime file names changed: log `/tmp/tos-subs.log`, capture `/tmp/tos-subs-capture.jpg`, fallback memory `tos-subs-memory*.json`, keep-alive activity `tos-subs-keepalive`.
- `node tools/check.js` (run by `tools/build-release.sh`) verifies that app ID, service ID, `services.json`, `service/package.json`, `app/app.js` and the version numbers agree, that no old-name leftovers exist outside the migration code, that the code parses as ES2017 (Node 8.12), that all UI languages have the same keys, and that the app and service language lists match.

## Performance and resilience (v0.7.0)

- `service/perf.js` holds the metrics, the retry backoff and the cache caps as plain ES2017 so they can be tested without a TV (`npm test`).
- `tools/test.js` loads `service/index.js` with stubbed `webos-service`, `ws` and `jpeg-js` and checks the perf endpoint, housekeeping, watchdog detection and that the wiring is still in place.
- `captureWorker(delay, gen)` and `loop()` carry a generation number (`loopGen`); the pipeline watchdog bumps it to retire old workers instead of killing the whole service.
