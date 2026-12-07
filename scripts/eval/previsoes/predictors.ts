/** The predictors the scoreboard ships with. */
import { createEngine, dayTypeAt, localTime, nextPlanned, pacePriorFor } from './app.ts';
import type { Arrival, VehicleFix } from '../../../src/core/types';
import type { FeedStep, Predictor } from './types';

/** Responses come every 16 s give or take this much. */
const FETCH_JITTER_MS = 2000;

/** Today's engine: the harness runs it as the app does (./run.ts) and puts its answer in the query. */
export const today: Predictor = {
  name: 'motor',
  createSession: () => ({ predict: (q) => ({ etaSec: q.todaySec }) }),
};

/**
 * Today's engine on a phone that opened the app `sec` seconds before the last response: it got the
 * fleet as it was then and every response since. `saved` is a model kept from an earlier session;
 * without one it has only the timetable's pace.
 */
export function opened(sec: number, saved?: string): Predictor {
  return {
    name: `motor-abertura${sec ? `-${sec}s` : ''}${saved ? '-salvo' : ''}`,
    createSession({ net }) {
      const fleet = new Map<string, Readonly<VehicleFix>>();
      /** Oldest first; the first is the newest response at least `sec` old. */
      const seen: { step: FeedStep; fleet: readonly Readonly<VehicleFix>[] }[] = [];
      let at = NaN;
      let engine = createEngine(net);
      let byStop = new Map<string, Arrival[]>();
      return {
        observe(step) {
          for (const f of step.snapshot ?? step.upserts) fleet.set(f.id, f);
          for (const id of step.removals) fleet.delete(id);
          seen.push({ step, fleet: [...fleet.values()] });
          while (seen[1] && seen[1].step.T <= step.T - sec * 1000 + FETCH_JITTER_MS) seen.shift();
        },
        predict(q) {
          if (q.now !== at) {
            at = q.now;
            byStop = new Map();
            const pacePrior = pacePriorFor(net, net.tripMinByTrajeto, dayTypeAt(at));
            engine = createEngine(net, { pacePrior });
            if (saved) engine.importModel(saved);
            engine.ingestSnapshot([...seen[0]!.fleet]);
            for (const { step } of seen.slice(1)) {
              engine.remove([...step.removals]);
              engine.ingest([...step.upserts]);
            }
          }
          let list = byStop.get(q.stopId);
          if (!list) byStop.set(q.stopId, (list = engine.arrivals(q.stopId, at)));
          const a = list.find((x) => x.vehicleId === q.vehicleId && x.trajetoId === q.trajetoId);
          return a ? { etaSec: a.etaSec } : null;
        },
      };
    },
  };
}

/** The timetable alone, as the app shows it without live data: the n-th bus gets the n-th pass. */
export const timetable: Predictor = {
  name: 'tabela',
  createSession({ net, schedules }) {
    let at = NaN;
    let local = localTime(0);
    return {
      predict(q) {
        const t = net.trajetoById.get(q.trajetoId);
        if (!t) return null;
        if (q.now !== at) local = localTime((at = q.now));
        const { date, secOfDay } = local;
        const n = q.order + 1;
        const p = nextPlanned(schedules, t, q.stopDistM, date, secOfDay, n)[q.order];
        return p ? { etaSec: Math.max(0, p.inSec) } : null;
      },
    };
  },
};

export const BUILT_IN: readonly Predictor[] = [today, opened(0), timetable];
