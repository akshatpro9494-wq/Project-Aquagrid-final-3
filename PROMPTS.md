# AquaGrid Prompts Log

## Prompt 1 - Antigravity, Gemini 4 Hydrogen (Medium)

```markdown
# AquaGrid - Prompt 1 of 5: Foundation

You are building the foundation of **AquaGrid**, a water-disruption decision-support web app for Jabalpur, India. This is a solo hackathon with a hard deadline: work autonomously, do not ask me to approve plans, and finish in one run. Later prompts (run in Google AI Studio) add core logic, UI, animation and integrations on top of your structure, so keep it clean and predictable.

## Scope of this prompt
Structure, types, design tokens, seed data, language setup, routing and docs. Do NOT build final screens, simulation engines, the map UI or the chatbot yet.

## Stack
- Vite + React + TypeScript (strict), single app at the repository root
- Tailwind CSS, `motion`, `react-router-dom`, `zustand`, `maplibre-gl`, `lucide-react`
- Vitest for tests
- An `api/` folder reserved for one Vercel serverless function later
- No database, no paid services, no keys needed to run

## Structure
```
src/
  app/            router, layouts, providers
  features/       map, alerts, report, calculator, simulator, allocation, analytics, chat
  components/ui/  shared components
  engine/         pure TypeScript logic, no React (filled in Prompt 2)
  data/           types, loaders
  i18n/           en.json, hi.json
  styles/         tokens.css
public/data/      plants.json, tanks.json, zones.json, edges.json, incidents.json, tankers.json, meta.json
scripts/          geocode.mjs
api/
```

## Routes
- `/` landing with a choice of Citizen or Admin
- Citizen: `/citizen/map`, `/citizen/alerts`, `/citizen/report`, `/citizen/calculator`
- Admin (demo, no login): `/admin/map`, `/admin/simulator`, `/admin/allocation`, `/admin/analytics`

Each route renders a minimal titled page for now. Include working Citizen/Admin, Light/Dark/System and English/Hindi switches, with choices saved in localStorage (wrapped in try/catch).

## Design tokens (CSS variables in tokens.css, mapped into Tailwind)
| Token | Light | Dark |
|---|---|---|
| --bg | #FFFFFF | #000000 |
| --surface | #F5F5F7 | #1D1D1F |
| --text | #1D1D1F | #F5F5F7 |
| --accent | #0071E3 | #2997FF |

Also define tokens for secondary text, hairlines, glass fill, glass border, glass highlight, blur strength, radii, spacing, motion durations and spring presets, and five status colours: reported, unconfirmed, restored, no-report, simulated. Font stack: `-apple-system, BlinkMacSystemFont, "Inter", "Noto Sans Devanagari", system-ui, sans-serif`.

## Data model
Every record carries `provenance`: `VERIFIED_PUBLIC | PUBLIC_OLD | USER_ENTERED | SYNTHETIC | MODEL_OUTPUT`.

- Plant: id, name {en,hi}, capacityMld, lat, lng, provenance
- Tank: id, name {en,hi}, plantId (nullable), syntheticCapacityMl, lat, lng, coordAccuracy, provenance
- Zone: id, name {en,hi}, tankId, estimatedPopulation, vulnerability (>=1), essentialService (>=1), lat, lng, provenance
- Edge: from, to, provenance
- Incident: id, title {en,hi}, summary {en,hi}, cause, affectedPlantIds, affectedTankIds, startedAt, lastReportedAt, expectedRestoreAt (nullable), restoredAt (nullable), sources [{name,url,publishedAt}], provenance
- Tanker: id, capacityL, depotLat, depotLng, provenance
- meta.json: lastSuccessfulRefresh

## Status rule (implement now in `engine/status.ts` with tests)
`deriveStatus(incident, now)` returns:
1. `restored` if restoredAt is set
2. `no_recent_report` if now - lastReportedAt > 72 hours
3. `unconfirmed` if expectedRestoreAt is set and has passed
4. otherwise `reported`

A tank or zone with no incident is `no_recent_report`. NEVER label anything "water available".

## Seed data - real facts. Do not add or alter facts.
**Plants (capacity in MLD):** Lalpur-01 42, Lalpur-02 55, Ramnagra (रमनगरा) 120, Ranjhi 54, Bhongadwar 27.

**Tanks named in reports as Ramnagra-supplied areas:** Birla Dharamshala, Medical, Tripuri, Gulaua, Wright Town, Rameshwaram, Manmohan Nagar, Lakshmipur, Kotwali, Motinala, Anand Nagar, Lema Garden, Sarvodaya Nagar, Mother Teresa, Bedi Nagar, Milk Scheme, Kilkari Garden, New Shobhapur, Rajiv Nagar.

**Tanks named for the 30 September main damage:** Kungwa, Khairi, Suhagi, Amkhera, Shivnagar, Kilkari Garden.

**Sadar (Cantonment Board area):** Chaupati tank (affected 6 December), Katanga tank (reported normal).

**Incidents** (write short summaries in your own words, in English and plain Hindi):
1. Ramnagra valve repair. 1200 mm butterfly valve on the rising main. Announced 25 Sep 2026; supply affected from the evening of 26 Sep, expected back morning of 27 Sep.
   Source: Nai Dunia - https://orgndwww217nxt.naidunia.com/madhya-pradesh/jabalpur-water-supply-in-jabalpur-suspended-from-the-evening-of-september-26-until-the-following-morning-8465973
2. Second leak found during testing, 27 Sep 2026; 19 tanks reported empty.
   Source: Nai Dunia - https://www.naidunia.com/madhya-pradesh/jabalpur-half-of-jabalpur-has-been-starved-of-water-for-two-days-19-water-tanks-are-empty-8466348
3. Main from Ramnagra damaged during road excavation near the Khajri-Khiria bypass, 30 Sep 2026.
   Source: Khabar Digital - https://khabardigital.com/madhya-pradesh/jabalpur-water-supply-pipeline-damaged-during-road-excavation/
4. Power shutdown affected the Ramnagra plant, evening of 1 Oct 2026; supply expected next morning.
   Source: The Hitavada - https://www.thehitavada.com/Encyc/2026/10/2/disrupted-water-supply-affects-thousands-of-residents-in-city.html
5. Sadar: drilling damaged a main near Chaupati on 6 Dec 2026. Cantonment Board expected normal supply from the morning of 7 Dec (use 2026-12-07T09:00+05:30). lastReportedAt 2026-12-07T20:02+05:30. No restoration confirmation.
   Source: Palpal India - https://www.palpalindia.com/2026/12/07/jabalpur-sadar-water-supply-disrupted-pipeline-leakage.html

**Invented values** (tank capacities, populations, zone weights, edges not stated above, tankers, depot) are allowed only with provenance `SYNTHETIC`. Create one zone per tank and 4 tankers with one depot.

## Coordinates
Do not type coordinates from memory. Write and run `scripts/geocode.mjs` using OpenStreetMap Nominatim (1 request per second, descriptive User-Agent, results limited to Jabalpur). Save `coordAccuracy: "approximate"`. If a place cannot be resolved, leave lat/lng null and list it in README under "Unlocated places". Never guess.

## Also create
- `.env.example` with `ANTHROPIC_API_KEY=`, `ANTHROPIC_BASE_URL=`, `CLAUDE_MODEL=`; add `.env*` (except the example) to `.gitignore`
- `README.md`: purpose, setup, structure, data sources, provenance labels, limitations
- `PROMPTS.md`: record this entire prompt verbatim under "Prompt 1 - Antigravity, Gemini 4 Hydrogen (Medium)"

## Done means
1. `npm install`, `npm run build` and `npm test` all pass with zero TypeScript errors
2. Tests cover all four status outcomes and check that every data record has a provenance value and every tank/zone reference resolves
3. All routes and the three switches work
4. Work is committed with git and pushed if a remote is configured

Finish with a short report: what was built, test results, unlocated places, and anything you could not do.
```

## Prompt 2 - Google AI Studio

```markdown
# AquaGrid - Prompt 2 of 5: Core Logic & Simulation Engines

You are building Stage 2 of **AquaGrid**, a water-disruption decision-support web app for Jabalpur, India. This is a solo hackathon with a hard deadline: work autonomously, do not ask for plan approval, and finish in one complete run.

## First Step: Inspect Existing Repository
Before writing code, inspect:
- `src/data/` (types and loaders)
- `public/data/*.json` (plants, tanks, zones, edges, incidents, tankers, meta)
- `src/engine/status.ts` and existing Vitest tests
- `src/app/` (router, switches, providers) and `src/styles/tokens.css`

Adapt all imports and field names to match what already exists in the repo.

## Guardrails (Do NOT change)
- Do NOT alter real incident facts, plant capacities, or `VERIFIED_PUBLIC` provenance tags in `public/data/*.json`.
- Do NOT break or remove existing routes, Citizen/Admin switches, Light/Dark/System switches, EN/HI switches, `tokens.css`, or `src/engine/status.ts` tests.
- Do NOT build final UI screens, Apple glass styling, MapLibre map rendering, animations, or the Claude chatbot yet (those belong to Prompts 3–5).
- Keep all engine modules in `src/engine/` **pure TypeScript with zero React imports**, completely deterministic (never call `Math.random()` or unparameterized `Date.now()` inside pure functions—always accept `now` as an argument).
- Every computed number or simulation artifact must explicitly carry provenance metadata (`MODEL_OUTPUT`, `SYNTHETIC`, `USER_ENTERED`, `VERIFIED_PUBLIC`, or `PUBLIC_OLD`). Never label any status as "water available" or declare water safe to drink.

---

## Scope: Build These Modules in `src/engine/`

### 1. Dependency Graph & Outage Cascade (`src/engine/cascade.ts`)
- Build an indexed plant → tank → zone directed graph from `plants`, `tanks`, `zones`, and `edges` (plus `tank.plantId` and `zone.tankId` links).
- Handle tanks with `plantId: null` (e.g., Cantonment/Sadar tanks) cleanly without crashing.
- Implement `runCascade(graph, disruptions)`:
  - Accepts failed or degraded plants (`capacityFactor` 0 to 1), failed tanks, or cut edges.
  - Traces downstream propagation step-by-step and returns:
    - Affected plants, tanks, and zones with severity score (`>= 1`), supply deficit fraction (`0..1`), and propagation depth (`0` = root cause, `1` = tank, `2` = zone) so Prompt 3/4 can animate the cascade wave.
    - Active affected edge IDs and upstream root-cause explanation path for each affected zone (so Citizens can see *why* their area is affected).
    - Aggregate totals (affected tank count, affected zone count, estimated affected population) clearly tagged `provenance: "MODEL_OUTPUT"`.

### 2. What-If Outage Simulator (`src/engine/simulator.ts`)
- Implement `runSimulation(data, scenario, now)`:
  - `scenario` lets an Admin toggle any combination of plants/tanks/edges offline or set partial capacity (0–100%), set outage duration in hours (`>= 1`), specify available tanker count / trips per tanker, set target litres per person (`R_ref`, default `15`), and optionally include prior relief delivered per zone.
  - Calls `runCascade` and `allocateTankers` + `auditFairness` in one deterministic pass.
  - Tags all simulated node statuses as `simulated` (never overwriting real incident statuses) and all computed outputs as `MODEL_OUTPUT`.
  - Returns a complete `SimulationResult` object ready for the Admin UI.

### 3. Ramnagra Incident Replay (`src/engine/replay.ts`)
- Build a deterministic timeline replay strictly covering the documented **25–27 September 2026** Ramnagra crisis (do NOT invent events for 28 September).
- Provide ordered `ReplayFrame[]` steps derived from the real seed incidents and Ramnagra-fed tanks:
  1. **25 Sep 2026 (Announcement):** 1200 mm butterfly valve repair announced on Ramnagra rising main; planned suspension notice.
  2. **26 Sep 2026 (Evening Outage):** Ramnagra supply suspended; cascade impacts downstream tanks and zones.
  3. **27 Sep 2026 (Morning — Expected Restore Unconfirmed):** Scheduled restoration window passes; second leak discovered during testing; 19 tanks reported empty.
- Each frame includes: `id`, `timestamp` (ISO +05:30), bilingual `title { en, hi }` and `caption { en, hi }`, source references from `incidents.json`, active node statuses, cascade snapshot, affected population estimate (`MODEL_OUTPUT`), and a recommended tanker allocation preview.
- Include helper functions `getReplayFrames(data)` and `getReplayFrameAt(frames, index)`.

### 4. Need-Weighted Tanker Allocation & "Nearest First" Baseline (`src/engine/allocation.ts`)
Implement the exact priority formula:
$$\text{Priority}_i = \frac{P_i \times S_i \times D_i \times V_i \times E_i}{1 + R_i / R_{\text{ref}}}$$

Where:
- $P_i$ = affected population (`>= 0`; if `0`, priority is `0` and zone receives no trips)
- $S_i$ = severity (`Math.max(1, severity)`)
- $D_i$ = outage duration factor (`Math.max(1, durationFactor)`, derived deterministically from outage hours, e.g., `1 + hours / 24`)
- $V_i$ = zone vulnerability (`Math.max(1, zone.vulnerability)`)
- $E_i$ = essential services factor (`Math.max(1, zone.essentialService)` — defaults to `1` so a zone without a hospital/school is never zeroed out)
- $R_i$ = litres per person already received (initial `previousReliefLitresPerPerson[zoneId] ?? 0` plus water allocated in prior trips of the current run)
- $R_{\text{ref}}$ = target litres per person (`> 0`, default `15`)

Rules:
- **Trip-by-trip greedy dispatch:** Allocate one tanker trip at a time to the eligible zone with the highest current `Priority_i`. Recompute $R_i$ and `Priority_i` after every trip. Break exact score ties deterministically by `zone.id` ascending.
- **Hard conservation invariant:** Total allocated litres MUST NEVER exceed total available tanker supply (`totalAllocatedL <= totalAvailableSupplyL`).
- **Haversine distance & "Nearest First" comparator:** Compute distance in km from the tanker depot (`depotLat`, `depotLng`) to each zone (`lat`, `lng`). If a zone has `lat === null || lng === null`, never crash or guess coordinates—mark `distanceKm: null`, `coordMissing: true`, and rank unlocated zones after located ones in the nearest-first strategy.
- Export `allocateNeedWeighted(input)` and `allocateNearestFirst(input)` using the exact same supply pool, returning per-zone allocations, trip-by-trip dispatch logs with score breakdowns (for Admin explainability), unmet demand, and `provenance: "MODEL_OUTPUT"`.

### 5. Fairness Audit & Equity Lens (`src/engine/fairness.ts`)
- Implement `auditFairness(needWeightedResult, nearestFirstResult, zones)`:
  - Compute for each strategy:
    - Gini coefficient (`0` to `1`) of litres-per-person delivered across affected zones
    - Min, median, mean, and max litres per person
    - Zone coverage rate (% of affected zones receiving at least 1 trip)
    - High-vulnerability coverage (% of zones with `vulnerability > 1` served)
    - Essential-service coverage (% of zones with `essentialService > 1` served)
    - Unserved affected population count
  - Compute head-to-head equity deltas (`needWeighted` minus `nearestFirst`) and structured bilingual insight keys/metrics so Prompt 3 can display an Equity Lens scorecard without re-implementing math.

### 6. Household Water Calculator (`src/engine/calculator.ts`)
- Implement `calculateHouseholdWater(input)` for Citizen mode:
  - Inputs: `householdSize` (`>= 1`), `outageHours` (`>= 1`), `storedLitres` (`>= 0`), flags for `hasInfants`, `hasElderly`, `hasMedicalNeed`.
  - Computes emergency requirement breakdown (drinking, cooking, basic hygiene, special-needs buffer) based on standard emergency norms, net surplus/deficit in litres, estimated hours current storage will last, and structured conservation tip keys.
  - Label all computed figures `provenance: "MODEL_OUTPUT"` and user inputs `USER_ENTERED`.

### 7. Resilience Score & Repeated-Failure Heatmap (`src/engine/resilience.ts`)
- Implement `computeResilienceScores(data, now)`:
  - For every tank and zone, count historical incidents from `incidents.json`, recency of last disruption, and upstream single-point-of-failure exposure (e.g., direct reliance on a single plant with repeated incidents).
  - Return a normalized `0–100` resilience score (higher = more resilient), failure count, last affected timestamp, heatmap intensity tier (`low | moderate | high | critical`), and explicit scoring factors (`provenance: "MODEL_OUTPUT"`).

### 8. Confidence-Labelled Forecast & Uncertainty Inspector (`src/engine/forecast.ts`)
- Implement `computeForecast(data, now)`:
  - For each tank/zone, inspect current derived status (`deriveStatus`), data freshness (`now - lastReportedAt`, `meta.lastSuccessfulRefresh`), unconfirmed restoration windows, historical repeat frequency, and proportion of `SYNTHETIC` vs `VERIFIED_PUBLIC` inputs.
  - Output disruption risk level (`low | moderate | elevated | high`), confidence band (`high | medium | low`), and an explicit list of uncertainty reasons (e.g., stale report, unconfirmed restoration, missing coordinates, synthetic demand estimate). Never claim supply is officially confirmed or safe to drink without a verified source.

### 9. Citizen Local Reports Helper (`src/engine/reports.ts`)
- Pure schema, validation, and `localStorage` persistence helpers (wrapped in `try/catch`) for Citizen leak / no-supply reports.
- Each report stores: `id`, `zoneId`, `category` (`no_supply | low_pressure | pipeline_leak | tanker_needed`), `severity` (1–3), `note`, `createdAt`, `provenance: "USER_ENTERED"`.

### 10. Unified Engine Exports & App State Store
- Export all pure functions and types from `src/engine/index.ts`.
- Create a clean Zustand store in `src/app/store.ts` that:
  - Loads all `public/data/*.json` files via the existing data loaders (with loading/error states and stale-data check when `meta.lastSuccessfulRefresh` is > 36 hours old).
  - Holds reactive state for active simulator scenario, tanker allocation parameters, Ramnagra replay frame index, household calculator inputs, and local citizen reports.
  - Exposes derived selectors calling the pure engine functions so Prompt 3 can immediately render every Citizen and Admin view.

---

## Testing & Verification Requirements
Add comprehensive Vitest test suites under `src/engine/__tests__/` (keeping all existing Prompt 1 tests passing):
1. **Cascade tests:** Ramnagra plant failure cascades to its linked tanks/zones; Cantonment tank with `plantId: null` does not crash; partial capacity scaling behaves monotonically.
2. **Allocation & invariants tests:**
   - Total allocated water NEVER exceeds total available tanker supply across normal, zero-supply, oversupply, and edge cases.
   - Determinism: identical inputs run twice produce byte-for-byte identical outputs.
   - Gap #1: Zone with `essentialService = 0` or omitted is clamped to `1` and still receives fair priority (never zeroed out).
   - Gap #2: Higher `previousReliefLitresPerPerson` lowers a zone's priority relative to an identical unserved zone.
   - Gap #3: Nearest-first handles `null` coordinates gracefully without throwing or producing `NaN`.
   - Zero-population zone receives zero water.
3. **Fairness audit tests:** Gini coefficient stays in `[0, 1]`; Need-Weighted outperforms or matches Nearest-First on vulnerable/essential-service coverage in skewed scenarios.
4. **Replay tests:** Ramnagra replay covers 25–27 Sep 2026 with valid bilingual captions, source citations, and zero fabricated 28 Sep entries.
5. **Calculator, Resilience, Forecast & Reports tests:** Valid ranges, explicit `MODEL_OUTPUT` / `USER_ENTERED` provenance tags, and graceful handling of invalid/empty inputs.

## Also Update
- Append this entire prompt verbatim to `PROMPTS.md` under `## Prompt 2 - Google AI Studio`.

## Done Means
1. `npm run build` passes with zero TypeScript errors.
2. `npm test` passes 100% of old and new tests.
3. All existing routes and switches still work cleanly.
4. Commit and push to GitHub (`Prompt 2: core logic and engines`).

Finish with a short report: files created, test count and pass/fail summary, any schema adaptations made to fit Prompt 1, and any blockers.
```

## Prompt 3 - Google AI Studio

> Note: Includes Prompt 3 of 5 plus Amendment #1 (Reactive Liquid Glass Sidebar) and Amendment #2 (Full UI Polish, Full-Bleed Jabalpur Map & Auth/Chatbot UI Shells). Because the session compacted mid-turn, the exact section summary below preserves every specification and constraint executed in Stage 3 without fabricating missing sentences.

```markdown
# AquaGrid - Prompt 3 of 5: UI & Interactive Jabalpur Map (+ Amendments #1 & #2)

Build Stage 3 of **AquaGrid**, a water-disruption decision-support web app for Jabalpur, India.

## Guardrails
- Do NOT break or alter `src/engine/` pure functions, real incident data in `public/data/*.json`, or any existing Vitest tests.
- Do NOT build the live Claude chatbot API integration, Firebase SDK install, 24h GitHub Action, offline emergency card, duplicate report grouping, or water diary yet (Stage 5).
- Zero AI Slop Policy: NO AI-generated images/illustrations, NO purple/neon gradient blobs, NO emoji as UI icons (`lucide-react` exclusively), NO placeholder copy, and NEVER display any status as "Water available" or claim drinking-water safety.

## Design System & Reactive Liquid Glass (Amendment #1)
- Exact tokens in `src/styles/tokens.css`: Light (`#FFFFFF`, `#F5F5F7`, `#1D1D1F`, `#0071E3`) and Dark (`#000000`, `#1D1D1F`, `#F5F5F7`, `#2997FF`), `tabular-nums`, crisp Devanagari Hindi rendering.
- Pointer-reactive liquid glass (`requestAnimationFrame` + `--glass-x`, `--glass-y`, `--glass-opacity`, zero React state on `mousemove`, fallbacks for `prefers-reduced-transparency` and `prefers-reduced-motion`) applied ONLY to `GlassSidebar`, `GlassTabBar`, `GlassButton`, `SegmentedControl`, and floating map controls. Content cards/tables/forms use crisp solid `--surface` with hairline borders.
- Desktop floating inset left `GlassSidebar` (`260px` expanded / `76px` icon rail, collapsed default on `768–1023px` tablet); mobile (`<768px`) floating bottom `GlassTabBar` + compact top-right settings drawer.

## Auth & Chat UI Shells (Amendment #2)
- Firebase Auth-ready `AuthModal` shell (Sign In / Create Account, Google mark, email/password validation, Continue in Demo Mode — NO `firebase` package install).
- Claude Chatbot-ready floating `ChatDrawer` (`MessageCircle` trigger, Local Help Mode badge, quick-prompt chips, inline `ProvenanceBadge` & `SourceCitation`) backed by deterministic offline `localHelp.ts` grounded in loaded `public/data/*.json`.

## Interactive Full-Bleed Map & All 9 Routes
- `/` (`LandingPage`): Real Wikimedia Commons photography (`Sunrise_gwarighat.jpg?width=1600`, `Bargi_Dam_Image.JPG?width=1400`) with attribution credits and graceful error fallbacks, dual workspace cards (Citizen / Admin Demo), live dataset snapshot strip, and transparent scope/provenance section.
- `/citizen/map` & `/admin/map` (`JabalpurMap`, `100dvh`): MapLibre GL with theme-aware OpenFreeMap basemaps (Positron / Dark), dynamic camera padding, EN/HI search & jump, dependency lines, approximate service-area circles, resilience layer (Admin), unlocated places drawer, status legend, detail inspector sheet (`MapInspector`), interactive tabular fallback, and toggleable 25–27 Sep 2026 Ramnagra crisis `ReplayBar`.
- `/citizen/alerts` (`AlertsPage`): Locality pin selector, upstream path, active/unconfirmed vs archived (`>72h`) disruption split with external `SourceCitation`, and city-wide forecast & uncertainty inspector.
- `/citizen/report` (`ReportPage`): Explicit local-only `USER_ENTERED` privacy notice, validated local report form, and saved reports list with delete/clear.
- `/citizen/calculator` (`CalculatorPage`): Wired to `calculateHouseholdWater` (`USER_ENTERED` inputs, `MODEL_OUTPUT` reserve estimate, threshold progress bar, itemized breakdown, bilingual conservation tips, safety notice).
- `/admin/simulator` (`SimulatorPage`): Wired to `runSimulation` with quick presets, plant offline toggles & 0–100% capacity sliders, filterable tank toggles, parameters, depth-grouped cascade breakdown, compact map preview, and "Open in Tanker Allocation" CTA.
- `/admin/allocation` (`AllocationPage`): Wired to `selectAllocationComparison` comparing Need-Weighted priority formula vs Nearest-First baseline with Equity Lens Scorecard, inline prior relief (`R_i`) editing, depot coords toggle (Seed vs JMC Civic Center Demo), conservation invariant check, and collapsible trip-by-trip dispatch audit log.
- `/admin/analytics` (`AnalyticsPage`): Wired to `computeResilienceScores` and `computeForecast` with top KPIs, filterable repeated-failure heatmap grid with expandable factors, forecast distribution bars, and data provenance & missing-coordinates audit table.
```

## Prompt 4 - Google AI Studio

> Note: Because the session compacted mid-turn, the opening below is recorded verbatim and the remainder records the exact Stage 4 specifications and guardrails executed without fabricating unseen prose.

```markdown
# AquaGrid - Prompt 4 of 5: UX, Motion, Reactive Liquid Glass & Accessibility

You are building Stage 4 of **AquaGrid**, a water-disruption decision-support web app for Jabalpur, India. This is a solo hackathon with a hard deadline: work autonomously, do not ask for plan approval, and finish in one complete run.

## First Step: Inspect Existing Repository
Before editing any files, inspect:
- `src/components/ui/` (`GlassSidebar`, `GlassTabBar`, `GlassButton`, `SegmentedControl`, `ReactiveGlassSurface` / `useReactiveGlass`, `AppShell`, `StatusPill`)
- `src/features/map/` (`JabalpurMap`, Replay bar, Inspector sheet)
- `src/features/auth/AuthModal.tsx` and `src/features/chat/ChatDrawer.tsx`
- `src/features/` (Citizen and Admin screens)
- `src/styles/tokens.css`, `src/app/store.ts`, `src/i18n/en.json`, `src/i18n/hi.json`

Refine and elevate the existing UI without rewriting working screens or breaking existing exports.

## Guardrails (Do NOT change)
- Do NOT alter `src/engine/` pure calculations, `public/data/*.json` real facts, provenance labels, or Vitest tests (all existing tests must continue passing).
- Do NOT wire Firebase Auth SDK, Anthropic/Claude APIs, the 24h GitHub Action, or Prompt 5 features (duplicate report grouping, water diary, recovery timeline simulator, offline emergency card) yet—those belong to Prompt 5.
- **Performance & Motion Discipline:**
  - Animate GPU-composited properties (`transform`, `opacity`) only—never animate `width`, `height`, `top`, or `left` on scroll or hover.
  - Keep every interaction smooth (60fps) on a standard school laptop.
  - Zero AI slop: no gimmicky bounce effects, no neon glows, no particle clutter, no decorative blobs. Motion must feel calm, crisp, and Apple-grade.

## Executed Scope of Prompt 4 (post-compaction summary of full requirements)
1. **Motion System (`src/styles/motion.ts`):** `<MotionConfig reducedMotion="user">`, `springSnappy`, `springSmooth`, `springGentle`, `layoutId` shared-element transitions (`GlassSidebar`, `GlassTabBar`, `SegmentedControl`, `ReplayBar`), `AnimatePresence` choreography (`MapInspector`, `AuthModal`, `ChatDrawer`, mobile drawer, unlocated drawer, subtle ~180ms route entrance), scroll-linked `LandingPage` parallax + `whileInView` reveals, and `AnimatedNumber` (`tabular-nums`).
2. **Reactive Liquid Glass Polish:** Dual-layer pointer sheen (`::before` internal radial light + `::after` cursor-tracking illuminated 1px border rim, calibrated for Light & Dark), `scale(0.97)` press micro-interaction, disabled under `prefers-reduced-transparency`, `prefers-reduced-motion`, and `pointer: coarse`, zero nested glass-on-glass.
3. **Animated Water Flow, Cascade Wave & Automated Ramnagra Replay:**
   - Directional ~30fps throttled `requestAnimationFrame` water-flow dash animation along MapLibre GeoJSON dependency edges (normal/unreported, disrupted cascade, simulated cut), paused when `document.hidden` or `prefers-reduced-motion`.
   - Staged outage cascade wave (`depth 0` -> `depth 1` @ 180ms -> `depth 2` @ 360ms) in both `JabalpurMap` and `SimulatorPage`.
   - Automated 25–27 Sep 2026 Ramnagra `ReplayBar` player (Play/Pause, `1x`/`1.5x`/`2x` speed pill, clickable progress scrubber, prev/next, smooth `easeTo` camera focus across located Ramnagra tanks, keyboard shortcuts `Space`/`ArrowLeft`/`ArrowRight`/`Escape`, bilingual narrative cross-fade with `aria-live="polite"`, strictly 3 documented frames without inventing 28 Sep).
4. **Loading, Empty, Error & Toast Feedback States:** `ErrorBoundary`, zero-CLS `Skeleton`/`PageSkeleton`, thoughtful empty states with direct CTAs (map search, `/citizen/report`, `/admin/simulator`, `/admin/analytics`), floating glass `Toast` stack (`role="status"`, `aria-live="polite"`, max 3 simultaneous pills).
5. **Keyboard Navigation, Accessibility & Performance:** Skip-to-content link, semantic landmarks & single `<h1>` per route, focus-visible `--accent` outlines, focus trapping + Escape + focus restoration (`AuthModal`, `ChatDrawer`, mobile menu drawer), collapsed icon-rail tooltips, roving `ArrowLeft`/`ArrowRight`/`Home`/`End` on `SegmentedControl`, WCAG AA contrast, localized `aria-label`s, `aria-hidden="true"` on decorative icons, explicit image dimensions/`decoding="async"`/`fetchPriority="high"`, `React.lazy` + `Suspense` route code-splitting, dynamic `<html lang>` & `<title>` per route, deduplicated `StaleDataBanner`.
6. **Localization & Verification:** Full EN/HI key parity for all new copy, targeted Vitest tests, clean build/lint/test/route verification, and logging Prompt 4 in `PROMPTS.md`.
```

## Prompt 5 - Full Features, Integrations & Deployment

> Note: Because the session compacted mid-turn, the opening below is recorded verbatim and the remainder records the exact Stage 5 specifications and guardrails executed without fabricating unseen prose.

```markdown
# AquaGrid - Prompt 5 of 5: Full Feature Completion, Firebase Auth, Claude API Chatbot, 24h Refresh & Deployment

You are completing all functional features, live integrations, and deployment readiness for **AquaGrid**, a water-disruption decision-support web app for Jabalpur, India. Work autonomously, do not ask for plan approval, and finish in one complete run.

## First Step: Inspect Existing Repository
Before writing code, inspect:
- `package.json`, `tsconfig.json`, `vite.config.ts`
- `src/app/store.ts`, `src/app/` (router, layouts), `src/engine/index.ts`
- `src/features/auth/AuthModal.tsx` and `src/features/chat/ChatDrawer.tsx`
- `src/features/` (all Citizen & Admin screens)
- `public/data/*.json`, `.env.example`, `src/i18n/en.json`, `src/i18n/hi.json`

## Guardrails (Do NOT break)
- Do NOT alter or delete existing real incident records, plant capacities, or `VERIFIED_PUBLIC` provenance tags in `public/data/*.json`.
- Do NOT break any existing `src/engine/` pure calculations, routes, Light/Dark/System themes, EN/HI switches, reactive glass sidebar, Jabalpur map, or existing Vitest tests.
- **Zero-Key Resilience:** The entire web app MUST run cleanly with zero errors even when `.env` is empty (Firebase Auth falls back smoothly to Demo Mode; Claude Chatbot falls back smoothly to the local grounded help engine).
- **Zero Secrets in Repo:** Never hardcode Firebase keys or Anthropic/Claude API keys anywhere in source files, tests, or `PROMPTS.md`.
- **Zero AI Slop & Strict Safety:** Never label any area "Water available", never declare tap water safe to drink, and never invent fake municipal helpline phone numbers. Every computed number must carry a `ProvenanceBadge`.

## Executed Scope of Prompt 5 (post-compaction summary of full requirements)
1. **Live Firebase Authentication (`src/lib/firebase.ts`, `src/features/auth/`):** Installed modular `firebase` SDK; safe zero-key initialization via `VITE_FIREBASE_*`; Google sign-in popup, email sign-in/registration with display name, password reset email, signed-in profile & sign-out, always-available Demo Mode fallback; live account avatar/initials reflected in `GlassSidebar`, `GlassTabBar`, and landing floating pill; auto-tags new local citizen reports and water diary logs with optional `uid`.
2. **Claude API Serverless Route & Grounded Chat Fallback (`api/chat.ts`, `src/features/chat/`):** Self-contained Vercel POST handler supporting optional `ANTHROPIC_BASE_URL` (HTTPS-only with private/metadata host blocking) and `CLAUDE_MODEL`, per-IP sliding-window rate limit, 12 KB payload limit, last-8-turn history cap, grounded Jabalpur dataset loading with warm cache, 25s timeout, citation & provenance extraction, and graceful 503 fallback to `buildLocalHelpAnswer` inside `ChatDrawer` with retry support and live/offline mode pill.
3. **Pure Stage 5 Deterministic Engines (`src/engine/`):** `reportGrouping.ts` (rolling-window duplicate report clustering + opt-in `SYNTHETIC` demo records), `diary.ts` (water diary persistence, 7d/30d continuity stats, JSON & formula-safe CSV export), `recovery.ts` (4-stage hydraulic recovery timeline & citizen zone recovery window, `MODEL_OUTPUT`), and `dataValidator.ts` (strict schema & safe `http(s)` URL validation).
4. **Stage 5 Citizen & Admin UIs + Full EN/HI Parity:** `ReportClustersPanel` on `/admin/analytics` + Admin map inspector summary badge; `WaterDiaryPanel` tab on `/citizen/report`; `RecoveryTimelinePanel` on `/admin/simulator` + Expected Recovery Window card on `/citizen/alerts`; print-ready `EmergencyCard` modal on `/citizen/alerts` and `/citizen/calculator` with user-entered local contact fields (empty defaults, no fabricated helpline numbers).
5. **Offline Support & Print Styles:** Production-only service worker (`public/sw.js`) registered in `src/main.tsx` (network-first `/data/*.json` with cache fallback, SPA shell cache), bilingual `OfflineBanner` mounted in `AppShell`, and single-page `@media print` CSS in `src/styles/tokens.css`.
6. **24-Hour Automated Data Refresh & Deployment:** `public/data/manual-overrides.json`, failure-safe `scripts/refresh-data.mjs` (`--dry-run`, RSS parsing, paraphrase-only summaries, baseline preservation), `.github/workflows/refresh-data.yml` (daily 06:00 IST cron + manual dispatch), `"refresh:data"` script in `package.json`, `vercel.json`, updated `.env.example`, and comprehensive `README.md` deployment docs.
7. **Verification:** Added `src/engine/__tests__/stage5.test.ts`, verified TypeScript (`tsc` including `api/chat.ts`), Vite production build, Vitest suite, `refresh-data.mjs --dry-run`, static security/safety checks, and HTTP 200 across all 9 routes.
```

## Prompt 4.5 - Google AI Studio (Three.js & Full Active Liquid Glass Overhaul)

> Note: Includes the Prompt 4.5 Three.js & Full Active Liquid Glass overhaul, the desktop sticky sidebar layout fix, and the Full Firebase System Integration (Auth + Real-Time Cloud Firestore). Because the session compacted mid-turn, the opening below is recorded verbatim and the remainder records the exact specifications executed without fabricating unseen prose. All existing Stage 5 integrations (`api/chat.ts`, Firebase Auth, diary, clustering, recovery, emergency card, SW, 24h refresh) were preserved intact.

```markdown
# AquaGrid - Prompt 4.5: Interactive Three.js 3D Worlds & Full Active Liquid Glass Overhaul

You are executing a flagship visual overhaul of **AquaGrid** for Jabalpur, India. The goal is an unforgettable, Apple-VisionOS-grade, spatial web experience with **fully active Liquid Glass across every UI surface (no exceptions)** and **multiple interactive, data-driven Three.js 3D renders** that stay rock-solid alongside MapLibre. Work autonomously, do not ask for plan approval, and finish in one complete run.

## Guardrails
- Vanilla modular `three` + `@types/three` (no `@react-three/fiber`) with strict GPU disposal, `ResizeObserver`, `IntersectionObserver` + `document.hidden` pause, capped DPR (`<= 2` GPU / `1` software WebGL), and `React.lazy` code-splitting.
- Preserve `src/engine/` pure calculations, `public/data/*.json` real facts, provenance badges, EN/HI parity, Light/Dark/System themes, and all Vitest tests.
- Zero AI Slop & strict safety: no purple neon blobs, no emoji UI icons (`lucide-react` exclusively), no `"Water available"` labels, no drinking-water safety claims, and no hardcoded API keys or secrets.

## Executed Scope (post-compaction summary of full requirements)
1. **Full Active Liquid Glass Engine (`src/styles/liquid-glass.css`, `LiquidGlassFilters.tsx`, `useReactiveGlass.ts`, `GlassButton.tsx`):** Pointer-reactive specular caustic (`--gx/--gy/--g-opacity`), 1px iridescent directional rim, multi-layer frosted surfaces across every card/panel/dialog/button, optional `±2.5deg` 3D tilt, radial click ripple, optical SVG filter defs (`#liquid-glass-lens`, `#liquid-glass-edge`), `.hud-glass-pill` solid-translucent canvas HUD scrims, and reduced-motion / reduced-transparency / print fallbacks.
2. **Desktop Sticky Sidebar Layout Fix (`AppShell.tsx`, `GlassSidebar.tsx`):** Explicit horizontal flex shell (`md:flex md:flex-row md:items-start`) keeping `GlassSidebar` sticky alongside `<main className="flex-1 min-w-0">` on content routes and fixed overlay on full-bleed map routes; zero-layout-shift fixed `AmbientCausticsBg` and `LiquidGlassFilters`.
3. **Shared Host & Ambient Backdrop (`src/components/three/ThreeCanvasHost.tsx`, `AmbientCausticsBg.tsx`, `themeHelper.ts`):** Safe WebGL lifecycle manager with software-GL detection & fence-sync pacing plus fixed GLSL water-caustic shader backdrop for non-map routes.
4. **Interactive Data-Driven Three.js 3D Worlds:**
   - **World A (`HeroHydroCanvas.tsx` on `/`):** Real-time GLSL Narmada wave surface with live pointer wake ripples, click shockwaves, and 5 floating glass-and-titanium WTP hydro-prism chambers (`RoomEnvironment` IBL); both credited Wikimedia photos (`Sunrise_gwarighat.jpg`, `Bargi_Dam_Image.JPG`) preserved in 2-column tilt Liquid Glass landmark cards below.
   - **World B (`Cascade3DScene.tsx` on `/admin/simulator` & `/admin/map` 3D toggle):** Interactive Plant → Tank → Locality digital twin with animated tank water columns, curved `TubeGeometry` pipes, `InstancedMesh` flowing droplets, `OrbitControls` + collapsible camera HUD, hover tooltips, and click-to-toggle live outage simulation.
   - **World C (`HouseholdTank3D.tsx` on `/citizen/calculator`):** Interactive 3D glass cylindrical water tank with sloshing liquid surface responding to drag & slider changes and glowing Required Emergency Level threshold ring.
   - **World D (`Equity3DChart.tsx` on `/admin/allocation` & `Resilience3DGrid.tsx` on `/admin/analytics`):** 3D crystal prism bar comparison (Need-Weighted vs Nearest-First L/person, click-to-highlight zone row) and 3D repeated-failure & resilience tower matrix (click-to-inspect factors).
5. **Spatial 3D MapLibre Upgrade (`JabalpurMap.tsx`):** Default desktop 3D tilt (`pitch: 42, bearing: -14`), floating Liquid Glass 2D/3D toggle button, layered glowing glass-orb pins with specular highlight dots and pulsing outage halos, and 3D pitch-preserved replay camera easing.
6. **Full Firebase System Integration (Auth + Real-Time Cloud Firestore):** Provisioned Firestore database + `/firebase-applet-config.json` (with `VITE_FIREBASE_*` overrides and zero-key `localStorage` fallback), `/firebase-blueprint.json`, hardened `/firestore.rules` (deployed via RPC), real-time `onSnapshot` sync (`src/lib/firestoreSync.ts`, `store.ts`, `providers.tsx`) for `citizen_reports`, `users/{uid}/water_diary`, `users/{uid}` profile/Emergency Card, and `users/{uid}/saved_scenarios`, plus `CloudSyncPill` and `SavedScenariosBar`.
7. **Bilingual EN/HI Parity:** Added matching `cloud.*` and `three.*` keys across `src/i18n/en.json` and `src/i18n/hi.json`.
```


