import { describe, expect, it } from 'vitest';
import {
  areaOf,
  classify,
  dedupe,
  detailFor,
  inArea,
  representativePoint,
  splitTiers,
  toCandidate,
  type Candidate,
  type OsmElement,
} from './places';

function cand(p: Partial<Candidate> & { name: string; lat: number; lng: number }): Candidate {
  return {
    osm: 'n1',
    alts: [],
    kind: 'servico',
    importance: 30,
    street: null,
    isNode: true,
    roadRank: 0,
    ...p,
  };
}

describe('classify', () => {
  it.each([
    [{ name: 'Shopping Três Américas', shop: 'mall' }, ['shopping', 85]],
    [{ name: 'Galeria 569', shop: 'mall' }, ['shopping', 60]],
    [{ name: 'Hospital Geral', amenity: 'hospital' }, ['saude', 85]],
    [{ name: 'UPA Morada do Ouro', amenity: 'clinic' }, ['saude', 72]],
    [
      { name: 'Terminal André Maggi', amenity: 'bus_station', public_transport: 'station' },
      ['terminal', 85],
    ],
    [{ name: 'Rua Treze de Junho', highway: 'residential' }, ['rua', 25]],
    [{ name: 'Avenida Miguel Sutil', highway: 'trunk' }, ['rua', 58]],
    [{ name: 'Praça Alencastro', highway: 'pedestrian' }, ['praca', 55]],
    [{ name: 'Quadra 54', place: 'city_block' }, null],
    [{ name: 'Estacionamento', amenity: 'parking' }, null],
    [{ name: '01', place: 'plot' }, null],
  ] as const)('%o → %o', (tags, want) => {
    expect(classify(tags)).toEqual(want);
  });

  it('raises importance for wikidata and keeps alternative names', () => {
    const c = toCandidate({
      type: 'relation',
      id: 10253982,
      center: { lat: -15.612, lng: -56.0738, lon: -56.0738 } as { lat: number; lon: number },
      tags: {
        name: 'Shopping Três Américas',
        shop: 'mall',
        wikidata: 'Q13144',
        alt_name: 'Shopping 3 Américas',
      },
    });
    expect(c?.importance).toBe(85 + 8 + 2);
    expect(c?.alts).toEqual(['Shopping 3 Américas']);
  });
});

describe('dedupe', () => {
  it('merges a mall node and its building outline, keeping the node point and both names', () => {
    const out = dedupe([
      cand({
        name: 'Pantanal Shopping',
        kind: 'shopping',
        importance: 87,
        lat: -15.5772,
        lng: -56.0719,
        isNode: false,
        osm: 'w1',
      }),
      cand({
        name: 'PANTANAL SHOPPING',
        kind: 'shopping',
        importance: 85,
        lat: -15.5775,
        lng: -56.0721,
        alts: ['Shopping Pantanal'],
      }),
    ]);
    expect(out).toHaveLength(1);
    expect(out[0]!.lat).toBe(-15.5775);
    expect(out[0]!.importance).toBe(87);
    expect(out[0]!.alts).toEqual(['Shopping Pantanal']);
  });

  it('keeps same-name places that are far apart (two Atacadão stores)', () => {
    const out = dedupe([
      cand({ name: 'Atacadão', kind: 'mercado', lat: -15.58, lng: -56.08 }),
      cand({ name: 'Atacadao', kind: 'mercado', lat: -15.65, lng: -56.13 }),
    ]);
    expect(out).toHaveLength(2);
  });

  it('chains segments of one street but splits same-name streets in different bairros', () => {
    const seg = (lat: number) =>
      cand({ name: 'Rua 1', kind: 'rua', importance: 25, lat, lng: -56.1, isNode: false });
    const out = dedupe([seg(-15.6), seg(-15.603), seg(-15.606), seg(-15.7)]);
    expect(out).toHaveLength(2);
  });

  it('does not merge a street with a landmark of the same name', () => {
    const out = dedupe([
      cand({ name: 'Goiabeiras', kind: 'rua', lat: -15.6, lng: -56.1 }),
      cand({ name: 'Goiabeiras', kind: 'shopping', lat: -15.6, lng: -56.1 }),
    ]);
    expect(out).toHaveLength(2);
  });
});

// A 1 km square bairro with a 200 m square hole in the middle.
const square = (w: number, s: number, e: number, n: number) => [
  { lat: s, lon: w },
  { lat: s, lon: e },
  { lat: n, lon: e },
  { lat: n, lon: w },
  { lat: s, lon: w },
];
const BAIRRO: OsmElement = {
  type: 'relation',
  id: 1,
  tags: { name: 'Centro Norte', admin_level: '10', boundary: 'administrative' },
  members: [
    { type: 'way', role: 'outer', geometry: square(-56.1, -15.6, -56.09, -15.59) },
    { type: 'way', role: 'inner', geometry: square(-56.096, -15.596, -56.094, -15.594) },
  ],
};
const CITY: OsmElement = {
  type: 'relation',
  id: 2,
  tags: { name: 'Cuiabá', admin_level: '8', boundary: 'administrative' },
  members: [{ type: 'way', role: 'outer', geometry: square(-56.2, -15.7, -56.0, -15.5) }],
};

describe('bairro lookup', () => {
  const area = areaOf(BAIRRO)!;

  it('tests points against outer rings and holes', () => {
    expect(inArea(area, -56.098, -15.598)).toBe(true);
    expect(inArea(area, -56.095, -15.595)).toBe(false);
    expect(inArea(area, -56.08, -15.595)).toBe(false);
  });

  it('labels a bairro inside its own polygon, outside the hole', () => {
    const p = representativePoint(area);
    expect(inArea(area, p.lng, p.lat)).toBe(true);
  });

  it('writes "bairro, cidade", falling back to the street', () => {
    const city = [areaOf(CITY)!];
    const inside = cand({
      name: 'Hospital Geral',
      kind: 'saude',
      lat: -15.598,
      lng: -56.098,
      street: 'Rua Treze de Junho',
    });
    expect(detailFor(inside, [area], city, [])).toBe('Centro Norte, Cuiabá');
    const hole = { ...inside, lat: -15.595, lng: -56.095 };
    expect(detailFor(hole, [area], city, [])).toBe('Rua Treze de Junho, Cuiabá');
    expect(detailFor({ ...hole, kind: 'rua' }, [area], city, [])).toBe('Cuiabá');
  });
});

describe('splitTiers', () => {
  it('keeps landmarks and main roads in the first file and moves minor streets out', () => {
    const p = (name: string, kind: 'rua' | 'saude', importance: number) => ({
      name,
      kind,
      importance,
      detail: null,
      lat: 0,
      lng: 0,
      alts: [],
    });
    const [main, minor] = splitTiers([
      p('Hospital Geral', 'saude', 85),
      p('Avenida Miguel Sutil', 'rua', 58),
      p('Rua Treze de Junho', 'rua', 25),
    ]);
    expect(main.map((x) => x.name)).toEqual(['Hospital Geral', 'Avenida Miguel Sutil']);
    expect(minor.map((x) => x.name)).toEqual(['Rua Treze de Junho']);
  });
});
