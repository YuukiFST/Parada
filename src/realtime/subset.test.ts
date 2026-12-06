import { describe, expect, it } from 'vitest';
import raw1 from '../../fixtures/gtfs/mapamtu/vehicles-1.json?raw';
import { parsePayload } from './feed';
import {
  compactJson,
  filterBody,
  fnvNum,
  isEmptySubset,
  parseSubset,
  subsetQuery,
  type Subset,
} from './subset';
import { slimUpstream, type SlimVehicle } from './wire';

const body = slimUpstream(JSON.parse(raw1))!;
const bus = (o: Partial<SlimVehicle>): SlimVehicle => ({
  i: 'x',
  l: '1',
  a: -15.6,
  o: -56.1,
  b: 10,
  s: 20,
  t: 1.8e9,
  r: null,
  n: null,
  p: null,
  d: null,
  ...o,
});
const sub = (o: Partial<Subset>): Subset => ({ lines: [], boxes: [], ids: [], ...o });
const ids = (v: SlimVehicle[]) => v.map((x) => x.i).sort();

describe('subset filter', () => {
  const fleet = [
    bus({ i: 'onLine', r: 'L1' }),
    bus({ i: 'otherLine', r: 'L2' }),
    bus({ i: 'freeIn', a: -15.6, o: -56.1 }),
    bus({ i: 'freeOut', a: -15.9, o: -56.4 }),
    bus({ i: 'followed', r: 'L3', a: -15.9, o: -56.4 }),
  ];
  const run = (s: Subset) => ids(filterBody({ updatedAt: 1, v: fleet }, s).v);

  it('keeps the requested lines, labelled buses of other lines stay out', () => {
    expect(run(sub({ lines: ['L1'] }))).toEqual(['onLine']);
  });

  it('keeps buses with no line inside a box only', () => {
    expect(run(sub({ lines: ['L1'], boxes: [[-56.2, -15.7, -56.0, -15.5]] }))).toEqual([
      'freeIn',
      'onLine',
    ]);
    // A labelled bus inside the box is not taken: its line is known and not requested.
    expect(run(sub({ boxes: [[-56.2, -15.7, -56.0, -15.5]], lines: ['L9'] }))).toEqual(['freeIn']);
  });

  it('keeps listed ids whatever their line or place', () => {
    expect(run(sub({ ids: ['followed'] }))).toEqual(['followed']);
  });

  it('adds the same probe buses for every request', () => {
    const labelled = body.v.filter((v) => v.r !== null);
    const probes = labelled.filter((v) => fnvNum(v.i) % 2 === 0).map((v) => v.i);
    expect(probes.length / labelled.length).toBeGreaterThan(0.35);
    expect(probes.length / labelled.length).toBeLessThan(0.65);
    const got = filterBody(body, sub({ lines: ['nope'], probe: 2 })).v.map((v) => v.i);
    expect(got.sort()).toEqual(probes.sort());
    // Probes never include buses with no line.
    expect(got.every((i) => body.v.find((v) => v.i === i)!.r !== null)).toBe(true);
  });

  it('an empty request is nothing to show; todos is the whole fleet', () => {
    expect(isEmptySubset(sub({}))).toBe(true);
    expect(isEmptySubset(sub({ probe: 2, boxes: [[0, 0, 1, 1]] }))).toBe(true);
    expect(subsetQuery(sub({}))).toBe('');
    expect(run(sub({}))).toEqual([]);
    expect(run(sub({ all: true }))).toEqual(ids(fleet));
  });
});

describe('subset query', () => {
  it('is canonical: sorted, deduplicated, boxes rounded outward to 3 decimals', () => {
    const q = subsetQuery(
      sub({
        lines: ['b', 'a', 'b'],
        ids: ['9', '1'],
        boxes: [[-56.12341, -15.70001, -56.00001, -15.49999]],
        probe: 2,
      }),
    );
    expect(q).toBe('linhas=a,b&bbox=-56.124,-15.701,-56.000,-15.499&ids=1,9&amostra=2');
    const back = parseSubset(new URLSearchParams(q));
    expect(back).toEqual({
      lines: ['a', 'b'],
      ids: ['1', '9'],
      boxes: [[-56.124, -15.701, -56, -15.499]],
      probe: 2,
    });
  });

  it('no parameter is the legacy request; malformed ones are rejected', () => {
    expect(parseSubset(new URLSearchParams(''))).toBeNull();
    expect(parseSubset(new URLSearchParams('todos=1'))).toMatchObject({ all: true });
    for (const bad of [
      'linhas=a b',
      'bbox=1,2,3',
      'bbox=3,0,1,1',
      'bbox=a,b,c,d',
      'amostra=-1',
      'amostra=x',
      `ids=${Array.from({ length: 60 }, (_, i) => i).join(',')}`,
    ])
      expect(parseSubset(new URLSearchParams(bad)), bad).toBe('bad');
  });
});

describe('compact format', () => {
  it('round-trips through the client parser with no precision lost', () => {
    const json = JSON.parse(`{"now":1,${compactJson(body).slice(1)}`) as unknown;
    const a = parsePayload(json)!;
    const b = parsePayload({ now: 1, ...body })!;
    expect(a.vehicles).toEqual(b.vehicles);
    expect(a.updatedAt).toBe(body.updatedAt);
  });

  it('is smaller than the legacy format', () => {
    expect(compactJson(body).length).toBeLessThan(JSON.stringify(body).length * 0.8);
  });
});
