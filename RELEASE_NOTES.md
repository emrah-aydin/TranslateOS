## tos-subs v0.6.0 — new identity

**File:** `com.tossubs.app_0.6.0_all.ipk` (keyless package, no personal files; SHA-256 in `SHA256SUMS.txt`)

```bash
ares-install --device tv com.tossubs.app_0.6.0_all.ipk
ares-launch  --device tv com.tossubs.app
```

### New
- **New app identity:** `com.tossubs.app` (service `com.tossubs.app.service`), new name, vendor, logo and icons. Nothing in the packaged app is called TranslateOS any more, except the attribution the AGPL requires.
- **Automatic migration:** on first launch the app imports your settings from an existing TranslateOS install (Gemini key, target language, subtitle position, translation memory, TV pairing) and skips the setup wizard. The old files are not modified. See `docs/MIGRATION.md`.
- Runtime files renamed: log `/tmp/tos-subs.log`, capture `/tmp/tos-subs-capture.jpg`.
- `npm run check` / `tools/check.js`: identity & version consistency, Node 8 (ES2017) syntax, UI translation keys, language lists. `tools/build-release.sh` runs it and writes `SHA256SUMS.txt` next to the `.ipk`.
- GitHub Actions: build + checks on every push, release with `.ipk` and checksum on tags (`v*`).
- Repository cleanup: removed the Android/desktop installer code and `install.sh` inherited from the original project, `.vscode`, and the stale checksum file; added `CHANGELOG.md`.

### Upgrading
The new app installs next to the old one. After the first launch you can remove the old one:
```bash
ares-install --device tv --remove com.translateos.app
```

### Notes
Tested on LG 50UN73006LA (webOS 5.6.2) and LG 55QNED7EB3C (webOS 26). The migration was tested with a simulated old install; if your old install lives in a different location, copy `settings.json` manually (see `docs/MIGRATION.md`).
