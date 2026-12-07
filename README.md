<div align="center">

# 🕋 Nusuk Keys (مفاتيح نسك)

**The Community-Powered Directory for Nusuk Umrah Challenge Keys**

[![Live Deployment](https://img.shields.io/badge/Production-keys--nusuk.vercel.app-10b981?style=for-the-badge&logo=vercel&logoColor=white)](https://keys-nusuk.vercel.app)
[![Next.js](https://img.shields.io/badge/Next.js%2016-black?style=for-the-badge&logo=next.js&logoColor=white)](https://nextjs.org)
[![React](https://img.shields.io/badge/React%2018-20232A?style=for-the-badge&logo=react&logoColor=61DAFB)](https://react.dev)
[![TypeScript](https://img.shields.io/badge/TypeScript%205-3178C6?style=for-the-badge&logo=typescript&logoColor=white)](https://www.typescriptlang.org)
[![Tailwind CSS](https://img.shields.io/badge/Tailwind%20CSS-38B2AC?style=for-the-badge&logo=tailwind_css&logoColor=white)](https://tailwindcss.com)
[![Supabase](https://img.shields.io/badge/Supabase-3ECF8E?style=for-the-badge&logo=supabase&logoColor=white)](https://supabase.com)
[![License: MIT](https://img.shields.io/badge/License-MIT-amber.svg?style=for-the-badge)](LICENSE)

<br />

A high-performance progressive web app that helps pilgrims worldwide discover, verify, and share referral keys (`NG-...`) for challenges in the official **Nusuk (نسك)** app. Built with Next.js 16 (App Router), Supabase, Tailwind CSS, and Framer Motion.

[Explore Live App](https://keys-nusuk.vercel.app) · [View Architecture](ARCHITECTURE.md) · [Security Model](SECURITY.md) · [Contributing Guide](CONTRIBUTING.md) · [Report Issue](https://github.com/RanaZaid26194/nusuk_keys/issues)

</div>

---

## ⚡ Highlights & Key Capabilities

- **🔒 Server-Only Database Access**: The browser never talks to Supabase directly. Every read and write flows through `/api/*` routes that use a server-side Supabase client (service role key). The anon key is only a temporary fallback during rollout.
- **📄 Offset-Paginated API with Hard Caps**: The directory loads **24 keys per request** (`/api/keys?offset=&limit=`) with stable compound ordering (`created_at DESC, id ASC`, plus sort-specific indexes). Deep pagination is capped to block bulk scraping: **504 keys per tab/sort** and **120 keys per search query**, returned with an explicit `capped: true` flag.
- **🛡️ Edge-Level API Protection** (`src/proxy.ts`): Method allowlist, scraper/automation User-Agent rejection, `Sec-Fetch-Site` cross-site blocking, POST `Origin` validation, and per-IP sliding-window rate limits on every endpoint. Optional Upstash Redis backing for globally distributed limits; falls back to an in-process limiter automatically.
- **💾 Local-First UX (SWR)**: A versioned `localStorage` cache (`nusuk_keys_cache_v3`) paints the last-known list instantly on return visits while fresh pages reconcile in the background. Reads are cached at the edge (`s-maxage=10, stale-while-revalidate=20`; `5/15` for search), and stats at `s-maxage=15`.
- **⚡ Optimistic Interactions**: Copy and vote actions update the UI immediately, then reconcile with the server. In-flight actions are protected from background refreshes (`pendingIdsRef`, 15s TTL), locally submitted keys survive sync for 10 minutes, and copy counts are soft-limited to once per key per 24h.
- **🎨 Modern Minimalist Glassmorphic Design**: Dark zinc glass surfaces, rounded squircles, spring physics via `framer-motion`, and procedural Web Audio sounds (no audio files shipped).
- **🕌 Four Languages, First-Class RTL, Server-Rendered**: English, العربية (RTL), Bahasa Indonesia, বাংলা — each served as a static route (`/en`, `/ar`, `/id`, `/bn`) with the correct `<html lang dir>`, localized metadata, canonical URL and `hreflang` cluster. Switching language stays instant in-page while the address bar updates to the locale route; legacy `?lang=` links 308-redirect. Per-language fonts (Inter, Amiri, Noto Sans Bengali) and Nasta'liq for Quranic/Hadith excerpts.
- **📖 Daily Ayah Banner**: Deterministic daily verse with translations fetched from `api.alquran.cloud`, day-scoped caching, retry limits, a generated offline fallback bundle, and a guaranteed static fallback (5:2) so the banner never renders blank.
- **🔢 Strict Key Format & Smart Paste**: Codes must match exactly `NG-` + 8 alphanumeric characters. Arabic-Indic and Persian numerals are normalized, and pasted Nusuk deep links (`?id=NG-…`) or WhatsApp messages are parsed down to the bare code.
- **🏅 4-Tier Status Engine** (`src/lib/keyStatus.ts`): A single source of truth classifies keys as **Verified**, **Likely Working**, **Needs Verification**, or **Expired**. Both card badges and the *Verified* tab filter consume the same function, so thresholds can never drift.
- **🗄️ Database-Enforced Integrity**: A `CHECK (code ~ '^NG-[A-Za-z0-9]{8}$')` constraint, Row Level Security, and revoked `UPDATE` privileges for `anon`/`authenticated`. Counters change **only** through `SECURITY DEFINER` RPCs (`cast_vote`, `increment_copy`), restricted to `service_role` after lockdown. Votes are de-duplicated in a `challenge_key_votes` ledger keyed by a server-side HMAC of an httpOnly voter cookie, and rating/Verified sorting runs on generated columns.
- **📱 PWA & Mobile Installability**: Standalone display mode, maskable icons, and an in-app install prompt.
- **🔍 SEO & LLM Ready**: JSON-LD (`WebApplication`, `WebSite`, `FAQPage`), dynamic `robots.txt` (explicit AI-crawler allow rules), `sitemap.xml`, `llms.txt` / `llms-full.txt`, and 1200×630 OpenGraph/Twitter cards.
- **📊 Privacy-Friendly Analytics**: Vercel Web Analytics + Speed Insights with named conversion events (`Key Copied`, `Key Voted`, `Key Submitted`, `Language Switched`, `Site Shared`). No cookies, no personal data.

---

## 🏗️ Architecture Overview

```mermaid
graph LR
    U([Pilgrim]) --> CDN[Vercel Edge Network]
    CDN --> Next[Next.js 16 App Router]
    Next -->|SSR HTML/CSS| Browser[Client Browser]

    Browser -->|fetch /api/*| Proxy[Edge Middleware<br/>src/proxy.ts]
    Proxy -->|UA / origin / rate limits| API[Route Handlers<br/>/api/keys · /vote · /copy · /used · /stats]
    API -->|service-role client| DB[(Supabase PostgreSQL<br/>challenge_keys)]

    Browser <--> LS[(localStorage<br/>SWR cache v3)]

    subgraph Supabase
        DB --> RPC[SECURITY DEFINER RPCs<br/>cast_vote · increment_copy · get_stats]
    end
```

**Request path in one sentence:** the client only ever calls same-origin `/api/*` endpoints, the edge middleware filters bots/origins and rate-limits by IP, route handlers validate input and use the service-role client, and the database itself only accepts counter mutations through RPCs.

**Localized routes:** `/[lang]` generates static HTML for `en`, `ar`, `id`, and `bn` at build time (localized `<title>`, description, canonical, `hreflang`, OpenGraph locale, and FAQ JSON-LD). `/` permanently redirects to `/en`, and legacy `/?lang=…` links permanently redirect to their locale route.

For the full data flow, security layering, caching constants, and database migrations, see [ARCHITECTURE.md](ARCHITECTURE.md).

---

## 📄 API Endpoints

| Endpoint | Method | Purpose | Edge rate limit |
| --- | --- | --- | --- |
| `/api/keys` | GET | Paginated key list (`tab`, `sort`, `q`, `offset`, `limit`) | 30 / min |
| `/api/keys` | POST | Submit a new `NG-…` key | 5 / 10 min |
| `/api/keys/vote` | POST | Upvote/downvote via `cast_vote` RPC — one vote per voter cookie (409 on repeat) | 20 / min |
| `/api/keys/copy` | POST | Copy counter via `increment_copy` RPC | 35 / min |
| `/api/keys/used` | POST | Batch lookup of locally saved codes (max 100) | 25 / min |
| `/api/stats` | GET | Aggregate counters via `get_challenge_keys_stats` (fallback query if RPC missing) | 30 / min |

All limits are per IP, sliding-window. Responses carry `X-RateLimit-*` headers and `429` responses include `Retry-After`.

---

## 🗄️ Database Setup

SQL migrations live in the repository root. **Order matters.**

**Fresh project** (empty database):

1. `supabase_schema.sql` — table, format constraint, indexes, RLS policies (SELECT + constrained INSERT only), RPC functions, seed rows.
2. `supabase_proxy_lockdown.sql` — sort/verified indexes, aggregate stats RPC, and full lockdown: all RLS policies dropped, table privileges revoked from `anon`/`authenticated`, RPC execution restricted to `service_role`.
3. `supabase_integrity.sql` — vote ledger + `cast_vote(uuid, text, text)` (one vote per voter), `success_rate` / `is_verified` generated columns and their indexes.
4. `supabase_verify.sql` — read-only checks that RLS, constraints, and revoked privileges are in place.

Run step 2 only after `SUPABASE_SERVICE_ROLE_KEY` is configured in your deployment, since public access is removed.

**Existing project** (incremental hardening): `supabase_atomic_counters.sql` → `supabase_key_format.sql` → `supabase_lockdown.sql` → `supabase_proxy_lockdown.sql` → `supabase_integrity.sql` → `supabase_verify.sql`.

> [!IMPORTANT]
> After lockdown, client-side PostgREST access stops working by design. The app requires the server proxy, so never deploy app code without the corresponding Vercel environment variables.

---

## 🚀 Quick Start & Local Setup

### Prerequisites
- Node.js 18.17+ (20+ recommended)
- npm, pnpm, or bun

### 1. Clone & install
```bash
git clone https://github.com/RanaZaid26194/nusuk_keys.git
cd nusuk_keys
npm install
```

### 2. Environment variables
Create `.env.local` in the project root:

```env
# Server-only Supabase credentials (never prefix with NEXT_PUBLIC_)
SUPABASE_URL=https://your-project.supabase.co
SUPABASE_SERVICE_ROLE_KEY=your_service_role_key

# Optional: globally distributed rate limiting (per-instance fallback otherwise)
# UPSTASH_REDIS_REST_URL=
# UPSTASH_REDIS_REST_TOKEN=

# Optional: salt for the vote-ledger voter hash (falls back to the service role key)
# VOTE_HASH_SALT=
```

> [!NOTE]
> With no credentials at all, the app runs in **demo mode**: `/api/*` serves `src/lib/demoKeys.ts` and the UI stays fully interactive with local persistence. This is also handy for UI work.

### 3. Develop
```bash
npm run dev
```
Visit [http://localhost:3000](http://localhost:3000) — the bare root redirects to `/en`.

### 4. Build & run production locally
```bash
npm run build
npm start
```

### 5. Utility scripts
```bash
node scripts/build-icons.mjs      # regenerate PWA/favicon assets
node scripts/build-fallback.mjs   # rebuild src/data/ayahs.json offline fallback
npm run lint                      # ESLint (flat config)
```

---

## 📂 Project Structure

```
nusuk_keys/
├── public/                        # Static assets: icons, fonts, og/twitter images, llms.txt
├── docs/
│   └── daily-keys-image-plan.md   # Planned: daily share image with codes + QR
├── scripts/
│   ├── build-icons.mjs            # PWA icon generator
│   └── build-fallback.mjs         # Offline ayah fallback generator
├── supabase_*.sql                 # Schema + hardening migrations (see Database Setup)
├── src/
│   ├── app/
│   │   ├── [lang]/
│   │   │   ├── layout.tsx         # Root layout: html lang/dir, fonts, metadata, JSON-LD
│   │   │   ├── page.tsx           # Static locale page (en / ar / id / bn)
│   │   │   └── not-found.tsx
│   │   ├── globals.css            # Tailwind utilities, Nasta'liq & theme rules
│   │   ├── manifest.ts            # PWA manifest (/manifest.webmanifest)
│   │   ├── robots.ts              # Dynamic robots.txt (incl. AI crawler rules)
│   │   ├── sitemap.ts             # Dynamic sitemap.xml (4 locales + hreflang)
│   │   ├── api/
│   │   │   ├── keys/route.ts      # GET list (paged/capped) · POST submit
│   │   │   ├── keys/vote/route.ts # cast_vote RPC
│   │   │   ├── keys/copy/route.ts # increment_copy RPC
│   │   │   ├── keys/used/route.ts # batch lookup saved codes
│   │   │   └── stats/route.ts     # aggregate stats RPC
│   │   ├── error.tsx / global-error.tsx / not-found.tsx
│   ├── components/                # RootShell, HomeClient, Header, Hero, DailyAyah, KeyGrid,
│   │                              # KeyCard, StatusBadge, Tooltip, Submit/Info/Report modals,
│   │                              # FeedbackDock, ThemeToggle, PWAInstallPrompt, NumberCounter
│   ├── data/                      # ayahs.json (offline fallback), ayahLimits.json
│   ├── lib/
│       ├── keyFormat.ts           # NG- format, numeral normalization, smart paste parsing
│       ├── keyStatus.ts           # Single-source status thresholds
│       ├── security.ts            # Client-side submit/report rate limiting
│       ├── rateLimit.ts           # Edge sliding-window limiter (Upstash + memory fallback)
│       ├── supabaseServer.ts      # Service-role client, column whitelist, config detection
│       ├── dailyAyah.ts           # Daily verse resolver, cache, fallback chain
│       ├── i18n.ts                # Language registry, RTL detection, browser detection
│       ├── translations.ts        # EN / AR / ID / BN dictionaries
│       ├── analytics.ts           # Typed Vercel Analytics events
│       ├── seo.ts                 # Locale paths, hreflang cluster, per-language metadata
│       ├── shareSite.ts           # Web Share API + clipboard fallback
│       ├── usedKeys.ts            # Local "used" history
│       ├── audio.ts               # Procedural Web Audio sounds
│       ├── safeStorage.ts         # SSR-safe localStorage wrapper
│       └── types.ts               # Shared interfaces & unions
│   └── proxy.ts                   # Edge middleware for /api/:path*
```

---

## 🤝 Contributing & Community Support

Contributions are warmly welcomed:

- **Translations**: Urdu, Turkish, Malay, and French are still open — the language registry lives in `src/lib/i18n.ts` and dictionaries in `src/lib/translations.ts`.
- **Feature Enhancements**: UI polish, accessibility, performance.
- **Bug Reports**: Please include device, browser, language, and steps to reproduce.

1. Fork the repository.
2. Create a branch (`git checkout -b feature/your-feature`).
3. Commit (`git commit -m 'feat: describe your feature'`).
4. Push and open a Pull Request.

See [CONTRIBUTING.md](CONTRIBUTING.md) for details.

---

## 🌍 Open-Source & Sadaqah Jariyah

Built with the intention of serving the global Umrah & Hajj community. Discovering and completing challenges in the Nusuk app should be accessible, seamless, and free of spam or ads.

> «وَتَعَاوَنُوا عَلَى الْبِرِّ وَالتَّقْوَىٰ»  
> *“And cooperate in righteousness and piety...”* — [Surah Al-Ma'idah 5:2]

> «وَاللَّهُ فِي عَوْنِ الْعَبْدِ مَا كَانَ الْعَبْدُ فِي عَوْنِ أَخِيهِ»  
> *“Allah helps His servant as long as the servant is helping his brother.”* — [Sahih Muslim 2699]

---

## 📄 License

Distributed under the **MIT License**. See [`LICENSE`](LICENSE) for more information.
