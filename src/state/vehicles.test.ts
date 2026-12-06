import { describe, expect, it } from 'vitest';
import { vehiclesFC } from '../map/layers';
import { fix, testNet, view } from './testNet';
import {
  MotionTracker,
  OLD_FIX_SEC,
  directionCorrected,
  isInferred,
  predictionTrust,
  speedText,
  vehicleLine,
  vehicleSentido,
  vehicleTrajetoId,
} from './vehicles';

const net = testNet();
const reported = view(fix('a', { lineId: 'L1', lineNumber: '307', trajetoId: 'T1' }));
// Fake engine output until inference lands: no line in the feed, trajeto inferred by the engine.
const inferred = view(fix('b'), { inferredTrajetoId: 'T1' });
const bare = view(fix('c'));
const otherLine = view(fix('d', { lineId: 'L2', lineNumber: '501', trajetoId: 'T2' }));

describe('vehicleLine (inferred-line presentation)', () => {
  it('prefers the reported line, then the inferred trajeto’s line, else none', () => {
    expect(vehicleLine(net, reported)).toEqual({ kind: 'reported', lineId: 'L1', numero: '307' });
    expect(vehicleLine(net, inferred)).toEqual({ kind: 'inferred', lineId: 'L1', numero: '307' });
    expect(vehicleLine(net, bare)).toEqual({ kind: 'none', lineId: null, numero: null });
    expect(isInferred(inferred)).toBe(true);
    expect(isInferred(reported)).toBe(false);
  });
  it('ignores an inferred trajeto unknown to the network', () => {
    expect(vehicleLine(net, view(fix('x'), { inferredTrajetoId: 'nope' })).kind).toBe('none');
  });
  it('map markers: inferred is dashed with a "~" label, no line stays grey with the fleet number', () => {
    const fc = vehiclesFC(net, [reported, inferred, bare, otherLine], null, 'b');
    const p = Object.fromEntries(fc.features.map((f) => [f.properties.id, f.properties]));
    expect(p.a).toMatchObject({ n: '307', u: 0, p: 0 });
    expect(p.b).toMatchObject({ n: 'Carro Pb', u: 0, p: 1, sel: 1 }); // selected: fleet number
    const home = vehiclesFC(net, [inferred], null, null).features[0]!.properties;
    expect(home).toMatchObject({ n: '~307', p: 1 });
    expect(p.c).toMatchObject({ n: 'Carro Pc', u: 1, p: 0 });
  });
  it('a selected line shows its reported and inferred buses only (display filter)', () => {
    const fc = vehiclesFC(net, [reported, inferred, bare, otherLine], 'L1', null);
    expect(fc.features.map((f) => f.properties.id)).toEqual(['a', 'b']);
  });
});

describe('predictionTrust (the one confidence rule)', () => {
  it('passes the engine confidence through for a fresh fix on a reported line', () => {
    expect(predictionTrust('alta', reported)).toEqual({ level: 'alta', reason: null });
    expect(predictionTrust('media', reported)).toEqual({ level: 'media', reason: null });
    expect(predictionTrust('baixa', reported)).toEqual({ level: 'baixa', reason: null });
  });
  it('an old fix or an unknown vehicle is always baixa', () => {
    const old = view(reported.fix, { ageSec: OLD_FIX_SEC + 1 });
    expect(predictionTrust('alta', old)).toEqual({ level: 'baixa', reason: 'old' });
    expect(predictionTrust('alta', null)).toEqual({ level: 'baixa', reason: 'old' });
    expect(predictionTrust('alta', view(reported.fix, { ageSec: OLD_FIX_SEC }))).toEqual({
      level: 'alta',
      reason: null,
    });
  });
  it('caps an inferred line at media and says why', () => {
    expect(predictionTrust('alta', inferred)).toEqual({ level: 'media', reason: 'inferred' });
    expect(predictionTrust('baixa', inferred)).toEqual({ level: 'baixa', reason: 'inferred' });
    expect(
      predictionTrust('alta', view(inferred.fix, { inferredTrajetoId: 'T1', ageSec: 200 })).reason,
    ).toBe('old');
  });
});

describe('null speed', () => {
  it('reads "parado ou em baixa velocidade" only when the bus did not move between its last two fixes', () => {
    const m = new MotionTracker();
    m.note([fix('a', { transmittedAt: 1 })]);
    expect(m.moved('a')).toBeNull();
    expect(speedText(null, m.moved('a')).text).toBe('não informada');
    m.note([fix('a', { transmittedAt: 2, lat: -15.60005 })]); // ~5 m: noise
    expect(m.moved('a')).toBe(false);
    expect(speedText(null, m.moved('a')).text).toBe('parado ou em baixa velocidade');
    m.note([fix('a', { transmittedAt: 3, lat: -15.601 })]); // ~105 m
    expect(speedText(null, m.moved('a')).text).toBe('não informada');
    expect(speedText(32.4, false)).toEqual({ text: '32 km/h', known: true });
  });
  it('ignores repeated fixes and forgets removed buses', () => {
    const m = new MotionTracker();
    m.note([fix('a', { transmittedAt: 5 })]);
    m.note([fix('a', { transmittedAt: 5, lat: -15.7 })]);
    expect(m.moved('a')).toBeNull();
    m.replace([fix('b')]);
    expect(m.size).toBe(1);
    m.remove(['b']);
    expect(m.size).toBe(0);
  });
});

describe('vehicleSentido (direction from the engine, never the feed label)', () => {
  // Line L1 with both directions: T1 ida, T1V volta.
  const twoWay = testNet();
  const volta = { ...twoWay.trajetoById.get('T1')!, id: 'T1V', sentido: 'volta' as const };
  twoWay.trajetos.push(volta);
  twoWay.trajetoById.set('T1V', volta);
  twoWay.lineById.get('L1')!.trajetoIds.push('T1V');

  it('a fix labelled volta that the engine moved to the ida sibling reads ida', () => {
    const v = view(fix('m', { lineId: 'L1', trajetoId: 'T1V', sentido: 'volta' }), {
      inferredTrajetoId: 'T1',
    });
    expect(vehicleTrajetoId(v)).toBe('T1');
    expect(vehicleSentido(twoWay, v)).toBe('ida');
    expect(directionCorrected(twoWay, v)).toBe(true);
    expect(isInferred(v)).toBe(false); // the line is still the reported one
  });
  it('the matched trajeto wins over the inferred and the feed ones', () => {
    const v = view(fix('n', { lineId: 'L1', trajetoId: 'T1V', sentido: 'volta' }), {
      match: { trajetoId: 'T1', distM: 10, lat: 0, lng: 0, bearingDeg: 0, offsetM: 3 },
    });
    expect(vehicleSentido(twoWay, v)).toBe('ida');
  });
  it('agreeing feed and engine is not a correction; no trajeto gives no direction', () => {
    const ok = view(fix('o', { lineId: 'L1', trajetoId: 'T1', sentido: 'ida' }));
    expect(vehicleSentido(twoWay, ok)).toBe('ida');
    expect(directionCorrected(twoWay, ok)).toBe(false);
    expect(vehicleSentido(twoWay, view(fix('p', { sentido: 'volta' })))).toBeNull();
  });
});
