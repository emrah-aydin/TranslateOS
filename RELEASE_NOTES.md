## tos-subs v0.5.0 — any language, any language

**File:** `com.translateos.app_0.5.0_all.ipk` (keyless package, no personal files)

```bash
ares-install --device tv com.translateos.app_0.5.0_all.ipk
ares-launch  --device tv com.translateos.app
```

### New
- **Choose the language to translate into** (24 languages). The subtitle language is detected automatically, so any language works as the source.
- **Interface in 7 languages** (English, Türkçe, Español, Deutsch, Français, Português, Русский), following the TV's language; changeable in the menu.
- New **language step** in the setup wizard (6 steps) and a **"Translate into"** entry in the menu.
- **Right-to-left** display for Arabic, Persian and Hebrew translations.
- Translation memory is kept **separately per target language**; existing Turkish memory (`memory.json`) keeps working.
- Phone key page follows the phone's browser language (7 languages).
- English README and docs; Turkish versions kept (`*.tr.md`, `docs/KURULUM.md`).

### Unchanged behaviour
Turkish target keeps its tuned rules (tone examples, TDK spelling). Upgrading from 0.4.x keeps Turkish as the target until you change it.

### Notes
Not yet tested beyond LG webOS 5.6.2. Non-Latin scripts need a font on the TV; please report boxes instead of letters.
