# Performance notes

🇬🇧 English · 🇹🇷 [Türkçe özet aşağıda](#türkçe-özet)

tos-subs reads the subtitle strip from the HDMI picture, decides whether it needs a translation, and only then asks Gemini. This page explains what happens to a frame, what the **Diagnostics** screen (menu › *Diagnostics*) measures, and the safety nets added in 0.7.0. All numbers stay on the TV; nothing is sent anywhere.

## What happens to a frame

| Stage | What it does | Counter / metric |
|---|---|---|
| **Capture** | Two capture workers take 960×540 JPEG screenshots from the TV (SSAP, with Luna fallbacks). The newest frame wins. | `captureMs`, `frames`, "Last frame" |
| **Decode + analysis** | `jpeg-js` decodes the frame; the subtitle area is turned into a small "signature" (position and shape of thin white text). | `decodeMs`, `sigMs` |
| **No text** | No subtitle-like text in the area → nothing to do. | `framesEmpty` |
| **Unchanged** | Same text as the last request → skipped. This is the frame differencing that saves most requests. | `framesUnchanged` |
| **Debounce** | A subtitle fades in; while a request for the same text is in flight a second one is not sent. | `debounced` |
| **Caches** | Same image seen before (15 min) → same answer; text *shape* known → sentence from the shape memory; sentence known → saved translation. All avoid Gemini. | `sigHits`, `fpHits`, `memHits` |
| **Gemini** | Streaming request (a second one is hedged in if the first is slow). At most 3 in flight. | `requests`, `geminiMs`, `e2eMs`, `newTr` |
| **Display** | Replies are matched to request numbers: an older reply never replaces a newer one, out-of-order replies are stacked. | `staleDropped` |

**Delay** on the Diagnostics screen is end-to-end: from the moment the subtitle was seen until the translation is on screen (average / 95th percentile of the last 60 translations). *Answered without Gemini* is the share of translations served by the caches. *Frames skipped* is the share of analysed frames that never needed a request.

## Safety nets (0.7.0)

**Retry pause (backoff).** Before 0.7.0 only HTTP 429 paused requests; any other failure retried on every new frame. Now:

| Failure | Pause |
|---|---|
| Timeout, network error, HTTP 5xx | 1 s, 2 s, 4 s … up to 20 s (±20 % jitter), reset by the next success |
| HTTP 429 (rate limit) | 15 s (or the server's retry hint, max 60 s) |
| HTTP 401 / 402 / 403, or "API key not valid" | 60 s: retrying will not help; a new key resets it immediately |
| Other HTTP 400 | 5 s |

During a pause the Diagnostics screen shows the reason and the remaining seconds; the on-screen error message is unchanged.

**Bounded memory.** A housekeeping pass runs every 10 s:

| Structure | Limit |
|---|---|
| Saved sentences (`memory*.json`) | 30 000 entries, oldest dropped first (`memoryMax` in `config.local.json`) |
| Shape memory | 5 000 entries |
| Image cache | 300 entries and 15 minutes |
| Per-request flags, "recently shown" map | pruned after 100 requests / 60 s (they used to grow forever) |
| Whole service | if RSS exceeds 200 MB (`memShedMB`) the image caches are reduced; "Memory (now / peak)" shows the real numbers |

**Pipeline watchdog.** The older worker-thread watchdog kills the service if its event loop freezes for 25 s. The new one catches *logical* stalls: if the main loop makes no progress for 30 s while running, capture workers and the loop are restarted (a generation number makes the old ones exit) and "Auto-restarts" increases. Stopping the app never triggers it.

The service log (`/tmp/tos-subs.log` on the TV) gets a `perf:` summary line once a minute and a `backoff:` / `WATCHDOG:` line when those fire.

## Measuring on your TV

1. Play for a few minutes, open the menu › *Diagnostics*.
2. Healthy numbers on a webOS 5 TV: *Capture* a few hundred ms (the TV spends ~0.3 s per screenshot), *Delay* around 1–2 s for new lines and near zero for repeats, *Frames skipped* high (often > 80 %), *Memory* stable between visits.
3. If *Memory (peak)* keeps climbing between sessions or *Auto-restarts* is not 0, please open an issue with the `perf:` lines from `/tmp/tos-subs.log`.

## Türkçe özet

Menü › *Tanılama* ekranı yerel ölçümleri gösterir (hiçbir şey dışarı gönderilmez): uçtan uca gecikme (ort. / p95), Gemini süresi, istek sayısı, Gemini'siz yanıtlanan çeviri payı, elenen kare payı, yakalama/analiz süreleri, bellek (şimdi / tepe), çalışma süresi, otomatik yeniden başlatma sayısı ve son hata.

0.7.0 ile gelenler: (1) **Geri çekilme:** zaman aşımı/ağ/5xx hatalarında 1→20 sn üstel bekleme, 429'da 15 sn, anahtar/kredi hatalarında (401/402/403) 60 sn; yeni anahtar girilince hemen sıfırlanır. (2) **Sınırlı bellek:** kayıtlı cümle 30 000, şekil 5 000, görüntü önbelleği 300 giriş / 15 dk; istek bayrakları ve "son gösterilen" kayıtları temizlenir; bellek 200 MB'ı aşarsa önbellekler küçülür. (3) **Boru hattı bekçisi:** ana döngü 30 sn ilerlemezse yakalama ve döngü yeniden başlatılır. Günlükte (`/tmp/tos-subs.log`) dakikada bir `perf:` özeti görünür.
