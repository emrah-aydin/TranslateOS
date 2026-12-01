# Installation guide

🇬🇧 English · 🇹🇷 [Türkçe](KURULUM.md)

TranslateOS is installed on an LG webOS TV as an `.ipk` package. You do this once (~10 minutes). Afterwards everything (language, HDMI input, Gemini key, subtitle position) is set up with a step-by-step wizard on the TV screen.

## 1. Gemini key (free)

Translation uses Google Gemini and needs your own key.

1. Sign in with your Google account at [aistudio.google.com/apikey](https://aistudio.google.com/apikey).
2. Click **Create API key** and keep the key somewhere safe. (A project without billing, i.e. the free tier, is enough.)

You don't need to type the key on a computer: the wizard shows a QR code on the TV and you paste the key from your phone.

## 2. Developer Mode on the TV

1. Install the **Developer Mode** app from the LG Content Store and sign in with a (free) LG developer account.
2. Turn **Dev Mode Status** **On**; the TV restarts.
3. Open the app again and turn **Key Server** **On**.
4. Note the **IP address** and **Passphrase** shown on screen.

Developer Mode expires after a while. TranslateOS checks this on every launch and extends it automatically when it is running low.

## 3. Install the `.ipk`

You need [Node.js](https://nodejs.org) (14–16 recommended) on your computer.

```bash
npm install -g @webos-tools/cli

ares-setup-device --add tv --info "{'host':'TV_IP_ADDRESS','port':'9922','username':'prisoner'}"
ares-novacom --device tv --getkey        # asks for the passphrase

ares-install --device tv com.translateos.app_0.5.0_all.ipk
ares-launch  --device tv com.translateos.app
```

You can also use [webOS Dev Manager](https://github.com/webosbrew/dev-manager-desktop): add the TV and drag & drop the `.ipk`.

## 4. The setup wizard on the TV

On first launch TranslateOS asks 6 things. Move with the remote's **arrow keys** and select with **OK**:

1. **Welcome**
2. **Language:** which language to translate into. Your TV's language is preselected; the subtitle language is detected automatically.
3. **HDMI input:** pick the input your console is plugged into (or *Find automatically*). If you can see the game behind the window, it's right.
4. **Gemini key:** scan the QR code with your phone, paste the key on the page that opens and tap **Save to TV**. Phone and TV must be on the same Wi-Fi network. The screen moves on by itself once saved.
5. **Subtitle position:** *Bottom*, *Above* or *Over it*.
6. **Ready:** press **Start translating**.

You can reopen the wizard (or only the language / key step) from the menu at any time.

## Remote control

| Key | Action |
|---|---|
| **OK** / Green | Open/close the menu (position, HDMI, target language, key, interface language, wizard, exit) |
| ◀ ▶ ▲ ▼ | Navigate / change in menu and wizard |
| **Yellow** | Cycle subtitle position |
| **Blue** | Open the Gemini key screen |
| **1–4** | Switch HDMI input |
| **Back** | Previous step in the wizard, close the menu, or exit from the game screen |

## Troubleshooting

- **"Your Gemini credit is used up" (HTTP 402):** the project behind your key has no credit left. Create a key in a new project at aistudio.google.com and enter it with the Blue button.
- **"The Gemini key was rejected" (400/401/403):** the key is wrong or revoked. Enter it again with the Blue button.
- **"Rate limit reached" (429):** the free-tier limit is used up; wait a bit or use another key.
- **"This TV does not provide screen captures":** your TV model may not be supported. Open an issue with your model and webOS version.
- **No subtitles appear:** make sure subtitles are turned on in the game and the right HDMI input is selected.
- **Wrong or odd translations:** check that the right target language is selected in the menu.
- **Boxes instead of letters for the target language:** the TV lacks a font for that script; please open an issue.
- **Debugging:** SSH into the TV and run `tail -f /tmp/translateos.log` to follow the service log.

## Privacy

Only a small screenshot of the subtitle area is sent, directly to Google with your own Gemini key. TranslateOS sends nothing to any other server; the shared server is off by default. The key is stored on the TV.
