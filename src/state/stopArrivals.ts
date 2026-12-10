/**
 * Live arrivals at a stop grouped by (line, trajeto), reported apart from inferred: the stop view's
 * rows and the app-wide "Me avise" watch (src/state/alertWatch.ts) read the same groups.
 */
import type { Arrival, Network, Sentido, Stop, VehicleView } from '../core/types';
import { getEngine } from './app';
import { earliestSec } from './etaRange';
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
  /** The engine inferred the line of these buses ("linha provável"): never live; an alert fired by one says so. */
  probable: boolean;
  buses: Bus[];
}

const firstMinute = (b: Bus): number => Math.floor(earliestSec(b.a.etaSec, b.trust) / 60);

/**
 * Live arrivals grouped by (line, trajeto, reported or inferred), in the order of the first minute
 * the screen shows for each bus ("6 a 9 min" sorts by 6), so the soonest possible leads. Only buses on
 * a known line of the network; the engine already leaves off-route and lineless buses out.
 */
export function groupArrivals(net: Network, stop: Stop, now: number): Group[] {
  const eng = getEngine();
  if (!eng) return [];
  const all = eng
    .arrivals(stop.id, now)
    .filter((a) => net.lineById.has(a.lineId))
    .map((a): Bus => {
      const view = eng.view(a.vehicleId, now);
      return { a, trust: predictionTrust(a.confidence, view), view };
    })
    .sort((x, y) => firstMinute(x) - firstMinute(y) || x.a.etaSec - y.a.etaSec);
  const groups = new Map<string, Group>();
  for (const bus of all) {
    const { a } = bus;
    const probable = isInferred(bus.view);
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
    g.buses.push(bus);
  }
  return [...groups.values()];
}
