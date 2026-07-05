#!/usr/bin/env node
/**
 * Mine OpenStreetMap (Overpass API) for shortcut CANDIDATES in Manhattan.
 * Two heuristics:
 *   1. corridors — ways tagged highway=corridor / tunnel=building_passage /
 *      covered footways: passages someone already mapped as walkable.
 *   2. two-sided buildings — non-residential buildings whose mapped entrance
 *      nodes are 45–250 m apart (the "Food Emporium pattern": doors on two
 *      different streets, so the store doubles as a block-through).
 *
 * Snapshot to data/candidates.json. Candidates are NEVER auto-promoted:
 * the front end renders them gray until a human walks them.
 *
 * Zero deps, Node 18+.  Run: node scripts/fetch_candidates.mjs
 */
import { writeFile } from 'node:fs/promises';
import { readFileSync } from 'node:fs';

const OVERPASS = 'https://overpass-api.de/api/interpreter';
// Manhattan bbox (slight slack; east edge trimmed to cut Queens/Brooklyn noise)
const BBOX = '40.699,-74.020,40.882,-73.906';

async function overpass(query) {
  const res = await fetch(OVERPASS, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: 'data=' + encodeURIComponent(query)
  });
  if (!res.ok) throw new Error(`Overpass ${res.status} ${res.statusText}`);
  return res.json();
}

// coarse Manhattan outline [lng,lat] — the bbox spans both rivers, so clip NJ/Brooklyn/Queens/Bronx
const MANHATTAN = [
  [-74.020, 40.700], [-74.017, 40.730], [-74.012, 40.752], [-74.003, 40.770],
  [-73.990, 40.780], [-73.977, 40.796], [-73.963, 40.817], [-73.952, 40.832],
  [-73.947, 40.851], [-73.928, 40.879], [-73.910, 40.872], [-73.918, 40.856],
  [-73.930, 40.834], [-73.932, 40.808], [-73.938, 40.793], [-73.942, 40.781],
  [-73.953, 40.762], [-73.960, 40.751], [-73.968, 40.743], [-73.971, 40.727],
  [-73.974, 40.711], [-73.996, 40.703], [-74.020, 40.700]
];
function inManhattan(p) { // ray-cast point-in-polygon
  let inside = false;
  for (let i = 0, k = MANHATTAN.length - 1; i < MANHATTAN.length; k = i++) {
    const [xi, yi] = MANHATTAN[i], [xk, yk] = MANHATTAN[k];
    if ((yi > p[1]) !== (yk > p[1]) && p[0] < (xk - xi) * (p[1] - yi) / (yk - yi) + xi) inside = !inside;
  }
  return inside;
}

const distM = (a, b) => { // [lng,lat] haversine
  const R = 6371000, toR = Math.PI / 180;
  const dLat = (b[1] - a[1]) * toR, dLng = (b[0] - a[0]) * toR;
  const h = Math.sin(dLat / 2) ** 2 +
    Math.cos(a[1] * toR) * Math.cos(b[1] * toR) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
};
const pathLen = pts => pts.slice(1).reduce((s, p, i) => s + distM(pts[i], p), 0);
const mid = pts => pts[Math.floor(pts.length / 2)];

/* ---------- 1. mapped corridors & building passages ---------- */
async function mineCorridors() {
  const q = `[out:json][timeout:120];
(
  way["highway"="corridor"](${BBOX});
  way["tunnel"="building_passage"](${BBOX});
  way["highway"="footway"]["covered"="yes"](${BBOX});
  way["highway"="footway"]["indoor"="yes"](${BBOX});
);
out geom 600;`;
  const j = await overpass(q);
  const out = [];
  for (const w of j.elements || []) {
    if (!w.geometry || w.geometry.length < 2) continue;
    const path = w.geometry.map(g => [g.lon, g.lat]);
    const len = pathLen(path);
    if (len < 25 || len > 400) continue;              // too short to matter / too long to be a cut
    const t = w.tags || {};
    out.push({
      id: 'c-w' + w.id,
      name: t.name || t.description || (t['tunnel'] === 'building_passage' ? 'Building passage' : 'Mapped corridor'),
      src: 'osm-corridor',
      path,
      note: ['highway=' + (t.highway || ''), t.tunnel ? 'tunnel=' + t.tunnel : '', t.covered ? 'covered=' + t.covered : '', t.indoor ? 'indoor=' + t.indoor : '']
        .filter(Boolean).join(' · ') + ` · ${Math.round(len)}m`
    });
  }
  return out;
}

/* ---------- 2. buildings with doors on two sides (Food Emporium pattern) ---------- */
const RESIDENTIAL = /^(apartments|residential|house|detached|terrace|dormitory|semidetached_house)$/;
async function mineTwoSided() {
  const q = `[out:json][timeout:180];
node["entrance"~"^(yes|main)$"](${BBOX})->.e;
way(bn.e)["building"];
out body;
.e out skel;`;
  const j = await overpass(q);
  const nodes = new Map(), ways = [];
  for (const el of j.elements || []) {
    if (el.type === 'node') nodes.set(el.id, [el.lon, el.lat]);
    else if (el.type === 'way') ways.push(el);
  }
  const out = [];
  for (const w of ways) {
    const t = w.tags || {};
    if (RESIDENTIAL.test(t.building || '')) continue;  // two doors on one street ≠ a cut
    const ents = (w.nodes || []).map(id => nodes.get(id)).filter(Boolean);
    if (ents.length < 2) continue;
    // farthest entrance pair
    let best = null, bd = 0;
    for (let i = 0; i < ents.length; i++) for (let k = i + 1; k < ents.length; k++) {
      const d = distM(ents[i], ents[k]);
      if (d > bd) { bd = d; best = [ents[i], ents[k]]; }
    }
    // Manhattan mid-block building depth ≈ 60–100 m; under 45 m is likely same-street doors
    if (bd < 45 || bd > 250) continue;
    const label = t.name || [t['addr:housenumber'], t['addr:street']].filter(Boolean).join(' ') || 'Unnamed building';
    out.push({
      id: 'c-b' + w.id,
      name: label + ' — doors ' + Math.round(bd) + 'm apart',
      src: 'osm-entrances',
      path: best,
      note: [t.building && 'building=' + t.building, t.shop && 'shop=' + t.shop, t.amenity && 'amenity=' + t.amenity]
        .filter(Boolean).join(' · ') || 'building'
    });
  }
  return out;
}

/* ---------- assemble, dedupe against seeds, snapshot ---------- */
const seeds = JSON.parse(readFileSync(new URL('../data/shortcuts.json', import.meta.url), 'utf8')).shortcuts;
const seedMids = seeds.map(s => mid(s.path));

const [corridors, twoSided] = await Promise.all([mineCorridors(), mineTwoSided()]);
const all = [...corridors, ...twoSided]
  .filter(c => inManhattan(mid(c.path)))                         // clip NJ / other boroughs
  .filter(c => !seedMids.some(m => distM(m, mid(c.path)) < 70)); // already a seed → skip

await writeFile(new URL('../data/candidates.json', import.meta.url),
  JSON.stringify({
    fetched: new Date().toISOString(),
    source: 'OpenStreetMap via Overpass API (ODbL)',
    corridors: corridors.length, twoSided: twoSided.length, kept: all.length,
    candidates: all
  }, null, 1));

console.log(`Mined ${corridors.length} corridors + ${twoSided.length} two-sided buildings; kept ${all.length} after seed dedupe → data/candidates.json`);
