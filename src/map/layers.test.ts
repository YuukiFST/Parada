import { describe, expect, it } from 'vitest';
import type { DisplayState, MatchedPosition, Network, VehicleView } from '../core/types';
import { fix, testNet, view } from '../state/testNet';
import { busIconId } from './busIcon';
import { displayStateOf, vehicleSentido, vehiclesFC, type VehicleProps } from './layers';

/** testNet plus the VOLTA sibling of T1 and one stop served only by T1 (IDA). */
function net(): Network {
  const n = testNet();
  const t1 = n.trajetoById.get('T1')!;
  const volta = { ...t1, id: 'T1v', sentido: 'volta' as const, headsign: 'Volta' };
  n.trajetos.push(volta);
  n.trajetoById.set(volta.id, volta);
  n.lineById.get('L1')!.trajetoIds.push(volta.id);
  const stop = { id: 'S1', nome: 'Praça', lat: -15.6, lng: -56.05, trajetoIds: ['T1'] };
  n.stops.push(stop);
  n.stopById.set(stop.id, stop);
  return n;
}
const N = net();

const match = (trajetoId: string): MatchedPosition => ({
  trajetoId,
  distM: 100,
  lat: -15.6,
  lng: -56.05,
  bearingDeg: 90,
  offsetM: 4,
});

/** A bus on line L1, reported on `trajetoId`, in the given display state. */
function bus(
  id: string,
  trajetoId: string,
  displayState: DisplayState | undefined,
  over: Partial<VehicleView> = {},
): VehicleView {
  const onShape = displayState === 'on-route' || displayState === 'uncertain';
  return view(
    fix(id, {
      lineId: 'L1',
      lineNumber: '307',
      trajetoId,
      sentido: N.trajetoById.get(trajetoId)!.sentido,
    }),
    {
      ...(displayState ? { displayState } : {}),
      match: onShape ? match(trajetoId) : null,
      bearingDeg: 90,
      ...over,
    },
  );
}

const props = (fc: ReturnType<typeof vehiclesFC>): Record<string, VehicleProps> =>
  Object.fromEntries(fc.features.map((f) => [f.properties.id, f.properties]));

describe('vehiclesFC: one distinct marker per display state', () => {
  const views = [
    bus('on', 'T1', 'on-route'),
    bus('unc', 'T1', 'uncertain'),
    bus('off', 'T1', 'off-route', { offsetM: 240 }),
    bus('un', 'T1', 'unassigned'),
    bus('old', 'T1', 'stale', { stale: true }),
  ];
  const p = props(vehiclesFC(N, views, 'L1', null));

  it('on-route: a solid long bus in its direction colour, rotated to the engine bearing', () => {
    expect(p.on).toMatchObject({ st: 'on-route', c: 'ida', b: 90, o: 0, s: 0 });
    expect(p.on!.i).toBe(busIconId('ida', 'h', 'f'));
  });
  it('uncertain: the ink token, never rotated, claims no direction', () => {
    expect(p.unc).toMatchObject({ st: 'uncertain', c: 'unico', b: -1 });
    expect(p.unc!.i).toBe(busIconId('unico', 'n', 'f'));
  });
  it('off-route: the ink bus at its reported position with the dashed ring', () => {
    expect(p.off).toMatchObject({ st: 'off-route', c: 'unico', o: 1 });
    expect(p.off!.i).toBe(busIconId('unico', 'h', 'f')); // the feed's direction is unchecked
  });
  it('unassigned: grey', () => {
    expect(p.un).toMatchObject({ st: 'unassigned', c: 'none', o: 0 });
  });
  it('stale: hollow, label kept readable', () => {
    expect(p.old).toMatchObject({ st: 'stale', s: 1, c: 'ida' });
    expect(p.old!.i).toBe(busIconId('ida', 'h', 's'));
  });
  it('gives the five states five different images or rings', () => {
    const looks = new Set(Object.values(p).map((x) => `${x.i}|${x.o}`));
    expect(looks.size).toBe(5);
  });
});

describe('displayStateOf: engines without displayState fall back to stale and match', () => {
  it('reads stale, match, trajeto in that order', () => {
    expect(displayStateOf(bus('a', 'T1', undefined, { stale: true }))).toBe('stale');
    expect(displayStateOf(bus('a', 'T1', undefined, { match: match('T1') }))).toBe('on-route');
    expect(displayStateOf(bus('a', 'T1', undefined))).toBe('off-route');
    expect(displayStateOf(view(fix('a')))).toBe('unassigned');
  });
});

describe('direction key comes from the engine trajeto, never fix.sentido', () => {
  it('a bus the feed labels volta but the engine put on the ida sibling gets the ida key', () => {
    const v = bus('w', 'T1v', 'on-route', { match: match('T1'), inferredTrajetoId: 'T1' });
    expect(v.fix.sentido).toBe('volta');
    expect(vehicleSentido(N, v)).toBe('ida');
    expect(props(vehiclesFC(N, [v], 'L1', null)).w).toMatchObject({ c: 'ida' });
    // Same correction before a match exists (e.g. uncertain or off its shape).
    const held = bus('h', 'T1v', 'off-route', { inferredTrajetoId: 'T1' });
    expect(props(vehiclesFC(N, [held], 'L1', null)).h).toMatchObject({ c: 'ida' });
  });
  it('rotates from bearingDeg only; null bearing draws the token', () => {
    const raw = bus('r', 'T1', 'on-route', {
      bearingDeg: null,
      fix: { ...fix('r', { lineId: 'L1', trajetoId: 'T1' }), headingDeg: 45 },
    });
    expect(props(vehiclesFC(N, [raw], 'L1', null)).r).toMatchObject({ b: -1 });
    expect(props(vehiclesFC(N, [raw], 'L1', null)).r!.i).toBe(busIconId('ida', 'n', 'f'));
  });
  it('IDA and VOLTA get different images (shape cue beside colour)', () => {
    const p = props(
      vehiclesFC(N, [bus('i', 'T1', 'on-route'), bus('v', 'T1v', 'on-route')], 'L1', null),
    );
    expect(p.i!.c).toBe('ida');
    expect(p.v!.c).toBe('volta');
    expect(p.i!.i).not.toBe(p.v!.i);
  });
});

describe('colour and labels follow the selection', () => {
  const views = [
    bus('a', 'T1', 'on-route'),
    bus('b', 'T1v', 'on-route'),
    view(fix('c'), { displayState: 'unassigned', bearingDeg: 10 }),
    view(fix('d', { lineId: 'L2', lineNumber: '501', trajetoId: 'T2' }), {
      displayState: 'on-route',
      match: match('T2'),
      bearingDeg: 0,
    }),
  ];
  it('home map: buses with a line are ink, no line grey, labels compete by priority', () => {
    const p = props(vehiclesFC(N, views, null, null));
    expect(p.a).toMatchObject({ c: 'unico', n: '307', must: 0, lp: 2 });
    expect(p.b).toMatchObject({ c: 'unico', must: 0 });
    expect(p.c).toMatchObject({ c: 'none', n: 'Carro Pc', u: 1, must: 0, lp: 3 });
  });
  it('selected stop: hues only on buses whose trajeto serves it', () => {
    const p = props(vehiclesFC(N, views, null, null, 'S1'));
    expect(p.a).toMatchObject({ c: 'ida', lp: 1, must: 0 });
    expect(p.b).toMatchObject({ c: 'unico', lp: 2 });
    expect(p.d).toMatchObject({ c: 'unico' });
  });
  it('selected line: its buses in their direction, no line-number labels', () => {
    const p = props(vehiclesFC(N, views, 'L1', null));
    expect(Object.keys(p).sort()).toEqual(['a', 'b']);
    expect(p.a).toMatchObject({ c: 'ida', n: '', must: 0, lp: 1 });
    expect(p.b).toMatchObject({ c: 'volta', n: '', must: 0 });
  });
  it('selected bus: hue, its fleet number first and always', () => {
    const p = props(vehiclesFC(N, views, null, 'd'));
    expect(p.d).toMatchObject({ c: 'ida', n: 'Carro Pd', sel: 1, must: 2, lp: 0 });
    const q = props(vehiclesFC(N, views, 'L1', 'a'));
    expect(q.a).toMatchObject({ n: 'Carro Pa', must: 2 });
    expect(q.b).toMatchObject({ n: '' });
  });
  it('inferred line: "~" label and dashed image', () => {
    const v = view(fix('x'), {
      displayState: 'on-route',
      inferredTrajetoId: 'T1',
      match: match('T1'),
      bearingDeg: 0,
    });
    expect(props(vehiclesFC(N, [v], null, null)).x).toMatchObject({ n: '~307', p: 1 });
    const p = props(vehiclesFC(N, [v], 'L1', null));
    expect(p.x).toMatchObject({ n: '', p: 1, c: 'ida' });
    expect(p.x!.i).toBe(busIconId('ida', 'h', 'p'));
  });
});
