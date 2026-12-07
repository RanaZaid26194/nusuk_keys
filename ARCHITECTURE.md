# 🏛️ Nusuk Keys Architecture & Engineering Deep Dive

This document describes how **Nusuk Keys (مفاتيح نسك)** is actually built: the request path, API surface, caching, security layers, database hardening, i18n, and the known deliberate limits. Every statement here maps to code in this repository — if the two ever disagree, the code wins.

---

## 1. 🗺️ System Topology

```mermaid
flowchart LR
    subgraph Browser
        UI[page.tsx UI]
        LS[(localStorage)]
    end

    subgraph Vercel
        EDGE[Edge Network]
        MW[src/proxy.ts<br/>middleware on /api/*]
        RT[Route Handlers<br/>/api/*]
        SSR[SSR + static assets]
    end

    subgraph Supabase
        PG[(PostgreSQL<br/>challenge_keys)]
        RPC[SECURITY DEFINER RPCs]
    end

    UI -->|same-origin fetch| EDGE
    EDGE --> MW
    MW --> RT
    RT -->|service-role client| PG
    RT -->|CALL| RPC
    RPC --> PG
    Browser --> SSR
    UI <--> LS
```

Key properties:

- **No direct database access from the browser.** `src/lib/supabase.ts` is legacy and unused; all data goes through `/api/*`.
- The server client (`src/lib/supabaseServer.ts`) prefers `SUPABASE_SERVICE_ROLE_KEY` (or `SUPABASE_SECRET_KEY`) and only falls back to an anon key during rollout. After the proxy lockdown migration, the anon key cannot read the table at all.
- The column whitelist `PUBLIC_KEY_COLUMNS` is the only shape of key data that leaves the server.

---

## 2. 📄 List Fetching: Offset Pagination with Hard Caps

`GET /api/keys` is the only way the directory loads data. The client (`src/app/page.tsx`) requests pages of **24** with `offset`/`limit` and receives:

```json
{
  "configured": true,
  "items": [ ... ],
  "totalCount": 15000,
  "hasMore": true,
  "capped": false,
  "nextOffset": 48
}
```

### Sorting & filters

| Parameter | Accepted values | Default |
| --- | --- | --- |
| `tab` | `all`, `verified`, `popular`, `latest` | `latest` (`used` is client-only) |
| `sort` | `newest`, `copies`, `rating` | `copies` for `popular`, otherwise `newest` |
| `q` | Sanitized alphanumerics + hyphen, max 24 chars | — |
| `limit` | 1–24 (server-clamped) | 24 |
| `offset` | ≥ 0 | 0 |

Stable compound ordering is used everywhere (`created_at DESC, id ASC`, plus sort-specific columns) so paging never duplicates or skips rows. Rating order uses the generated `success_rate` column and the Verified tab filters on the generated `is_verified` flag with `count: exact`, so both page across the full table instead of a bounded scan pool. Partial indexes back the `copies`, rating, and verified queries (`supabase_proxy_lockdown.sql`, `supabase_integrity.sql`). If those columns are absent (migration not yet applied), the API transparently falls back to the legacy `downvotes`/`upvotes` ordering and 1000-row verified scan.

### Anti-enumeration caps

| Case | Max offset | Max rows reachable | Index/scan bound |
| --- | --- | --- | --- |
| Browse (any tab/sort) | 480 | 504 per query combination | Implicit page cap |
| Search (`q` present) | 96 | 120 per query | Implicit page cap |
| Verified tab candidate pool | — | 1,000 scanned, then classified | `idx_challenge_keys_active_verified_pool` |

When a request exceeds a cap, the API returns `200` with `capped: true` and an empty page. The client shows an explanatory state instead of silently looping.

### Search sanitization

`normalizeNumerals()` converts Arabic-Indic/Persian digits, then everything except `[A-Za-z0-9-]` is stripped, the input is truncated to 24 characters, and bare `N` / `NG` / `NG-` prefixes are treated as empty browse so `?q=NG-` cannot be used to enumerate the catalog.

### Cache headers

| Endpoint | `Cache-Control` |
| --- | --- |
| `/api/keys` (browse) | `public, s-maxage=10, stale-while-revalidate=20` |
| `/api/keys` (search) | `public, s-maxage=5, stale-while-revalidate=15` |
| `/api/stats` | `public, s-maxage=15, stale-while-revalidate=30` |
| Mutations & errors | `no-store` |

---

## 3. 🛡️ Security Layers

```
Browser request
      │
      ▼
[1] Edge middleware (src/proxy.ts, /api/:path* only)
      ├─ method allowlist (GET/HEAD/POST/OPTIONS)
      ├─ scraper User-Agent regex → 403
      ├─ HeadlessChrome UA unless Sec-Fetch-Site: same-origin → 403
      ├─ Sec-Fetch-Site: cross-site → 403
      ├─ POST Origin must match request host → 403
      └─ per-IP sliding-window rate limit → 429 + Retry-After
      │
      ▼
[2] Route handler validation
      ├─ JSON parse guards
      ├─ UUID regex for keyId endpoints
      ├─ NG- format validation + numeral normalization
      └─ query clamping, cache-control
      │
      ▼
[3] Database enforcement
      ├─ RLS enabled; after lockdown: zero policies, zero anon privileges
      ├─ anon/authenticated UPDATE revoked
      ├─ CHECK (code ~ '^NG-[A-Za-z0-9]{8}$')
      └─ counter changes only via SECURITY DEFINER RPCs (service_role only)
```

### Edge rate limits (per IP, sliding window)

| Bucket | Limit | Window |
| --- | --- | --- |
| Key submission (`POST /api/keys`) | 5 | 10 min |
| Votes (`/api/keys/vote`) | 20 | 1 min |
| Copies (`/api/keys/copy`) | 35 | 1 min |
| Saved-code lookup (`/api/keys/used`) | 25 | 1 min |
| Stats (`/api/stats`) | 30 | 1 min |
| Other key reads | 30 | 1 min |

The limiter (`src/lib/rateLimit.ts`) uses Upstash Redis via REST pipeline when `UPSTASH_REDIS_REST_URL`/`TOKEN` are set, otherwise an in-process sliding window (max 5,000 buckets, LRU-ish pruning). Redis failures fail open to the memory limiter rather than blocking traffic. Because it is keyed on client IP, it is a spam brake, not a security boundary.

### Client-side brakes

`src/lib/security.ts` adds a second, UX-oriented layer: submissions are limited to 3 per 10 minutes with a 15-second cooldown between attempts; reports have their own limiter. These live in `localStorage` and are trivially bypassable — they exist to stop accidental double-taps and casual spam.

### HTTP security headers

`next.config.mjs` sets CSP (`default-src 'self'`, explicit Vercel Analytics + `api.alquran.cloud` connect-src), `X-Frame-Options: DENY`, `nosniff`, strict referrer policy, HSTS (2 years, preload), and a minimal Permissions-Policy. Fonts under `/fonts/*` are immutable-cached for a year.

---

## 4. 💾 Client State & Local Caching

`src/app/page.tsx` is the state hub. Notable behavior:

| Constant | Value | Purpose |
| --- | --- | --- |
| `PAGE_SIZE` | 24 | Page size for `/api/keys` |
| `nusuk_keys_cache_v3` | 1 h freshness | Last list snapshot for instant paint |
| `nusuk_stats_cache_v1` | shared | Last stats snapshot |
| `nusuk_copy_counted_v1` | 24 h per key | Copy-count anti-spam cooldown |
| `PENDING_ACTION_TTL_MS` | 15 s | Protect in-flight votes/copies from refreshes |
| `LOCAL_KEEP_MS` | 10 min | Keep locally submitted keys visible |
| `HIDDEN_RELOAD_MIN_MS` | 5 min | Re-fetch after being away this long |
| `LOAD_KEYS_THROTTLE_MS` | 30 s | Throttle visibility-triggered reloads |

Additional localStorage keys: `nusuk_used_keys_v1` (used-key history), `nusuk_user_votes_v1` (vote locking), `nusuk_keys_lang_v1`, `nusuk_theme_mode`, `nusuk_staged_feedback_v1`. All storage access goes through the throwing-safe wrapper `src/lib/safeStorage.ts`.

Merge rules on refresh: incoming rows win, except keys in `pendingIdsRef` (recent local actions) and `locallyAddedRef` (submitted < 10 min ago). Duplicates are removed by id. When a full re-sync succeeds, ghost keys (deleted/deactivated server-side) are pruned while the exceptions above are preserved.

Votes and copies are **optimistic**: the UI updates immediately, fires the API call, and reconciles on response; failures roll back quietly (and in development log to console).

---

## 5. 🔢 Key Format, Validation & Smart Paste

Single source: `src/lib/keyFormat.ts`.

- `KEY_REGEX = /^NG-[A-Za-z0-9]{8}$/` — exactly 8 alphanumeric characters after `NG-`.
- `normalizeNumerals()` maps `٠-٩` (Arabic-Indic) and `۰-۹` (Persian) to ASCII digits.
- `sanitizeKeyInput()` handles real-world paste paths:
  1. Strip zero-width characters and trim.
  2. Normalize numerals.
  3. Extract `ng-XXXXXXXX` from URLs or WhatsApp text.
  4. Extract `?id=NG-…` / `&id=…` deep-link parameters.
  5. Multi-word/free text without an `NG-` token yields the bare `NG-` prefix — garbage is never converted into a fake key.
  6. Typing/paste path strips one leading `ng-`, keeps `[A-Za-z0-9]`, caps at 8, preserves case.

Server-side, `POST /api/keys` repeats normalization and `isValidKey()` before a duplicate lookup (`ilike code`) and insert. The database independently enforces the same regex via a `CHECK` constraint, so the two layers cannot diverge.

**Submission flow:**

```
sanitize → validate → client cooldown check → POST /api/keys
  → edge UA/origin/rate-limit checks
  → server normalize + regex validation
  → duplicate lookup (409 DUPLICATE)
  → INSERT (upvotes=1, downvotes=0, copies_count=0, is_active=true)
  → 201 + inserted row → optimistic list head + local keep for 10 min
```

---

## 6. 🏅 Status Classification

Thresholds in `src/lib/keyStatus.ts` are imported by both `StatusBadge.tsx` and the *Verified* filter, so UI and filtering cannot drift:

| Status | Rule | Constants |
| --- | --- | --- |
| `expired` | `downvotes > upvotes + 3` | `EXPIRED_DOWNVOTE_MARGIN` |
| `verified` | success rate ≥ 75% **and** upvotes ≥ 2 | `VERIFIED_MIN_RATE`, `VERIFIED_MIN_UPVOTES` |
| `likely` | copies ≥ 10 **and** downvotes ≤ ⌊copies × 0⌋ | `LIKELY_MIN_COPIES`, `LIKELY_MAX_DOWNVOTE_RATIO` |
| `needs` | fallback (awaiting community signal) | — |

The `/api/keys?tab=verified` endpoint filters on the generated `is_verified` column (same thresholds as `getKeyStatus`) with an exact count, so pagination and `totalCount` cover the whole table. If the generated column is not present yet, it falls back to the same function over a bounded candidate pool (`upvotes >= 2`, top 1,000).

---

## 7. 🌍 Internationalization, Localized Routes & Typography

- Languages: `en`, `ar` (RTL), `id`, `bn` — registry in `src/lib/i18n.ts`, dictionaries in `src/lib/translations.ts` (typed against the English shape, so a missing translation is a compile error).
- **Routing**: `src/app/[lang]/layout.tsx` is the app's root layout. `generateStaticParams()` + `dynamicParams = false` produce fully static HTML for `/en`, `/ar`, `/id`, `/bn` at build time (verified in `next build`: all four are SSG). Each page's `<html lang dir>` is emitted server-side, so Arabic is RTL from first paint.
- **Redirects** (`next.config.mjs`): `/` → `308 /en`; legacy `/?lang=ar|id|bn` → `308 /ar|/id|/bn`. Unknown single-segment paths 404 via `[lang]/not-found.tsx`.
- **Metadata** (`src/lib/seo.ts`): `getLocaleMetadata()` composes localized title/description from `translations[lang].meta`, canonical path, the full `hreflang` cluster (en, ar, id, bn, x-default), OpenGraph `locale`/`alternateLocale`, and the shared OG/Twitter image. Sitemap lists all four URLs with the same cluster.
- **Switching language** stays instant: `HomeClient` swaps the dictionary in state (same-direction instant, 120 ms crossfade across LTR/RTL) and calls `history.replaceState()` to update the address bar to the locale route — no navigation, no state reset. The served document keeps its original root layout until a reload, but `documentElement.lang/dir` are updated immediately.
- **Entry behavior**: the `/en` page forwards a returning visitor (stored preference) or a first-time visitor whose browser language is non-English to their locale route; crawlers see the full English page and the hreflang cluster instead of being redirected.
- Arabic flips document direction and mirrored layout details; Bengali and Arabic each get a dedicated font class.
- Fonts are self-hosted at build time via `next/font/google` in `RootShell`: Inter (Latin), Amiri (Arabic), Noto Sans Bengali. Nasta'liq (`/fonts/NotoNastaliqUrdu.woff2`) is preloaded for Quran/Hadith text with generous line height to avoid clipping diacritics.

---

## 8. 📖 Daily Ayah Pipeline

`src/lib/dailyAyah.ts`:

1. Deterministically select today's verse from `scripts/build-fallback.mjs`'s reference list (seeded by the date, so all visitors see the same verse that day).
2. Fetch Arabic + English + Indonesian + Bengali editions from `api.alquran.cloud` (5 s timeout, up to 5 attempts).
3. Cache per day in `localStorage` (`nusuk_daily_ayah_v2`); do not retry the network for 1 hour after a fallback.
4. On failure, use the generated offline bundle (`src/data/ayahs.json`).
5. Last resort: a hardcoded 5:2 record so the banner never renders empty.
6. Character bounds in `src/data/ayahLimits.json` guard against malformed API payloads.

`DailyAyah.tsx` preconnects to the API in `layout.tsx` and cross-fades on language change without a layout flash.

---

## 9. 🔍 SEO, PWA & Structured Data

- **Metadata** (`src/app/layout.tsx`): bilingual titles/descriptions, 4-language `hreflang`, Google verification, Apple web-app tags.
- **JSON-LD**: `WebApplication`, `WebSite` (inLanguage), and a `FAQPage` that mirrors the visible FAQ accordion in `SeoGuide.tsx` — visible content and structured data stay in sync.
- **`robots.ts`**: allows all crawlers on public pages, disallows `/api/`, and explicitly allows GPTBot, Claude, Perplexity, Google-Extended, etc., to public pages plus `llms.txt`/`llms-full.txt`.
- **`sitemap.ts`**: all four locale URLs (hourly) with the full `hreflang` cluster + `llms.txt`.
- **PWA** (`src/app/manifest.ts` → `/manifest.webmanifest`): standalone display, maskable 192/512 icons, theme/background `#09090b`.
- **Theme boot**: an inline head script applies the stored light/dark class before first paint to prevent a flash.
- **Static robots.txt note**: `public/robots.txt` and `public/manifest.json` also exist as static artifacts; the App Router generators are authoritative.

---

## 10. 📊 Analytics Events

`src/lib/analytics.ts` wraps Vercel Analytics with fail-silent helpers (blocked trackers or offline never break the UI):

| Event | Properties |
| --- | --- |
| `Key Copied` | `lang`, `source` (`copy` \| `nusuk_link`) |
| `Key Voted` | `lang`, `voteType` (`UP` \| `DOWN`) |
| `Key Submitted` | `lang`, `outcome` (`success` \| `duplicate` \| `error`) |
| `Language Switched` | `from`, `to` |
| `Site Shared` | `lang`, `method` (`native` \| `clipboard`), `surface` (`info_modal` \| `footer`) |

Speed Insights reports Core Web Vitals. No cookies or personal data are collected.

---

## 11. 🗄️ Database Migrations

| File | Purpose |
| --- | --- |
| `supabase_schema.sql` | Fresh install: table, `challenge_keys_code_format` CHECK, active index, RLS (SELECT + constrained INSERT only), RPCs, seed rows, realtime publication |
| `supabase_atomic_counters.sql` | Incremental: adds `increment_copy` / `cast_vote` (SECURITY DEFINER) |
| `supabase_key_format.sql` | Incremental: adds/validates the 8-char format constraint, tightens INSERT policy |
| `supabase_lockdown.sql` | Incremental: drops any UPDATE/ALL policies, revokes direct UPDATE |
| `supabase_proxy_lockdown.sql` | Final state: sort/verified indexes, `get_challenge_keys_stats` RPC, drops **all** policies, revokes all table privileges from `anon`/`authenticated`, grants RPCs to `service_role` only |
| `supabase_integrity.sql` | Vote ledger (`challenge_key_votes`, unique per voter hash), `cast_vote(uuid, text, text)` with idempotent insert, `success_rate` / `is_verified` generated columns + exact-sort indexes |
| `supabase_verify.sql` | Read-only verification queries |

Run `supabase_proxy_lockdown.sql` only **after** `SUPABASE_SERVICE_ROLE_KEY` is set in Vercel and the proxy routes are deployed; it intentionally removes every public access path.

There is also a GitHub Action (`supabase-keepalive.yml`) that pings the Supabase REST endpoint every 3 days to prevent free-tier pausing.

---

## 12. 🧪 Demo Mode

If `SUPABASE_URL` and a key are missing or placeholders, `isServerSupabaseConfigured` is false and:

- `GET /api/keys` filters/sorts `INITIAL_DEMO_KEYS` in memory and returns the same paginated shape (`configured: false`).
- `GET /api/stats` returns demo aggregates.
- Mutations return `503 { configured: false }`; the client keeps optimistic state locally.

This keeps local UI development and previews fully functional without touching production data.

---

## 13. ⚠️ Deliberate Limits & Known Constraints

- **Pagination caps are a product decision**, not a bug: browse is limited to 504 reachable keys per tab/sort and search to 120 per query to make bulk scraping impractical. Growing the catalog does not require raising these; the API returns `capped: true` so the UI can explain the boundary.
- **Rate limiting is per IP and per instance** unless Upstash is configured. On serverless it is a best-effort spam brake, not a hard quota.
- **Entry redirects are two hops for some users**: `/` → `308 /en`, then a non-English visitor may be forwarded once more client-side to their locale route. This keeps crawlers on static, hreflang-linked pages while preserving locale UX; if SEO audits ever flag the client hop, drop the forwarding and rely on the visible switcher.
- **`?lang=` is deprecated**: old links still work via 308 redirects, but new links and QR codes should use the locale paths (`/en`, `/ar`, `/id`, `/bn`).
- **Copy counts are approximated** client-side (24 h cooldown per key per device) — the database increments are atomic, but there is intentionally no server-side dedupe of anonymous users.
- **Vote uniqueness is enforced server-side per voter**: the API sets an httpOnly `nk_vid` cookie, hashes it (HMAC-SHA256, `VOTE_HASH_SALT` or the service role key) and `cast_vote` inserts into `challenge_key_votes` with a `unique(key_id, voter_hash)` constraint before incrementing. Repeats return `409 ALREADY_VOTED`. Cookie-less clients fall back to an IP+UA hash; clearing cookies (or a fresh private window) still yields a new voter identity, which is the same anonymity trade-off as the device-local `nusuk_user_votes_v1` lock that remains as UX.
- **The docs and the code can still drift**; when in doubt, read `src/proxy.ts`, `src/app/api/*`, and `src/lib/keyStatus.ts` — they are the normative sources.
