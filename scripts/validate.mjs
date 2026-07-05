#!/usr/bin/env node
/**
 * Schema check for data/shortcuts.json — fails (exit 1) on any shortcut
 * missing required fields or holding out-of-range values. Also verifies the
 * #seedFallback copy embedded in index.html (the file:// fallback) matches.
 * No deps; Node 18+.
 *   node scripts/validate.mjs          # check
 *   node scripts/validate.mjs --sync   # rewrite the embedded copy, then check
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const FILE = join(ROOT, 'data', 'shortcuts.json');

const CATS = ['official', 'pops', 'under', 'lobby', 'garage'];
// Manhattan bbox with slack for approximate geometry
const BBOX = { minLng: -74.03, maxLng: -73.90, minLat: 40.68, maxLat: 40.88 };

let doc;
try {
  doc = JSON.parse(readFileSync(FILE, 'utf8'));
} catch (e) {
  console.error(`FAIL: cannot read/parse ${FILE}: ${e.message}`);
  process.exit(1);
}

const shortcuts = doc.shortcuts;
const errors = [];
const err = (id, msg) => errors.push(`  ${id}: ${msg}`);

if (!Array.isArray(shortcuts) || shortcuts.length === 0) {
  console.error('FAIL: "shortcuts" must be a non-empty array');
  process.exit(1);
}

const seen = new Set();
for (const s of shortcuts) {
  const id = typeof s.id === 'string' && s.id ? s.id : '(missing id)';
  if (id === '(missing id)') err(id, 'missing string "id"');
  else if (seen.has(id)) err(id, 'duplicate id');
  seen.add(id);

  if (typeof s.name !== 'string' || !s.name.trim()) err(id, 'missing "name"');
  if (!CATS.includes(s.cat)) err(id, `"cat" must be one of ${CATS.join('|')} (got ${JSON.stringify(s.cat)})`);
  if (typeof s.rel !== 'number' || s.rel < 0 || s.rel > 1) err(id, `"rel" must be a number 0–1 (got ${JSON.stringify(s.rel)})`);
  if (typeof s.gk !== 'boolean') err(id, `"gk" must be boolean (got ${JSON.stringify(s.gk)})`);

  if (s.hours !== null) {
    const ok = Array.isArray(s.hours) && s.hours.length === 2 &&
      s.hours.every(h => typeof h === 'number') &&
      s.hours[0] >= 0 && s.hours[0] < 24 &&
      s.hours[1] > s.hours[0] && s.hours[1] <= 30;
    if (!ok) err(id, `"hours" must be null or [open,close] with 0<=open<24, open<close<=30 (got ${JSON.stringify(s.hours)})`);
  } else if (!('hours' in s)) {
    err(id, 'missing "hours" (use null for 24h, never omit)');
  }

  if (s.days !== 'all' && s.days !== 'wk') err(id, `"days" must be 'all'|'wk' (got ${JSON.stringify(s.days)})`);

  if (!Array.isArray(s.path) || s.path.length < 2) {
    err(id, '"path" must be an array of >=2 [lng,lat] pairs');
  } else {
    s.path.forEach((p, i) => {
      if (!Array.isArray(p) || p.length !== 2 || p.some(v => typeof v !== 'number')) {
        err(id, `path[${i}] is not a [lng,lat] number pair`);
      } else if (p[0] < BBOX.minLng || p[0] > BBOX.maxLng || p[1] < BBOX.minLat || p[1] > BBOX.maxLat) {
        err(id, `path[${i}] = [${p}] outside Manhattan bbox — lng,lat swapped?`);
      }
    });
  }

  if (!('verified' in s)) {
    err(id, 'missing "verified" (use a "YYYY-MM" date or explicit null = unverified)');
  } else if (s.verified !== null && !/^\d{4}-\d{2}(-\d{2})?$/.test(s.verified)) {
    err(id, `"verified" must be null or YYYY-MM[-DD] (got ${JSON.stringify(s.verified)})`);
  }

  if (typeof s.cross !== 'string' || !s.cross.trim()) err(id, 'missing "cross"');
  if (typeof s.note !== 'string' || !s.note.trim()) err(id, 'missing "note"');
}

if (errors.length) {
  console.error(`FAIL: ${errors.length} problem(s) in ${shortcuts.length} shortcuts:\n${errors.join('\n')}`);
  process.exit(1);
}

// --- embedded fallback in index.html must match the canonical JSON ---
const INDEX = join(ROOT, 'index.html');
const raw = readFileSync(FILE, 'utf8').trim();
const html = readFileSync(INDEX, 'utf8');
const BLOCK = /(<script id="seedFallback" type="application\/json">\n)([\s\S]*?)(\n<\/script>)/;
const m = html.match(BLOCK);
if (!m) {
  console.error('FAIL: index.html has no #seedFallback block (needed for file:// mode)');
  process.exit(1);
}
if (process.argv.includes('--sync')) {
  writeFileSync(INDEX, html.replace(BLOCK, `$1${raw}$3`));
  console.log('synced #seedFallback in index.html from data/shortcuts.json');
} else {
  const same = (() => {
    try { return JSON.stringify(JSON.parse(m[2])) === JSON.stringify(doc); }
    catch { return false; }
  })();
  if (!same) {
    console.error('FAIL: embedded #seedFallback in index.html has drifted from data/shortcuts.json.\n  Fix: node scripts/validate.mjs --sync');
    process.exit(1);
  }
}

const unverified = shortcuts.filter(s => s.verified === null).length;
const gk = shortcuts.filter(s => s.gk).length;
console.log(`OK: ${shortcuts.length} shortcuts valid · ${shortcuts.length - unverified} verified / ${unverified} unverified · ${gk} gatekeeper-dependent`);
