/**
 * Neighbourhood names drawn by the map itself (public/data/bairros.json, scripts/bairros.ts): the
 * basemap's tiles name almost none of Cuiabá's bairros. About 6 kB gzip, versioned by content, so
 * the service worker keeps it until it changes; never fetched in "Economia de dados".
 */
import type { FC } from './layers';

interface EncodedBairros {
  v: number;
  /** Names, most important first. */
  n: string[];
  /** [lng, lat, ...] in 1e-4°. */
  c: number[];
}

const QUANT = 1e4;

/** One point per bairro; `k` is its rank (0 first), the map's placement order where names collide. */
function bairrosFC(enc: EncodedBairros): FC {
  return {
    type: 'FeatureCollection',
    features: enc.n.map((nome, k) => ({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [enc.c[2 * k]! / QUANT, enc.c[2 * k + 1]! / QUANT] },
      properties: { nome, k },
    })),
  };
}

const version: unknown = import.meta.env.VITE_BAIRROS_VERSION;
let pending: Promise<FC> | null = null;

/** The bairros as GeoJSON; one download shared by every caller, retried after a failure. */
export function loadBairros(): Promise<FC> {
  pending ??= (async () => {
    const v = typeof version === 'string' && version ? `?v=${version}` : '';
    const res = await fetch(`${import.meta.env.BASE_URL}data/bairros.json${v}`);
    if (!res.ok) throw new Error(`GET data/bairros.json: HTTP ${res.status}`);
    return bairrosFC((await res.json()) as EncodedBairros);
  })();
  pending.catch(() => (pending = null));
  return pending;
}
