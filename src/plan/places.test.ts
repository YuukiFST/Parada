import { describe, expect, it, vi } from 'vitest';
import { encodePlaces, type PlaceInput } from './places-codec';
import { createPlaces, placeFromPhoton, searchOnline } from './places';

const at = { lat: -15.6, lng: -56.1, alts: [], detail: null };
const MAIN: PlaceInput[] = [
  {
    ...at,
    name: 'Shopping Três Américas',
    kind: 'shopping',
    importance: 99,
    alts: ['Shopping 3 Américas'],
  },
  { ...at, name: 'Hospital Geral', kind: 'saude', importance: 85, lat: -15.6039, lng: -56.1011 },
  { ...at, name: 'Avenida Miguel Sutil', kind: 'rua', importance: 58 },
];
const MINOR: PlaceInput[] = [
  { ...at, name: 'Rua Treze de Junho', kind: 'rua', importance: 25, lat: -15.61, lng: -56.107 },
];
const meta = { builtAt: 't', osmBase: 'o' };

function fakeFiles() {
  const fetchJson = vi.fn((file: string) =>
    Promise.resolve(encodePlaces(file === 'places.json' ? MAIN : MINOR, meta)),
  );
  return { places: createPlaces({ fetchJson }), fetchJson };
}

describe('createPlaces', () => {
  it('serves a good match from the main file without fetching the minor streets', async () => {
    const { places, fetchJson } = fakeFiles();
    const out = await places.search('shoping 3 americas', 1);
    expect(out.map((p) => p.name)).toEqual(['Shopping Três Américas']);
    expect(out[0]).not.toHaveProperty('importance');
    expect(fetchJson.mock.calls.map((c) => c[0])).toEqual(['places.json']);
  });

  it('fetches the minor streets once when the main file has no good match', async () => {
    const { places, fetchJson } = fakeFiles();
    expect((await places.search('rua treze de junho')).map((p) => p.name)).toEqual([
      'Rua Treze de Junho',
    ]);
    await places.search('rua 13 de junho');
    expect(fetchJson.mock.calls.map((c) => c[0])).toEqual(['places.json', 'places-ruas.json']);
    expect(places.hasMinorStreets()).toBe(true);
  });

  it('keeps main results when the minor file cannot load (offline)', async () => {
    const fetchJson = vi.fn((file: string) =>
      file === 'places.json'
        ? Promise.resolve(encodePlaces(MAIN, meta))
        : Promise.reject(new Error('offline')),
    );
    const places = createPlaces({ fetchJson });
    expect((await places.search('hosp')).map((p) => p.name)).toEqual(['Hospital Geral']);
  });

  it('retries the main file after a failed load', async () => {
    let fail = true;
    const fetchJson = vi.fn((file: string) => {
      if (fail) {
        fail = false;
        return Promise.reject(new Error('offline'));
      }
      return Promise.resolve(encodePlaces(file === 'places.json' ? MAIN : MINOR, meta));
    });
    const places = createPlaces({ fetchJson });
    await expect(places.search('hospital')).rejects.toThrow('offline');
    expect((await places.search('hospital')).length).toBe(1);
  });

  it('names a point by the nearest landmark', async () => {
    const { places } = fakeFiles();
    const near = await places.nearest(-15.6039, -56.1012);
    expect(near?.name).toBe('Hospital Geral');
    expect(near?.distanceM).toBeLessThan(20);
  });
});

describe('online fallback (Photon)', () => {
  const feature = {
    geometry: { coordinates: [-56.0732882, -15.6119951] as [number, number] },
    properties: {
      osm_type: 'R',
      osm_id: 10253982,
      osm_key: 'shop',
      osm_value: 'mall',
      name: 'Shopping Três Américas',
      street: 'Avenida Brasília',
      district: 'Jardim das Américas',
      city: 'Cuiabá',
    },
  };

  it('maps a feature inside the coverage area and drops one outside', () => {
    expect(placeFromPhoton(feature)).toEqual({
      id: 'oR10253982',
      name: 'Shopping Três Américas',
      kind: 'shopping',
      detail: 'Avenida Brasília, Jardim das Américas, Cuiabá',
      lat: -15.6119951,
      lng: -56.0732882,
    });
    expect(placeFromPhoton({ ...feature, geometry: { coordinates: [13.4, 52.5] } })).toBeNull();
  });

  it('sends only the query and the coverage box, once', async () => {
    const fetchImpl = vi.fn<(url: string) => Promise<Response>>(() =>
      Promise.resolve(new Response(JSON.stringify({ features: [feature] }))),
    );
    const out = await searchOnline('shopping 3 americas', 5, fetchImpl as unknown as typeof fetch);
    expect(out).toHaveLength(1);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const url = new URL(String(fetchImpl.mock.calls[0]![0]));
    expect([...url.searchParams.keys()].sort()).toEqual(['bbox', 'limit', 'q']);
    expect(url.searchParams.get('bbox')).toBe('-56.25,-15.88,-55.76,-15.26');
  });

  it('does not call out for a query under 3 characters', async () => {
    const fetchImpl = vi.fn();
    expect(await searchOnline('ab', 5, fetchImpl as unknown as typeof fetch)).toEqual([]);
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});
