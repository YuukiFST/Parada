import { describe, expect, it } from 'vitest';
import type { Trajeto, VehicleFix } from '../core/types';
import { matchToTrajeto } from './index';
import { buildSimNetwork, canonicalShapes, latLngAt, offsetLatLng } from './sim';

const net = buildSimNetwork(canonicalShapes());
const traj = (id: string): Trajeto => net.trajetoById.get(id)!;

function fixAt(
  t: Trajeto,
  distM: number,
  opts: Partial<VehicleFix> & { lateralM?: number } = {},
): VehicleFix {
  const [lat, lng, brg] = latLngAt(t, distM);
  // Lateral offset perpendicular to travel (to the right).
  const lateral = opts.lateralM ?? 0;
  const r = ((brg + 90) * Math.PI) / 180;
  const [olat, olng] = offsetLatLng(lat, lng, lateral * Math.sin(r), lateral * Math.cos(r));
  return {
    id: 'v',
    prefixo: '1',
    lat: olat,
    lng: olng,
    headingDeg: brg,
    speedKmh: 30,
    transmittedAt: 0,
    receivedAt: 0,
    lineId: t.lineId,
    lineNumber: null,
    trajetoId: t.id,
    sentido: null,
    progressPct: null,
    passengers: null,
    etaByStopSec: {},
    ignition: true,
    offRoute: false,
    offline: false,
    ...opts,
  };
}

describe('matchToTrajeto', () => {
  it('projects onto a straight shape with along distance, bearing and lateral offset', () => {
    const t = traj('reta');
    const m = matchToTrajeto(t, fixAt(t, 1234, { lateralM: 12 }), null)!;
    expect(m.distM).toBeCloseTo(1234, 0);
    expect(m.offsetM).toBeCloseTo(12, 0);
    expect(m.bearingDeg).toBeCloseTo(90, 0);
    expect(m.trajetoId).toBe('reta');
  });

  it('returns null beyond the 60 m lateral threshold', () => {
    const t = traj('reta');
    expect(matchToTrajeto(t, fixAt(t, 2000, { lateralM: 59 }), null)).not.toBeNull();
    expect(matchToTrajeto(t, fixAt(t, 2000, { lateralM: 61 }), null)).toBeNull();
  });

  it('picks the right pass of an out-and-back shape from heading alone', () => {
    const t = traj('vai-volta');
    const len = t.lengthM;
    const out = matchToTrajeto(t, fixAt(t, 1000), null)!;
    const back = matchToTrajeto(t, fixAt(t, len - 1000), null)!;
    expect(out.distM).toBeCloseTo(1000, 0);
    expect(back.distM).toBeCloseTo(len - 1000, 0);
  });

  it('uses progressPct when heading is unavailable', () => {
    const t = traj('vai-volta');
    const len = t.lengthM;
    const f = fixAt(t, len - 1000, { headingDeg: null, speedKmh: 0, progressPct: 85 });
    expect(matchToTrajeto(t, f, null)!.distM).toBeCloseTo(len - 1000, 0);
    const g = fixAt(t, 1000, { headingDeg: null, speedKmh: 0, progressPct: 15 });
    expect(matchToTrajeto(t, g, null)!.distM).toBeCloseTo(1000, 0);
  });

  it('stays on the current pass of a figure-eight crossing with a previous match', () => {
    const t = traj('oito');
    // Find the self-crossing: two shape distances at the same point.
    const fresh = matchToTrajeto(t, fixAt(t, 100), null)!;
    expect(fresh.distM).toBeCloseTo(100, 0);
    for (let d = 200; d < t.lengthM - 200; d += 37) {
      const prev = matchToTrajeto(t, fixAt(t, d - 150), null);
      // Heading null so only the window can disambiguate.
      const m = matchToTrajeto(t, fixAt(t, d, { headingDeg: null }), prev)!;
      expect(Math.abs(m.distM - d)).toBeLessThan(5);
    }
  });

  it('never matches behind the previous match beyond the backward tolerance', () => {
    const t = traj('reta');
    const prev = matchToTrajeto(t, fixAt(t, 2000), null);
    expect(matchToTrajeto(t, fixAt(t, 1980), prev)!.distM).toBeCloseTo(1980, 0);
    expect(matchToTrajeto(t, fixAt(t, 1900), prev)).toBeNull();
  });

  it('restarts at the beginning after the end of a closed loop', () => {
    const t = traj('circular');
    const prev = matchToTrajeto(t, fixAt(t, t.lengthM - 30), null);
    const m = matchToTrajeto(t, fixAt(t, 80), prev)!;
    expect(m.distM).toBeCloseTo(80, 0);
  });

  it('agrees with a brute-force linear scan', () => {
    const t = traj('oito');
    for (let d = 0; d < t.lengthM; d += 97) {
      const f = fixAt(t, d, { lateralM: 20, headingDeg: null, speedKmh: 0 });
      const m = matchToTrajeto(t, f, null)!;
      // Brute force: minimum offset over all segments.
      let best = Infinity;
      for (let i = 0; i + 1 < t.cumM.length; i++) {
        for (let k = 0; k <= 20; k++) {
          const p = latLngAt(t, t.cumM[i]! + ((t.cumM[i + 1]! - t.cumM[i]!) * k) / 20);
          const dy = (p[0] - f.lat) * 111195;
          const dx = (p[1] - f.lng) * 111195 * Math.cos((f.lat * Math.PI) / 180);
          best = Math.min(best, Math.hypot(dx, dy));
        }
      }
      expect(m.offsetM).toBeLessThanOrEqual(best + 0.5);
    }
  });
});
