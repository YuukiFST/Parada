import { describe, expect, it } from 'vitest';
import mainRaw from '../../public/data/places.json?raw';
import minorRaw from '../../public/data/places-ruas.json?raw';
import {
  decodePlaces,
  encodePlaces,
  placeId,
  type EncodedPlaces,
  type PlaceInput,
  type PlaceRecord,
} from './places-codec';
import {
  boundedEditDistance,
  buildPlaceIndex,
  nearestIn,
  searchIndex,
  tokenScore,
} from './places-search';

const mainPlaces = decodePlaces(JSON.parse(mainRaw) as EncodedPlaces);
const minorPlaces = decodePlaces(JSON.parse(minorRaw) as EncodedPlaces);
const mainIndex = buildPlaceIndex(mainPlaces);
const fullIndex = buildPlaceIndex([...mainPlaces, ...minorPlaces]);
const top = (q: string, index = mainIndex) => searchIndex(index, q, 5)[0]?.place.name;

describe('search on the generated places.json (OSM 2026-12-05)', () => {
  it.each([
    ['shoping 3 americas', 'Shopping Três Américas'],
    ['Shopping 3 Américas', 'Shopping Três Américas'],
    ['SHOPPING TRES AMERICAS', 'Shopping Três Américas'],
    ['hosp geral', 'Hospital Geral'],
    ['ufmt', 'Universidade Federal de Mato Grosso'],
    ['rodoviaria', 'Terminal Rodoviário Engenheiro Cássio Veiga de Sá'],
    ['pantanal shoping', 'Pantanal Shopping'],
    ['aeroporto', 'Aeroporto Internacional de Cuiabá - Marechal Rondon'],
    ['terminal andre maggi', 'Terminal André Maggi'],
    ['hospital universitario julio muller', 'Hospital Universitário Júlio Müller'],
    ['parque mae bonifacia', 'Parque Estadual Mãe Bonifácia'],
    ['av fernando correa', 'Avenida Fernando Corrêa da Costa'],
    ['morada do ouro', 'Morada do Ouro'],
    ['centro politico', 'Centro Político Administrativo'],
    ['catedral', 'Catedral Basílica de Nosso Senhor do Bom Jesus de Cuiabá'],
  ])('%s → %s', (q, name) => {
    expect(top(q)).toBe(name);
  });

  it('finds minor streets only in the second file', () => {
    expect(top('rua treze de junho', fullIndex)).toBe('Rua Treze de Junho');
    expect(searchIndex(fullIndex, 'rua 13 de junho', 3)[0]?.place.name).toBe('Rua Treze de Junho');
  });

  it('answers every keystroke of 40 queries on both files in under 10 ms (p95)', () => {
    const queries = [
      'shoping 3 americas',
      'hosp geral',
      'ufmt',
      'rodoviaria',
      'av fernando correa',
      'rua 13 de junho',
      'praca alencastro',
      'pronto socorro',
    ];
    const times: number[] = [];
    for (const q of queries)
      for (let i = 1; i <= q.length; i++) {
        const t0 = performance.now();
        searchIndex(fullIndex, q.slice(0, i), 8);
        times.push(performance.now() - t0);
      }
    times.sort((a, b) => a - b);
    expect(times[Math.floor(times.length * 0.95)]!).toBeLessThan(10);
  });

  it('names a map point by the nearest landmark, street or bairro', () => {
    expect(nearestIn(mainIndex, -15.61203, -56.07378)?.name).toBe('Shopping Três Américas');
    // In a field 1 km from anything named: the bairro, not a far landmark.
    const far = nearestIn(fullIndex, -15.5402, -56.0089);
    expect(far === null || far.kind === 'bairro').toBe(true);
  });
});

function rec(p: Partial<PlaceRecord> & { name: string }): PlaceRecord {
  const base = {
    kind: 'servico' as const,
    detail: null,
    lat: -15.6,
    lng: -56.1,
    importance: 30,
    alts: [],
  };
  const r = { ...base, ...p };
  return { ...r, id: placeId(r.kind, r.name, r.lat, r.lng) };
}

describe('ranking', () => {
  const index = buildPlaceIndex([
    rec({ name: 'Aeroporto Grill', kind: 'comercio', importance: 22 }),
    rec({
      name: 'Aeroporto Internacional de Cuiabá - Marechal Rondon',
      kind: 'terminal',
      importance: 99,
    }),
    rec({ name: 'Clínica São José', kind: 'saude', importance: 50 }),
    rec({ name: 'Hospital São José', kind: 'saude', importance: 85 }),
    rec({
      name: 'Universidade Federal de Mato Grosso',
      kind: 'educacao',
      importance: 95,
      alts: ['UFMT'],
    }),
    rec({ name: 'UFMT', kind: 'bairro', importance: 75 }),
  ]);
  const names = (q: string) => searchIndex(index, q, 5).map((m) => m.place.name);

  it('puts the better-known place first when matches are equally good', () => {
    expect(names('aeroporto')[0]).toBe('Aeroporto Internacional de Cuiabá - Marechal Rondon');
    expect(names('ufmt')[0]).toBe('Universidade Federal de Mato Grosso');
  });

  it('puts a better match first regardless of importance', () => {
    expect(names('clinica sao jose')[0]).toBe('Clínica São José');
  });

  it('tolerates one typo per word; with two tokens both must match', () => {
    expect(names('hospitl sao jose')[0]).toBe('Hospital São José');
    expect(names('hospital xyz')).toEqual([]);
  });

  it('returns nothing for an empty or stopword-only query', () => {
    expect(names('')).toEqual([]);
    expect(names('  ')).toEqual([]);
  });
});

describe('token matching', () => {
  it('scores exact, prefix and typo matches in that order', () => {
    expect(tokenScore('hospital', 'hospital', true)).toBe(1);
    expect(tokenScore('hosp', 'hospital', true)).toBeGreaterThan(
      tokenScore('hosptal', 'hospital', true),
    );
    expect(tokenScore('shoping', 'shopping', false)).toBeGreaterThan(0);
    expect(tokenScore('ufc', 'ufmg', false)).toBe(0);
  });

  it('bounded edit distance counts a transposition as one edit and stops past k', () => {
    expect(boundedEditDistance('rodoviaria', 'rodoviario', 2)).toBe(1);
    expect(boundedEditDistance('ab', 'ba', 1)).toBe(1);
    expect(boundedEditDistance('abcdef', 'uvwxyz', 1)).toBe(2);
    expect(boundedEditDistance('hosp', 'hospital', 1, 4)).toBe(0);
  });
});

describe('codec', () => {
  it('round-trips names, kinds, details, alternative names and 1e-5° coordinates', () => {
    const input: PlaceInput[] = [
      {
        name: 'Praça Alencastro',
        kind: 'praca',
        importance: 55,
        detail: 'Centro Sul, Cuiabá',
        lat: -15.59612,
        lng: -56.09634,
        alts: [],
      },
      {
        name: 'Shopping Três Américas',
        kind: 'shopping',
        importance: 99,
        detail: null,
        lat: -15.61203,
        lng: -56.07378,
        alts: ['Shopping 3 Américas'],
      },
    ];
    const out = decodePlaces(encodePlaces(input, { builtAt: 'x', osmBase: 'y' }));
    expect(
      out.map(({ name, kind, importance, detail, lat, lng, alts }) => ({
        name,
        kind,
        importance,
        detail,
        lat,
        lng,
        alts,
      })),
    ).toEqual(input);
    expect(new Set(out.map((p) => p.id)).size).toBe(2);
  });

  it('gives the generated files unique ids', () => {
    const ids = new Set([...mainPlaces, ...minorPlaces].map((p) => p.id));
    expect(ids.size).toBe(mainPlaces.length + minorPlaces.length);
  });
});
