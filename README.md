# CUT·THRU — Manhattan shortcut map (prototype)

An interactive field guide to Manhattan's through-block passages: official passageways, POPS, underground concourses, pass-through lobbies, and discretionary garage cuts — with a reliability "line grammar" (solid = guaranteed, dashed = hours-bound, dotted = depends on who's at the desk) and a day + hour dial that re-renders passability for any day of the week.

UI features: hover/selection linking between the list and the map, a "near me" locate button (sorts the list by walking distance), dark basemap (auto from system theme, manual toggle), zoom-adaptive rendering (below z15 lines collapse to entrance dots and the POPS/candidate layers hide), and a desktop ⇄ mobile layout toggle (auto under 760px; mobile mode uses a bottom-sheet sidebar).

## Run it

**Easiest:** double-click `index.html`. Browsers block `fetch()` of local files over
`file://`, so the page falls back to an embedded copy of the shortcut data (the status
strip says "embedded copy · file:// mode") and pulls POPS live from NYC Open Data.

**Full mode** (fresh JSON + local POPS snapshot) — serve the folder:

```bash
# 1. Snapshot the POPS registry (recommended; needs Node 18+)
node scripts/fetch_pops.mjs

# 2. Serve (either works)
node scripts/serve.mjs             # zero-dep static server on :8000
python3 -m http.server 8000
# open http://localhost:8000
```

After editing `data/shortcuts.json`, re-validate and re-sync the embedded copy:

```bash
node scripts/validate.mjs --sync   # rewrites the #seedFallback block in index.html
node scripts/validate.mjs          # plain check; exits 1 on schema errors or drift
```

If you skip step 1, the page falls back to calling the live Socrata API directly from the browser — which works fine in any normal browser but fails in sandboxed preview panes (this is why the "API unreachable" message appears inside chat-app file previews).

## Data sources

- **POPS registry** — NYC Open Data, dataset `rvih-nhyn` (Dept. of City Planning). Local snapshot via `scripts/fetch_pops.mjs`, live fallback in-page. Arcade/through-block types render tinted blue; plain plazas gray.
- **Candidates** — OpenStreetMap via Overpass (`scripts/fetch_candidates.mjs`): mapped corridors/building passages, plus non-residential buildings whose entrance nodes sit 45–250 m apart (doors on two streets — the "supermarket cut" pattern). Gray dashed layer, toggleable, never shown at seed weight.
- **Weather** — Open-Meteo (keyless). Drives "shelter mode" when precipitating.
- **Basemap** — CARTO light raster tiles over OpenStreetMap data.
- **Seed shortcuts** — hand-compiled in `data/shortcuts.json` (35 entries; schema-checked by `scripts/validate.mjs`); geometries are approximate desire lines pending field verification. Unverified entries render as thin lines, never at full visual weight.

## Known limitations (prototype)

- Field-report buttons persist to this browser's localStorage only; Phase 2 replaces that with a small API + database. Base confidence in the JSON stays pristine — reports are applied at render time (a denial costs ~3x a success).
- Seed geometry is placed to ~30 m, not surveyed.
- No routing engine yet ("A to B minimizing avenue exposure" is a later phase).

See CLAUDE.md for the phased build plan intended for Claude Code.
