import type { VehicleFix } from '../src/core/types';
import { FeedHeading } from '../src/engine/heading';
import type { TrackPoint } from '../scripts/eval/aprendizado/rastro';
import type { Position } from './minuto';

export function toFix(p: Position): VehicleFix {
  return {
    id: p.id,
    prefixo: p.id,
    lat: p.lat,
    lng: p.lng,
    headingDeg: p.bearing,
    speedKmh: null,
    transmittedAt: p.t * 1000,
    receivedAt: p.t * 1000,
    lineId: p.line,
    lineNumber: null,
    trajetoId: p.headsign,
    sentido: p.dir === 0 ? 'ida' : p.dir === 1 ? 'volta' : null,
    progressPct: null,
    passengers: null,
    etaByStopSec: {},
    ignition: true,
    offRoute: false,
    offline: false,
  };
}

/** A fix kept from an earlier minute: only where and when still matter. */
export const oldFix = (id: string, lat: number, lng: number, t: number): VehicleFix =>
  toFix({ id, line: null, dir: null, headsign: null, lat, lng, bearing: null, t });

/** A track point with no trajeto. */
export const barePoint = (fix: VehicleFix, ageS: number): TrackPoint => ({
  fix,
  t: fix.transmittedAt / 1000,
  ageS,
  reported: null,
  foreign: false,
  trajeto: null,
  distM: null,
  offsetM: null,
  uncertain: false,
  held: false,
  // Reading once a minute always loses reports, so silences are not counted apart (MAX_GAP_S rules).
  silences: 0,
});

/**
 * Compass headings for this minute's fixes, with the feed's angle convention learnt from the
 * minute's own movement. With too few buses moving to tell, the headings are dropped.
 */
export function withCompass(pairs: { before: VehicleFix | null; fix: VehicleFix }[]): VehicleFix[] {
  const feed = new FeedHeading();
  for (const { before, fix } of pairs) if (before) feed.observe(before, fix);
  return pairs.map(({ fix }) =>
    feed.decided ? feed.normalise(fix) : { ...fix, headingDeg: null },
  );
}
