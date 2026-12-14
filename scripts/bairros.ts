/**
 * Neighbourhood names for the map, cut from the places index: the basemap's tiles name almost no
 * bairro of Cuiabá and Várzea Grande (OpenStreetMap maps most of them as boundaries, which the
 * tiles do not label), so the map draws its own from these. Data © OpenStreetMap contributors,
 * ODbL 1.0, as places.json.
 *
 *   node scripts/bairros.ts     (run by `pnpm places` after it writes places.json)
 *
 * Reads public/data/places.json, writes public/data/bairros.json:
 *   { v: 1, n: names, most important first, c: [lng, lat, ...] in 1e-4° (about 11 m) }
 * A pure function of places.json, so the client versions it with places.json's hash.
 */
import { readFile, rename, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { decodePlaces, type EncodedPlaces } from '../src/plan/places-codec.ts';

const BAIRROS_FORMAT_VERSION = 1;
const QUANT = 1e4;

const DATA = resolve(import.meta.dirname, '..', 'public', 'data');
const places = decodePlaces(
  JSON.parse(await readFile(join(DATA, 'places.json'), 'utf8')) as EncodedPlaces,
);
const bairros = places
  .filter((p) => p.kind === 'bairro')
  // Most important first: the map places labels in this order where they would collide.
  .sort((a, b) => b.importance - a.importance || a.name.localeCompare(b.name, 'pt-BR'));
const out = {
  v: BAIRROS_FORMAT_VERSION,
  n: bairros.map((p) => p.name),
  c: bairros.flatMap((p) => [Math.round(p.lng * QUANT), Math.round(p.lat * QUANT)]),
};
const file = join(DATA, 'bairros.json');
await writeFile(`${file}.tmp`, JSON.stringify(out));
await rename(`${file}.tmp`, file);
console.log(`bairros.json: ${bairros.length} bairros`);
