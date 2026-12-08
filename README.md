# AquaGrid

AquaGrid is a bilingual (English / Hindi) water-disruption decision-support web application for **Jabalpur, Madhya Pradesh, India**. It provides a Citizen portal for viewing reported supply disruptions and planning household reserves, alongside an Admin (demo) workspace for network inspection, outage cascade simulation, tanker dispatch planning, and incident analytics.

> **Status:** Complete (Stages 1–5). Includes bilingual Citizen & Admin portals, interactive MapLibre GL Jabalpur network map, deterministic simulation & equity-weighted allocation engines, staged hydraulic recovery timeline, duplicate report clustering, neighbourhood water diary, print-ready offline emergency card, live optional Firebase Auth, serverless Claude API assistant with offline fallback, and a 24-hour GitHub Actions refresh pipeline.

## Local Setup

```bash
npm install
npm run dev
```

Build, type-check, and run tests:

```bash
npm run lint
npm run build
npm test
```

Preview the dry-run 24-hour data refresh without modifying files:

```bash
node scripts/refresh-data.mjs --dry-run
```

Optional geocoding refresh (queries OpenStreetMap Nominatim at 1 req/sec):

```bash
npm run geocode
```

**Zero-Key Resilience:** The entire application runs cleanly with an empty `.env`. Without Firebase variables, users can browse every feature in Demo Mode. Without `ANTHROPIC_API_KEY`, the Ask AquaGrid drawer seamlessly answers from the local grounded Jabalpur help engine.

## Environment Variables

Copy `.env.example` to `.env` (for local use) or configure these variables in your Vercel project settings (**never commit secrets**):

| Variable | Scope | Purpose |
| --- | --- | --- |
| `ANTHROPIC_API_KEY` | Server (`/api/chat.ts`) | Enables grounded Claude API responses in the Ask AquaGrid drawer. |
| `ANTHROPIC_BASE_URL` | Server (`/api/chat.ts`) | Optional HTTPS endpoint for Anthropic or Anthropic-compatible proxies (default `https://api.anthropic.com`). |
| `CLAUDE_MODEL` | Server (`/api/chat.ts`) | Optional model identifier (default `claude-sonnet-4-20250514`). |
| `VITE_FIREBASE_API_KEY` | Client | Firebase Web SDK API key. |
| `VITE_FIREBASE_AUTH_DOMAIN` | Client | Firebase Auth domain (`<project>.firebaseapp.com`). |
| `VITE_FIREBASE_PROJECT_ID` | Client | Firebase project ID. |
| `VITE_FIREBASE_STORAGE_BUCKET` | Client | Firebase storage bucket. |
| `VITE_FIREBASE_MESSAGING_SENDER_ID` | Client | Firebase messaging sender ID. |
| `VITE_FIREBASE_APP_ID` | Client | Firebase Web app ID. |

## Vercel Deployment

1. Import this repository into Vercel (framework preset: **Vite**, build command: `npm run build`, output directory: `dist`).
2. `vercel.json` automatically configures SPA rewrites (excluding `/api/*`, `/data/*`, `/assets/*`, and `/sw.js`) and `Cache-Control: public, max-age=0, must-revalidate` for JSON datasets and the service worker.
3. Add the optional environment variables listed above under **Project Settings → Environment Variables**.
4. **Firebase Authorized Domains:** If you enable Google or Email sign-in, open **Firebase Console → Authentication → Settings → Authorized domains** and add your Vercel production domain (e.g., `aquagrid.vercel.app`) plus any custom domain.

## 24-Hour Automated Data Refresh

- **Manual run:** `npm run refresh:data` (or `node scripts/refresh-data.mjs --dry-run` to inspect without writing).
- **Scheduled run:** `.github/workflows/refresh-data.yml` executes daily at **06:00 IST (00:30 UTC)** and supports manual triggers (`workflow_dispatch`).
- **Human overrides:** Edit `public/data/manual-overrides.json` to pin verified incidents, mark restoration timestamps (`restoredOverrides`), or suppress duplicate/irrelevant URLs or IDs.
- **Failure safety:** All historical verified incidents are preserved, full copyrighted article bodies are never copied (only short factual paraphrases and source URLs), and if every feed fails or validation rejects a record, `incidents.json` and `meta.lastSuccessfulRefresh` remain untouched.

## Offline Support & Emergency Card

- In production builds (`npm run build`), `public/sw.js` caches the app shell and serves `/data/*.json` network-first with cached offline fallback.
- When disconnected, an `OfflineBanner` appears while cached Jabalpur data, the household calculator, local reports, water diary, and offline help remain usable.
- Citizens can open the **Offline Emergency Water Card** from `/citizen/alerts` or `/citizen/calculator`, enter personal local ward/family contact notes (`USER_ENTERED`, stored only in browser `localStorage`), and print or save a clean single-page PDF (`@media print`).

## Structure

```text
api/
  chat.ts                  Vercel serverless Claude API route (grounded, rate-limited, SSRF-checked)
public/
  sw.js                    Production-only offline service worker
  data/                    plants, tanks, zones, edges, incidents, tankers, meta, manual-overrides
scripts/
  geocode.mjs              OpenStreetMap Nominatim coordinate helper
  refresh-data.mjs         24h public RSS refresh & dataset validator (--dry-run supported)
.github/workflows/
  refresh-data.yml         Daily 06:00 IST data refresh workflow
src/
  app/                     router, providers, Zustand store, LandingPage
  components/ui/           AppShell, reactive liquid glass sidebar/tab bar, OfflineBanner, toasts
  data/                    TypeScript types, JSON loaders, seed integrity tests
  engine/                  pure deterministic TypeScript engines (zero React imports)
  features/                map, alerts, report (+ water diary), calculator, emergency, simulator
                           (+ recovery timeline), allocation, analytics (+ report clusters), auth, chat
  i18n/                    en.json, hi.json (strict 1-for-1 key parity)
  lib/                     firebase.ts (safe zero-key modular Auth initialization)
  styles/                  tokens.css (light/dark/system + @media print), motion.ts
```


## Data Sources

Plant capacities and incident records are grounded in public news reports for Jabalpur:

1. **Ramnagra 1200 mm Rising Main Valve Repair (25–27 Sep 2026)** — [Nai Dunia](https://orgndwww217nxt.naidunia.com/madhya-pradesh/jabalpur-water-supply-in-jabalpur-suspended-from-the-evening-of-september-26-until-the-following-morning-8465973)
2. **Second Leak During Ramnagra Testing (27 Sep 2026)** — [Nai Dunia](https://www.naidunia.com/madhya-pradesh/jabalpur-half-of-jabalpur-has-been-starved-of-water-for-two-days-19-water-tanks-are-empty-8466348)
3. **Ramnagra Main Damaged Near Khajri-Khiria Bypass (30 Sep 2026)** — [Khabar Digital](https://khabardigital.com/madhya-pradesh/jabalpur-water-supply-pipeline-damaged-during-road-excavation/)
4. **Ramnagra Plant Power Shutdown (1–2 Oct 2026)** — [The Hitavada](https://www.thehitavada.com/Encyc/2026/10/2/disrupted-water-supply-affects-thousands-of-residents-in-city.html)
5. **Sadar Chaupati Main Damaged by Drilling (6–7 Dec 2026)** — [Palpal India](https://www.palpalindia.com/2026/12/07/jabalpur-sadar-water-supply-disrupted-pipeline-leakage.html)

## Provenance Labels

Every data record carries a `provenance` field:

- `VERIFIED_PUBLIC`: Facts directly reported in cited public sources (e.g., plant capacities, reported incidents).
- `PUBLIC_OLD`: Publicly reported facts older than the current reporting window.
- `USER_ENTERED`: Citizen-submitted or operator-entered reports.
- `SYNTHETIC`: Invented structural or planning values used for modeling/demo purposes (e.g., synthetic tank capacities, estimated zone populations, vulnerability/essential-service weights, inferred edges, tanker fleet and depot).
- `MODEL_OUTPUT`: Computed results produced by simulation or allocation engines.

## Limitations

- **No live SCADA / municipal telemetry:** Statuses are derived solely from reported incidents (`restored`, `unconfirmed`, `reported`, `no_recent_report`). Absence of a recent report never implies "water available".
- **Approximate / partial geocoding:** Coordinates come from OpenStreetMap Nominatim (`coordAccuracy: "approximate"`) and could not be resolved for all neighbourhoods/tanks.
- **Synthetic planning parameters:** Tank storage capacities, zone populations, priority weights, and the 4-tanker fleet are synthetic placeholders for decision-support modeling.

## Unlocated places

The following places could not be resolved within Jabalpur bounds by `scripts/geocode.mjs` and have `lat: null, lng: null`:

- Plant: Lalpur-02 (`lalpur-02`)
- Plant: Ramnagra (`ramnagra`)
- Plant: Bhongadwar (`bhongadwar`)
- Tank: Birla Dharamshala (`birla-dharamshala`)
- Tank: Tripuri (`tripuri`)
- Tank: Gulaua (`gulaua`)
- Tank: Rameshwaram (`rameshwaram`)
- Tank: Manmohan Nagar (`manmohan-nagar`)
- Tank: Lakshmipur (`lakshmipur`)
- Tank: Kotwali (`kotwali`)
- Tank: Motinala (`motinala`)
- Tank: Lema Garden (`lema-garden`)
- Tank: Sarvodaya Nagar (`sarvodaya-nagar`)
- Tank: Mother Teresa (`mother-teresa`)
- Tank: Bedi Nagar (`bedi-nagar`)
- Tank: Milk Scheme (`milk-scheme`)
- Tank: Kilkari Garden (`kilkari-garden`)
- Tank: New Shobhapur (`new-shobhapur`)
- Tank: Rajiv Nagar (`rajiv-nagar`)
- Tank: Kungwa (`kungwa`)
- Tanker depot: Jabalpur Municipal Corporation
