/**
 * Drives simulated buses through the minute's code in global scope. A new isolate runs it
 * unoptimised, about three times slower, and the cron may get a new isolate every minute: the
 * warm-up moves that cost from the invocation (10 ms of CPU) to the startup (1 s).
 */
import { getGeom, pointAt } from '../src/engine/geometry';
import { slimUpstream } from '../src/realtime/wire';
import { minuteJson, toPosition } from './minuto';
import type { Roads } from './rede';
import { inWindow, paceText } from './ritmo';
import { advanceTrails, type BusTrail, type Traversal } from './trilhas';

const MINUTES = 12;
const METRES_PER_MINUTE = 350;

export function warmUp(roads: Roads): void {
  let buses: BusTrail[] = [];
  let recent: Traversal[] = [];
  const point = { distM: 0, lat: 0, lng: 0, bearingDeg: 0 };
  for (let minute = 1; minute <= MINUTES; minute++) {
    const at = minute * 60;
    const vehicles = roads.network.trajetos.map((t) => {
      pointAt(getGeom(t), minute * METRES_PER_MINUTE, point);
      return {
        id: t.id,
        lat: point.lat,
        lon: point.lng,
        bearing: 90 - point.bearingDeg,
        ts: at,
        route: { id: t.lineId },
        patternId: t.id,
        headsign: t.headsign,
        dir: t.sentido === 'volta' ? 1 : 0,
      };
    });
    const positions = slimUpstream({ updatedAt: at * 1000, vehicles })!.v.map(toPosition);
    const step = advanceTrails(roads, buses, positions, at);
    buses = step.trails;
    recent = inWindow([...recent, ...step.traversals], at);
    paceText(roads, at, recent);
    minuteJson({ at, positions });
  }
}
