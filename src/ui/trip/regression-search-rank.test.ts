/**
 * Regression (2026-12-05): searching "rodoviária" listed two lines and Rodoviária Coxipó before the
 * main bus terminal, and "ufmt" never showed the Cuiabá campus. Places matched by an alternative
 * name ("Rodoviária de Cuiabá", "UFMT") were re-ranked by their main name only and fell a whole
 * quality step. Runs on the shipped data files.
 */
import { expect, it, vi } from 'vitest';
import networkRaw from '../../../public/data/network.json?raw';
import placesRaw from '../../../public/data/places.json?raw';
import { decodeNetwork } from '../../data/codec';
import { decodePlaces, type EncodedPlaces } from '../../plan/places-codec';
import { buildPlaceIndex, searchIndex, toPlace } from '../../plan/places-search';
import { buildSearchIndex, search } from '../../state/search';

vi.stubGlobal('fetch', async () => ({ ok: false, status: 0 }));

const places = buildPlaceIndex(decodePlaces(JSON.parse(placesRaw) as EncodedPlaces));
const net = decodeNetwork(JSON.parse(networkRaw) as Parameters<typeof decodeNetwork>[0]);
const lines = buildSearchIndex(net.lines, net.stops);

async function first(query: string): Promise<string> {
  const { mergePlaces } = await import('./places');
  const found = searchIndex(places, query, 8).map((m) => ({
    ...toPlace(m.place),
    quality: m.quality,
  }));
  const top = mergePlaces(search(lines, query), found, query)[0];
  return top?.kind === 'place' ? top.place.name : `${top?.kind}`;
}

it('"rodoviária" finds the main bus terminal first', async () => {
  expect(await first('rodoviária')).toBe('Terminal Rodoviário Engenheiro Cássio Veiga de Sá');
});

it('"ufmt" finds the Cuiabá campus first, before lines that pass it', async () => {
  expect(await first('ufmt')).toBe('Universidade Federal de Mato Grosso');
});

// Regression (2026-12-05, r3 open item): "shopping pantanal" listed the BRT station first, because
// OpenStreetMap names it only "Shopping Pantanal"; its "Estação …" alternative name now names it.
it('"shopping pantanal" finds the mall first, the station named as a station', async () => {
  expect(await first('shopping pantanal')).toBe('Pantanal Shopping');
  const names = searchIndex(places, 'shopping pantanal', 3).map((m) => m.place.name);
  expect(names).toContain('Estação Shopping Pantanal');
});
