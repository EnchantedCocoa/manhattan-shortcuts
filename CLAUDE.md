# CLAUDE.md — Manhattan Shortcuts build guide

Interactive map of Manhattan pedestrian shortcuts (through-block passages) with a
reliability model. Current state: Phase 1 complete — single-file front end in
`index.html` (Leaflet, no build step), data layer in `data/shortcuts.json`
(schema-checked by `scripts/validate.mjs`), POPS snapshot script in
`scripts/fetch_pops.mjs`, zero-dep dev server in `scripts/serve.mjs`.

## Principles

- No WebGL/worker dependencies in the map path (Leaflet stays until vector styling is
  genuinely needed; MapLibre was removed after sandbox failures).
- Data is snapshot-first: external APIs are refresh mechanisms, never load-time
  dependencies. Every fetch has a rendered offline state.
- The reliability grammar is the product: solid = guaranteed, dashed = hours-bound,
  dotted = discretionary. Never add a shortcut without `rel`, `hours`, `gk`, and a
  `verified` date (or explicit `null` = unverified).
- Confidence updates are asymmetric: a denial report costs ~3x a success report.

## Commands

- Snapshot POPS: `node scripts/fetch_pops.mjs` (Node 18+, no deps)
- Mine candidates: `node scripts/fetch_candidates.mjs` (Overpass: corridors + two-sided-entrance buildings → data/candidates.json)
- Validate shortcut data: `node scripts/validate.mjs` (run after any edit to data/shortcuts.json)
- Re-sync file:// fallback: `node scripts/validate.mjs --sync` (rewrites #seedFallback in index.html; plain validate fails on drift)
- Serve locally: `node scripts/serve.mjs` (or `python3 -m http.server 8000`)
- There is no bundler, test suite, or framework yet. Keep it that way until Phase 2.

## Phased roadmap

### Phase 1 — extract data layer (small)
Move the `SEEDS` array out of `index.html` into `data/shortcuts.json`; load it the same
local-first way as POPS. Add a JSON-schema check script (`scripts/validate.mjs`) that
fails on any shortcut missing required fields. Keep index.html a single file otherwise.

### Phase 2 — verification backend (medium)
Tiny API (Hono or Express + SQLite/Postgres): `POST /reports {shortcut_id, ok}`,
`GET /shortcuts` returning seeds merged with report-adjusted confidence and
recency-decayed scores (confidence decays toward 0.5 as last-verified ages; half-life
~120 days for gk=true, ~365 otherwise). Front end swaps its in-memory `report()` for
these endpoints, degrading gracefully to read-only if the API is down.

### Phase 3 — candidate mining (medium/large)
- DONE (first pass): `scripts/fetch_candidates.mjs` pulls Overpass corridors/building
  passages AND buildings whose mapped entrances are 45–250 m apart (two-sided
  "Food Emporium pattern"), clipped to a coarse Manhattan polygon, deduped against
  seeds → `data/candidates.json`; rendered as a gray toggle layer.
- Remaining: Reddit/blog corpus extraction (LLM pipeline) → geocoded candidates.
- Candidates render in gray until a human verifies; never auto-promote.

### Phase 4 — routing (large, only after ≥100 verified edges)
Merge shortcut edges into an OSM pedestrian graph; time- and reliability-weighted
A→B routing ("minimize avenue exposure"). Do not start before edge density justifies it.

## Kill criteria / honesty checks

- If after 30 days of use the Tier-3 (lobby/garage) verified count is <15, the
  differentiation thesis is weak — reassess before building Phase 3/4.
- Remove any shortcut on documented owner objection; log removals.
- Never present unverified candidates with the same visual weight as verified lines.
