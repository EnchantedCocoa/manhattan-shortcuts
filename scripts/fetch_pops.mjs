#!/usr/bin/env node
/**
 * Snapshot the NYC POPS registry (Socrata dataset rvih-nhyn) to data/pops.json.
 * Zero dependencies — Node 18+ (built-in fetch).
 *
 *   node scripts/fetch_pops.mjs
 *
 * Re-run whenever you want fresh data (the dataset updates ~every 6 months).
 * Optional: get a free Socrata app token and set SODA_APP_TOKEN to avoid
 * shared-pool throttling — not required for this volume.
 */
import { writeFile, mkdir } from 'node:fs/promises';

const URL = 'https://data.cityofnewyork.us/resource/rvih-nhyn.json'
  + '?$limit=2000&$where=' + encodeURIComponent("borough_name='Manhattan'")
  + '&$select=' + encodeURIComponent(
      'pops_number,building_name,building_address_with_zip,building_location,'
    + 'public_space_type,hour_of_access_required,amenities_required,latitude,longitude');

const headers = process.env.SODA_APP_TOKEN
  ? { 'X-App-Token': process.env.SODA_APP_TOKEN } : {};

const res = await fetch(URL, { headers });
if (!res.ok) {
  console.error(`Socrata returned ${res.status} ${res.statusText}`);
  process.exit(1);
}
const rows = await res.json();
const withCoords = rows.filter(d => d.latitude && d.longitude);

await mkdir(new globalThis.URL('../data', import.meta.url), { recursive: true });
await writeFile(
  new globalThis.URL('../data/pops.json', import.meta.url),
  JSON.stringify({ fetched: new Date().toISOString(), source: URL, count: withCoords.length, data: withCoords }, null, 1)
);

const thru = withCoords.filter(d => /arcade|through|covered|galleria/i.test(d.public_space_type || '')).length;
console.log(`Saved ${withCoords.length} Manhattan POPS (${thru} arcade/through-block types) → data/pops.json`);
console.log(`Skipped ${rows.length - withCoords.length} rows without coordinates.`);
