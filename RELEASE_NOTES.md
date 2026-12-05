## tos-subs v0.7.0 — performance and resilience

**File:** `com.tossubs.app_0.7.0_all.ipk` (keyless package, no personal files; SHA-256 in `SHA256SUMS.txt`)

```bash
ares-install --device tv com.tossubs.app_0.7.0_all.ipk
ares-launch  --device tv com.tossubs.app
```

Upgrading from 0.6.x needs nothing special: same app ID, settings stay.

### New
- **Diagnostics screen** (menu › Diagnostics): delay (avg / p95), Gemini time, requests, share answered without Gemini, frames skipped, capture/analysis time, memory (now / peak), uptime, auto-restarts, last error.
- **Smart retry pauses:** exponential for network trouble, 15 s for rate limits, 60 s for key/credit errors (no more one request per frame when credit is used up or the network is down).
- **Bounded memory:** caps for saved sentences and caches; per-request bookkeeping no longer grows during long sessions; cache shedding above 200 MB.
- **Pipeline watchdog:** restarts capture and the main loop if it stalls for 30 s.
- `npm test` (76 checks, no TV needed) runs in CI and in the build script; `docs/PERFORMANCE.md` explains the pipeline and the numbers.

### Notes
The Diagnostics numbers are measured on your TV; please share them (or the `perf:` lines in `/tmp/tos-subs.log`) in an issue if something looks off. Frame comparison, caches and stale-reply protection already existed; 0.7.0 makes them measurable and adds the safety nets above.
