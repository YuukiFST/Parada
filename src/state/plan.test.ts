import { describe, expect, it } from 'vitest';
import {
  accuracyText,
  durationText,
  followState,
  optionKey,
  stopsLeftText,
  type FollowRide,
} from './plan';
import { NBSP } from './format';

describe('trip copy', () => {
  it('shows durations as a range or "~", never a bare number', () => {
    expect(durationText(32 * 60, 45 * 60)).toBe(`32–45${NBSP}min`);
    expect(durationText(34 * 60, 36 * 60)).toBe(`~35${NBSP}min`);
  });
  it('walks, accuracy and counts', () => {
    expect(accuracyText(150)).toBeNull();
    expect(accuracyText(260)).toBe(`localização aproximada (±250${NBSP}m)`);
    expect(stopsLeftText(1)).toBe('falta 1 ponto');
    expect(stopsLeftText(4)).toBe('faltam 4 pontos');
  });
  it('keys an option by trajeto, board and alight stops', () => {
    const leg = (t: string, b: string, a: string) =>
      ({ kind: 'ride', trajetoId: t, boardStopId: b, alightStopId: a }) as never;
    expect(optionKey({ walkOnly: false, legs: [leg('56', '1', '2'), leg('71', '2', '9')] })).toBe(
      '56~1~2+71~2~9',
    );
    expect(optionKey({ walkOnly: true, legs: [] })).toBe('a-pe');
  });
});

describe('following a trip', () => {
  // A straight trajeto east along the equator-ish line, stops every ~111 m.
  const lng = (i: number) => -56.1 + i * 0.001;
  const lat = -15.6;
  const ride: FollowRide = {
    shape: [lng(0), lat, lng(6), lat],
    stops: [0, 2, 4, 6].map((i) => ({ lat, lng: lng(i) })),
  };
  const dest = { lat: lat + 0.003, lng: lng(6) };
  const at = (i: number, accuracyM = 10, off = 0) => ({ lat: lat + off, lng: lng(i), accuracyM });

  it('waits at the boarding stop, then rides with the stops left', () => {
    expect(followState(at(0), [ride], dest, null)).toEqual({ kind: 'wait', ride: 0 });
    expect(followState(at(1), [ride], dest, null)).toEqual({
      kind: 'ride',
      ride: 0,
      stopsLeft: 3,
      alightNext: false,
    });
  });
  it('cues the alight stop past the stop before it', () => {
    expect(followState(at(4.2), [ride], dest, null)).toMatchObject({
      kind: 'ride',
      alightNext: true,
    });
  });
  it('pauses with poor accuracy or off the trajeto during the ride', () => {
    expect(followState(at(1, 150), [ride], dest, null)).toEqual({ kind: 'paused' });
    const riding = followState(at(1), [ride], dest, null);
    expect(followState(at(2, 10, 0.002), [ride], dest, riding)).toEqual({ kind: 'paused' });
  });
  it('arrives within 50 m of the destination', () => {
    expect(followState({ ...dest, accuracyM: 10 }, [ride], dest, null)).toEqual({
      kind: 'arrived',
    });
  });
});
