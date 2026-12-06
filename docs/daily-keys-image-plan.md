# 📸 Daily Verified Keys Image — Implementation Plan (Part 2 of growth loop)

Status: **planned, not implemented**.
Goal: a daily-rotating share image ("Today's top verified Nusuk keys") that pilgrims forward in WhatsApp groups/status, carrying **6 codes + site URL + QR**, driving daily return visits.

---

## 1. Product decisions (already agreed)

| Decision | Value | Rationale |
| --- | --- | --- |
| Codes per card | **6** (5–7 max) | Readable after WhatsApp recompression; more becomes illegible |
| Selection | Top 6 by existing status score (`keyStatus.ts`), then copies; deterministic date seed over a larger verified pool | Rotates daily without manual curation; only `verified` / `likely` keys |
| Wording | **"Today's top verified keys"** — never "new keys" | Honesty: rotation ≠ newness; avoids trust loss when users see repeats |
| Date | Large stamp, Europe/Makkah day boundary (UTC+3) | One canonical "today" for all pilgrims |
| Languages | Ship **EN + ID** first; add BN, AR later | ID is the largest audience; EN is the default |
| Image size | 1080×1350 (4:5) | Legible in status, groups, and chat thumbnails |
| Sharing model | Share as an **image file**, not as the link preview | WhatsApp caches link previews for days; a "dynamic OG" is a trap |
| Link target | QR → `/today` → 302 to locale route (records scans), or directly `/<lang>` | Enables scan analytics |

## 2. Visual spec

- Background: same zinc `#09090b` + emerald/gold accents as the site.
- Header: **"Today's verified Nusuk keys"** in the locale language, date stamp under it (e.g. `7 Dec 2026 · Makkah`).
- 6 codes in a 2×3 grid or single column: monospace, **≥ 44 px** at 1080 width, high contrast (white on zinc-800 cards), code prefix `NG-` de-emphasized in emerald.
- Footer row: site URL (`keys-nusuk.vercel.app/id`) + QR (≈ 220 px, white quiet zone).
- Optional small line: "Scan for today's live list — keys change daily".
- No promises like "unlimited keys"; no medical/religious claims.

## 3. Technical design

### Route

`GET /share/today/[lang].png` — `next/og` `ImageResponse` (built into Next 16, no extra image deps).

- `export const runtime = "nodejs"` (Supabase service client is Node-only).
- Deterministic selection seeded by the Makkah date string (`YYYY-MM-DD`), so every request on the same day returns identical keys; **no storage writes**.
- Cache: `Cache-Control: public, s-maxage=<seconds until next UTC+3 midnight>, stale-while-revalidate=3600`.
- QR: add `qrcode` package (small, no native deps) → `toDataURL()` → `<img src>` inside the ImageResponse.
- Fetch codes server-side through the same pagination logic as `/api/keys?tab=verified` (or a small dedicated query); never trust client input; codes are already format-checked.
- Fonts: reuse the self-hosted font files (`/public/fonts` + next/font outputs) inside ImageResponse for a consistent look.

### Share UX

- Add a **"Share today's keys"** button (Hero or next to Share Site / Footer):
  1. `fetch('/share/today/${lang}.png')` → `blob`.
  2. If `navigator.canShare({ files })` → `navigator.share({ files: [file], title, text })`.
  3. Else download the file (`nusuk-keys-YYYY-MM-DD.png`).
- Track a new event `Daily Image Shared` (`lang`, `method`).
- Keep the static OG image for link previews; do **not** wire the daily image into `og:image`.

### QR landing (optional analytics)

`/today` route handler: 302 → `/<lang>` based on `Accept-Language` (fallback `/en`), logs a counter (Vercel Analytics custom event is client-only; simplest is a server log or later KV/Upstash counter). Can be skipped in v1 with QR → `/<lang>` directly.

## 4. Acceptance criteria

- [ ] Same day → same 6 keys; different day → different (rotated) set.
- [ ] Only `verified`/`likely` keys ever appear; codes sanitized.
- [ ] `<lang>.png` returns 200, `image/png`, cached until next Makkah midnight.
- [ ] QR scans open a live localized page with fresh keys.
- [ ] Share button works on iOS Safari + Android Chrome; desktop downloads the file.
- [ ] Image remains legible when viewed at 30 % scale (WhatsApp thumbnail test).
- [ ] No regression in Lighthouse/perf for page routes (route is edge-cached, generated on demand).

## 5. Order of work

1. `qrcode` dep + `lib/dailyImage/selection.ts` (deterministic pick, unit-testable).
2. `/share/today/[lang].png` route with ImageResponse + cache headers.
3. Share button + analytics event.
4. `/today` redirect + scan counting (optional).
5. EN + ID designs; then BN/AR.
6. QA with real WhatsApp forwarding (both status and group).

## 6. Future extensions (not v1)

- PWA web-push: "5 new verified keys" daily notification (needs service worker + subscription storage; do only after installs are meaningful).
- Per-surah/occasion variants (Ramadan, Hajj season).
- Auto-post to a Telegram/WhatsApp channel via cron using the same renderer.

---

Related docs: `ARCHITECTURE.md` §10 (analytics), §13 (constraints). Growth plan context: TikTok/WhatsApp-first audience; the image is the shared artifact, the site is the live source.
