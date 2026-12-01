# Contributing to tos-subs

🇬🇧 English · 🇹🇷 [Türkçe](CONTRIBUTING.tr.md)

Thanks for helping improve tos-subs!

## Ways to contribute

- **TV testing:** try tos-subs on your own LG TV and share the result, with your model and webOS version, in an issue.
- **Game testing:** try it with a subtitled game and tell us what works and what doesn't.
- **Translation quality:** report wrong or odd translations with a screenshot and the target language.
- **Interface translations:** add or improve a language in `app/i18n.js` (copy a block, translate the values; missing keys fall back to English). The phone setup page strings live in `PHONE_I18N` in `service/index.js`.
- **Code:** bug fixes, speed improvements, new features.

## Code contributions

1. Fork the repo and create a branch: `git checkout -b feature/short-description`
2. Make your change. Test it on a TV if you can.
3. Describe what you did and why in the commit message.
4. Open a pull request explaining what changed and how you tested it.

## Rules

- **Never commit secrets.** API keys, TV pairing keys, IP addresses and personal data must not be committed. `local/`, `service/config.local.json` and `tv-app/debug-config.js` are git-ignored; keep it that way.
- **Language.** New code comments and UI strings should be in English (UI strings go through `app/i18n.js`). Older comments may still be Turkish.
- **Keep the service Node 8.12 compatible** (no `??`, `?.`, `\p{…}`, optional `catch` binding, object spread…). `npm run check` (also run by `tools/build-release.sh` and CI) parses the code as ES2017 and checks app/service identity, translations and language lists.
- **Stability first.** Test any change that could blank or freeze the game picture on a real TV.

## License

Every contribution is released under the project's license, [AGPL-3.0](LICENSE).
