/**
 * Glue between the router (src/plan) and the trip views: endpoints resolved to points and names,
 * one plan per query (the list order is fixed while the view is open), and the live values
 * (departures, arrival range) recomputed every second from the engine.
 */
import { useEffect, useMemo, useState } from 'preact/hooks';
import { MAP_BOUNDS } from '../../core/config';
import type { Arrival, Network } from '../../core/types';
import { dayTypeOf, type Schedules } from '../../data';
import { pacePriorFromSchedules } from '../../engine/prior';
import {
  enrichWithLive,
  planIndexFor,
  planTrips,
  type Itinerary,
  type LatLng,
  type LiveBus,
  type LiveItinerary,
  type NoRouteReason,
  type PlanPace,
  type PlanResult,
} from '../../plan';
import { clockOffsetMs, getEngine, network, offlineNow, schedules } from '../../state/app';
import { locStatus, userPos } from '../../state/location';
import { optionKey, ridesOf } from '../../state/plan';
import { recents, saved } from '../../state/trip';
import type { Endpoint } from '../../state/url';
import { isInferred, predictionTrust } from '../../state/vehicles';
import { orderByWalking, type TripOrder } from './options';
import { pinPoint } from './pin';
import { placeById, type Place } from './places';

export const DEFAULT_WALK_M = 800;

// ---------------------------------------------------------------- endpoints

export interface Point extends LatLng {
  name: string;
  /** "Shopping · Jardim Aclimação", a stop's id… */
  detail?: string;
  stopId?: string;
  /** Accuracy of the rider's location (only for `aqui`). */
  accuracyM?: number;
}

export type Resolution =
  | { state: 'ok'; at: Point }
  | { state: 'locating' }
  | { state: 'denied' }
  | { state: 'unavailable' }
  | { state: 'unset'; which: 'casa' | 'trabalho' }
  | { state: 'unknown' }
  | { state: 'loading' };

const SAVED_NAME = { casa: 'Casa', trabalho: 'Trabalho' } as const;

/** Places looked up by id this session (a cold `lugar:` link needs the index). */
const placeCache = new Map<string, Place | null>();

/** Synchronous part of resolving: everything but a `lugar:` id not seen this session. */
export function resolveNow(e: Endpoint, net: Network | null): Resolution | null {
  switch (e.kind) {
    case 'aqui': {
      const st = locStatus.value;
      const pos = userPos.value;
      if (st === 'ok' && pos)
        return {
          state: 'ok',
          at: {
            lat: pos.lat,
            lng: pos.lng,
            name: pos.source === 'manual' ? 'Local escolhido por você' : 'Sua localização',
            accuracyM: pos.accuracyM,
          },
        };
      if (st === 'denied') return { state: 'denied' };
      if (st === 'unavailable') return { state: 'unavailable' };
      return { state: 'locating' };
    }
    case 'ponto': {
      if (!net) return { state: 'loading' };
      const s = net.stopById.get(e.id);
      return s
        ? { state: 'ok', at: { lat: s.lat, lng: s.lng, name: s.nome, stopId: s.id } }
        : { state: 'unknown' };
    }
    case 'mapa':
      // Named by its nearest stop after a reload, so it waits for the network.
      if (!net) return { state: 'loading' };
      return { state: 'ok', at: pinPoint(net, e.lat, e.lng) };
    case 'casa':
    case 'trabalho': {
      const p = saved.value[e.kind];
      return p
        ? { state: 'ok', at: { lat: p.lat, lng: p.lng, name: SAVED_NAME[e.kind] } }
        : { state: 'unset', which: e.kind };
    }
    case 'lugar': {
      const recent = recents.value.find((r) => r.token === `lugar:${e.id}`);
      if (recent) return { state: 'ok', at: { ...recent } };
      if (placeCache.has(e.id)) {
        const p = placeCache.get(e.id);
        return p ? { state: 'ok', at: placePoint(p) } : { state: 'unknown' };
      }
      return null;
    }
  }
}

/** A place the rider picked: its endpoint resolves at once from now on. */
export const rememberPlace = (p: Place): void => void placeCache.set(p.id, p);

export const placePoint = (p: Place): Point => ({
  lat: p.lat,
  lng: p.lng,
  name: p.name,
  ...(p.detail ? { detail: p.detail } : {}),
});

/** An endpoint as the views need it; re-renders when a `lugar:` lookup lands. */
export function useEndpoint(e: Endpoint | undefined): Resolution | null {
  const net = network.value;
  const now = e ? resolveNow(e, net) : null;
  const [, bump] = useState(0);
  const id = e?.kind === 'lugar' ? e.id : null;
  useEffect(() => {
    if (!id || placeCache.has(id)) return;
    let live = true;
    placeById(id)
      .then((p) => placeCache.set(id, p))
      .catch(() => placeCache.set(id, null))
      .finally(() => live && bump((n) => n + 1));
    return () => {
      live = false;
    };
  }, [id]);
  if (!e) return null;
  return now ?? { state: 'loading' };
}

export const insideNetworkArea = (p: LatLng): boolean => {
  const [[w, s], [e, n]] = MAP_BOUNDS as unknown as [[number, number], [number, number]];
  return p.lng >= w && p.lng <= e && p.lat >= s && p.lat <= n;
};

// ---------------------------------------------------------------- planning

let priorFor: { sch: Schedules; day: string; prior: Map<string, number> } | null = null;

/** Riding pace: the engine's learned segment speeds when it has them, else the timetable's. */
export function paceNow(net: Network, sch: Schedules | null, nowMs: number): PlanPace {
  const out: PlanPace = {};
  if (sch) {
    const day = dayTypeOf(new Date(nowMs));
    if (priorFor?.sch !== sch || priorFor.day !== day)
      priorFor = { sch, day, prior: pacePriorFromSchedules(net, sch, day) };
    out.prior = priorFor.prior;
  }
  const eng = getEngine();
  if (eng?.rideTime) {
    const rideTime = eng.rideTime.bind(eng);
    out.model = { remaining: (t, a, b, now) => rideTime(t, a, b, now) };
  }
  return out;
}

export const nowMs = (): number => Date.now() + clockOffsetMs.peek();

export interface Planned {
  result: PlanResult;
  /** When the plan ran (ms, server-corrected). */
  at: number;
  /** Nothing runs tonight: the bus options are for the next service (`result.nextService`). */
  tomorrow: boolean;
  /** Buses on the road the plan used, by vehicle id (a later bus on these trajetos re-plans). */
  liveIds: ReadonlySet<string>;
}

/**
 * Buses on the road for trips past the timetable: drawn `on-route` with a match, so the 60 m and
 * 180 s rules of arrivals hold; none offline (no live answer offline).
 */
export function liveBuses(now: number): LiveBus[] {
  const eng = getEngine();
  if (!eng || offlineNow()) return [];
  const out: LiveBus[] = [];
  for (const v of eng.views(now)) {
    if (v.displayState !== 'on-route' || !v.match) continue;
    out.push({
      vehicleId: v.fix.id,
      trajetoId: v.match.trajetoId,
      distM: v.match.distM,
      lineReported: !isInferred(v),
    });
  }
  return out;
}

export function planOnce(
  net: Network,
  sch: Schedules | null,
  from: LatLng,
  to: LatLng,
  walkM: number,
): Planned {
  const at = nowMs();
  const buses = liveBuses(at);
  const result = planTrips(planIndexFor(net), {
    from,
    to,
    maxWalkM: walkM,
    schedules: sch,
    departAtMs: at,
    pace: paceNow(net, sch, at),
    live: { buses },
    nextDay: true,
  });
  // The router's first departure is a ranking estimate; the rows show the timetable's own times,
  // so the plan states the earliest of those and the lead line and the rows never disagree.
  const next = result.nextService;
  if (next) {
    const starts = result.itineraries
      .filter((it) => !it.walkOnly)
      .map((it) => liveOf(it, sch, at).startsLater?.departureMs)
      .filter((ms): ms is number => ms !== undefined);
    if (starts.length) next.firstDepartureMs = Math.min(...starts);
  }
  return {
    result,
    at,
    tomorrow: result.nextService !== null,
    liveIds: new Set(buses.map((b) => b.vehicleId)),
  };
}

/** Trajetos the plan's rides run on: a bus arriving on one of them after the plan may matter. */
export const planTrajetos = (p: Planned): Set<string> =>
  new Set(p.result.itineraries.flatMap((it) => ridesOf(it).map((r) => r.trajetoId)));

// ---------------------------------------------------------------- live values

/** A trip option with its values at `now`. */
export interface OptionLive extends TripOrder {
  it: Itinerary;
  live: LiveItinerary;
}

/**
 * Engine arrivals for the planner: none offline (no `Eta` anywhere offline), and for a stop that
 * is not the first boarding only buses at most 30 min away (a later connection rests on the
 * timetable). Buses whose line the engine inferred are excluded by `enrichWithLive`'s `exclude`.
 */
function arrivalsFor(firstBoard: string, now: number) {
  const eng = getEngine();
  const off = offlineNow();
  return (stopId: string): Arrival[] => {
    if (!eng || off) return [];
    // The trust the screen shows (old position, inferred line) decides the range, not the raw score.
    const all = eng.arrivals(stopId, now).map((a) => ({
      ...a,
      confidence: predictionTrust(a.confidence, eng.view(a.vehicleId, now)).level,
    }));
    return stopId === firstBoard ? all : all.filter((a) => a.etaSec <= 1800);
  };
}

export function inferredBus(now: number) {
  const eng = getEngine();
  return (vehicleId: string): boolean => isInferred(eng?.view(vehicleId, now));
}

export function liveOf(it: Itinerary, sch: Schedules | null, now: number): LiveItinerary {
  const net = network.peek()!;
  const first = ridesOf(it)[0]?.boardStopId ?? '';
  return enrichWithLive(planIndexFor(net), it, arrivalsFor(first, now), sch, now, inferredBus(now));
}

/** The walk-only option's values: leaves now, its 0.9 to 1.3 band of the walking estimate. */
export function walkLive(it: Itinerary, now: number): LiveItinerary {
  const s = it.totals.durationS;
  return {
    itinerary: it,
    rides: [],
    arriveAt: { earliestMs: now + s * 900, latestMs: now + s * 1300 },
    arriveEstMs: now + s * 1000,
    basis: 'estimado',
    startsLater: null,
    tripS: { lo: s * 0.9, hi: s * 1.3 },
  };
}

/** The trip's own duration range in seconds (the overnight wait is not part of it). */
export const tripRange = (live: LiveItinerary, now: number): { lo: number; hi: number } =>
  live.tripS ?? {
    lo: (live.arriveAt.earliestMs - now) / 1000,
    hi: (live.arriveAt.latestMs - now) / 1000,
  };

/**
 * Options with their live values (the order is the caller's to keep fixed). Always
 * enriched at the real now: a next-day option says when it starts (`startsLater`) and keeps the
 * wait out of its duration.
 */
export function optionsAt(
  its: readonly Itinerary[],
  sch: Schedules | null,
  now: number,
): OptionLive[] {
  return its.map((it) => {
    const live = it.walkOnly ? walkLive(it, now) : liveOf(it, sch, now);
    const first = ridesOf(it)[0];
    const range = tripRange(live, now);
    return {
      key: optionKey(it),
      walkOnly: it.walkOnly,
      transfers: it.totals.transfers,
      walkM: it.totals.walkM,
      // A later start ranks after tonight's options: what counts for the rider is the arrival.
      loS: range.lo + startOffsetS(live, now),
      hiS: range.hi + startOffsetS(live, now),
      arriveMs: live.arriveEstMs,
      firstLine: first?.lineId ?? '',
      boardStopId: first?.boardStopId ?? '',
      it,
      live,
    };
  });
}

/** Seconds from now until a later-service option leaves (0 when it leaves now). */
const startOffsetS = (live: LiveItinerary, now: number): number =>
  live.startsLater ? Math.max(0, (live.startsLater.leaveAtMs - now) / 1000) : 0;

/** The options in list order, computed once per plan (rows never jump under a thumb). */
export function useOrder(planned: Planned | null, sch: Schedules | null): Itinerary[] {
  return useMemo(
    () =>
      planned
        ? orderByWalking(optionsAt(planned.result.itineraries, sch, planned.at)).map((o) => o.it)
        : [],
    // Deps: once per plan
    [planned],
  );
}

export const noRouteOf = (p: Planned | null): NoRouteReason | null => p?.result.noRoute ?? null;

export { schedules };
