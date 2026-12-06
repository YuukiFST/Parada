import { describe, expect, it } from 'vitest';
import type { Network, Stop } from '../core/types';
import {
  BOX_MARGIN_M,
  interestOf,
  lineBox,
  PROBE_EVERY,
  subsetOf,
  type InterestInput,
} from './interest';
import { testNet } from './testNet';

function netWithStop(): Network {
  const n = testNet();
  const stop: Stop = { id: 'S1', nome: 'Ponto', lat: -15.6, lng: -56.05, trajetoIds: ['T1', 'T2'] };
  return { ...n, stops: [stop], stopById: new Map([['S1', stop]]) };
}

const base = (over: Partial<InterestInput>): InterestInput => ({
  route: { view: 'home' },
  net: netWithStop(),
  favLines: [],
  nearStops: [],
  vehicleLine: null,
  query: '',
  ...over,
});

describe('interestOf', () => {
  it('Início with no favourites: nothing at all', () => {
    expect(interestOf(base({}))).toEqual({ lines: [], ids: [], all: false });
  });

  it('Início with favourites: those lines only (unknown ids dropped)', () => {
    expect(interestOf(base({ favLines: ['L2', 'gone'] })).lines).toEqual(['L2']);
  });

  it('a line, a stop, a bus, Perto', () => {
    expect(interestOf(base({ route: { view: 'line', lineId: 'L1' } })).lines).toEqual(['L1']);
    expect(interestOf(base({ route: { view: 'stop', stopId: 'S1' } })).lines.sort()).toEqual([
      'L1',
      'L2',
    ]);
    expect(interestOf(base({ route: { view: 'vehicle', vehicleId: 'v1' } }))).toEqual({
      lines: [],
      ids: ['v1'],
      all: false,
    });
    expect(
      interestOf(base({ route: { view: 'vehicle', vehicleId: 'v1' }, vehicleLine: 'L2' })),
    ).toEqual({ lines: ['L2'], ids: ['v1'], all: false });
    expect(interestOf(base({ route: { view: 'near' } })).lines).toEqual([]);
    expect(interestOf(base({ route: { view: 'near' }, nearStops: ['S1'] })).lines).toHaveLength(2);
  });

  it('search: the whole fleet only while the query can be a fleet number', () => {
    expect(interestOf(base({ route: { view: 'search' }, query: 'centro' })).all).toBe(false);
    expect(interestOf(base({ route: { view: 'search' }, query: '1116' })).all).toBe(true);
  });
});

describe('subsetOf', () => {
  it('one box per line around its shapes, grown by the margin, and the probe rate', () => {
    const net = netWithStop();
    const s = subsetOf(net, { lines: ['L1'], ids: [], all: false });
    expect(s.probe).toBe(PROBE_EVERY);
    const b = lineBox(net, 'L1')!;
    expect(s.boxes).toEqual([b]);
    const dLat = BOX_MARGIN_M / 110_574;
    expect(b[1]).toBeCloseTo(-15.6 - dLat, 6);
    expect(b[3]).toBeCloseTo(-15.6 + dLat, 6);
    expect(b[0]).toBeLessThan(-56.1);
    expect(b[2]).toBeGreaterThan(-56.0);
  });
});
