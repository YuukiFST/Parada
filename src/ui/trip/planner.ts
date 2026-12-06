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
  type LiveItinerary,
  type NoRouteReason,
  type PlanPace,
  type PlanResult,
} from '../../plan';
import { clockOffsetMs, getEngine, network, offlineNow, schedules } from '../../state/app';
import { locStatus, userPos } from '../../state/location';
import {
  orderOptions,
  optionKey,
  ridesOf,
  OPTIONS_PLANNED,
  type OptionOrder,
} from '../../state/plan';
import { localTime } from '../../state/time';
import { recents, saved } from '../../state/trip';
import type { Endpoint } from '../../state/url';
import { isInferred } from '../../state/vehicles';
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

export const MAP_PIN_NAME = 'Local no mapa';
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
      return { state: 'ok', at: { lat: e.lat, lng: e.lng, name: MAP_PIN_NAME } };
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
  /** Planned for tomorrow's first service: nothing runs before then today. */
  tomorrow: boolean;
}

/** Local midnight of the next day + 5 h (first services), ms. */
function tomorrowMorning(ms: number): number {
  const lt = localTime(ms);
  return ms + (86_400 - lt.secOfDay) * 1000 + 5 * 3600 * 1000;
}

export function planOnce(
  net: Network,
  sch: Schedules | null,
  from: LatLng,
  to: LatLng,
  walkM: number,
): Planned {
  const ix = planIndexFor(net);
  const at = nowMs();
  const q = { from, to, maxWalkM: walkM, limit: OPTIONS_PLANNED + 1, schedules: sch };
  const result = planTrips(ix, { ...q, departAtMs: at, pace: paceNow(net, sch, at) });
  if (result.noRoute === 'sem-servico-no-horario') {
    const t = tomorrowMorning(at);
    const next = planTrips(ix, { ...q, departAtMs: t, pace: paceNow(net, sch, t) });
    if (next.itineraries.some((i) => !i.walkOnly)) return { result: next, at: t, tomorrow: true };
  }
  return { result, at, tomorrow: false };
}

// ---------------------------------------------------------------- live values

/** A trip option with its values at `now`. */
export interface OptionLive extends OptionOrder {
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
    const all = eng.arrivals(stopId, now);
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

/** Options with live values and their order (the order is the caller's to keep fixed). */
export function optionsAt(planned: Planned, sch: Schedules | null, now: number): OptionLive[] {
  // Planned for tomorrow: the values are the morning plan's, not now's.
  const at = planned.tomorrow ? planned.at : now;
  return planned.result.itineraries.map((it) => {
    const live = it.walkOnly
      ? {
          itinerary: it,
          rides: [],
          arriveAt: {
            earliestMs: at + it.totals.durationS * 900,
            latestMs: at + it.totals.durationS * 1300,
          },
          arriveEstMs: at + it.totals.durationS * 1000,
          basis: 'estimado' as const,
        }
      : liveOf(it, sch, at);
    const first = ridesOf(it)[0];
    return {
      key: optionKey(it),
      walkOnly: it.walkOnly,
      transfers: it.totals.transfers,
      walkM: it.totals.walkM,
      loS: (live.arriveAt.earliestMs - at) / 1000,
      hiS: (live.arriveAt.latestMs - at) / 1000,
      firstLine: first?.lineId ?? '',
      boardStopId: first?.boardStopId ?? '',
      it,
      live,
    };
  });
}

/** The list order, computed once per plan (rows never jump under a thumb). */
export function useOrder(planned: Planned | null, sch: Schedules | null): string[] {
  return useMemo(
    () => (planned ? orderOptions(optionsAt(planned, sch, planned.at)).map((o) => o.key) : []),
    // Deps: once per plan
    [planned],
  );
}

export const noRouteOf = (p: Planned | null): NoRouteReason | null => p?.result.noRoute ?? null;

export { schedules };
