/**
 * Live arrivals at a stop grouped by (line, trajeto), reported apart from inferred: the stop view's
 * rows and the app-wide "Me avise" watch (src/state/alertWatch.ts) read the same groups.
 */
import type { Arrival, Network, Sentido, Stop, VehicleView } from '../core/types';
import { getEngine } from './app';
import { isInferred, predictionTrust, type PredictionTrust } from './vehicles';

export interface Bus {
  a: Arrival;
  trust: PredictionTrust;
  view: VehicleView | null;
}

/** The buses of one (line, trajeto) coming to this stop, soonest first; inferred buses apart. */
export interface Group {
  key: string;
  lineId: string;
  numero: string;
  trajetoId: string;
  headsign: string;
  sentido: Sentido | undefined;
  /** The engine inferred the line of these buses ("linha provável"): never live, never alerts. */
  probable: boolean;
  buses: Bus[];
}

/**
 * Live arrivals grouped by (line, trajeto, reported or inferred), soonest group first. Only buses on
 * a known line of the network; the engine already leaves off-route and lineless buses out.
 */
export function groupArrivals(net: Network, stop: Stop, now: number): Group[] {
  const eng = getEngine();
  if (!eng) return [];
  const all = eng
    .arrivals(stop.id, now)
    .filter((a) => net.lineById.has(a.lineId))
    .sort((x, y) => x.etaSec - y.etaSec);
  const groups = new Map<string, Group>();
  for (const a of all) {
    const view = eng.view(a.vehicleId, now);
    const probable = isInferred(view);
    const key = `${a.trajetoId}|${probable ? 'p' : 'r'}`;
    let g = groups.get(key);
    if (!g) {
      const t = net.trajetoById.get(a.trajetoId);
      g = {
        key,
        lineId: a.lineId,
        // The feed gives an inferred bus no number: the network's line has it.
        numero: net.lineById.get(a.lineId)?.numero ?? a.lineNumber,
        trajetoId: a.trajetoId,
        headsign: t?.headsign ?? a.headsign,
        sentido: t?.sentido,
        probable,
        buses: [],
      };
      groups.set(key, g);
    }
    g.buses.push({ a, trust: predictionTrust(a.confidence, view), view });
  }
  return [...groups.values()];
}
