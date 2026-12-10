import type {
  Arrival,
  MatchedPosition,
  Network,
  Trajeto,
  VehicleFix,
  VehicleView,
} from '../core/types';
import type { Engine } from '../core/contracts';
import type { Schedules } from '../data/codec';
import { offPathStops } from '../data/offPath';
import { haversineM } from '../core/geo';
import { getGeom, lateralM, pointAt } from './geometry';
import { matchCore, type MatchResult } from './match';
import { SpeedModel, type RemainingTime } from './model';
import { Inferrer, type InferParams } from './infer';
import type { StretchTimes } from './stretch';
import { FeedHeading } from './heading';
import { createDisplay } from './display';
import { feedTrajetoResolver } from './feedTrajeto';
import { capConfidence, confidenceOf, etaCore } from './eta';
import {
  estimateSpeed,
  headingKnown,
  matchOn,
  movementBearing,
  newState,
  type VState,
} from './state';
import { Siblings, directionCheck, otherPassNear } from './direction';
import {
  ARRIVAL_MAX_AGE_S,
  MODEL_MAX_OBS_DT_S,
  SPEED_HISTORY_N,
  SPEED_HISTORY_S,
  VEHICLE_RATIO_MAX,
  VEHICLE_RATIO_MEMORY_S,
  VEHICLE_RATIO_MIN,
  VEHICLE_RATIO_PRIOR_S,
  STOP_PASSED_TOL_M,
  TELEPORT_M,
  DISPLAY_HOLD_MAX_M,
  DISPLAY_HOLD_MAX_S,
  OFFSET_SEARCH_M,
  FIX_JUMP_MIN_M,
  FIX_MAX_KMH,
} from './params';

export interface EngineOptions {
  /**
   * Cold-start travel pace per trajeto id, seconds per metre (see `pacePriorFromSchedules`).
   * Used until the engine has learned the trajeto; DEFAULT_SPEED_KMH otherwise.
   */
  pacePrior?: ReadonlyMap<string, number>;
}

/** Engine plus learned-model persistence and diagnostics. */
export interface EngineWithModel extends Engine {
  /** JSON snapshot of the learned per-segment speed model (for localStorage/IndexedDB). */
  exportModel(): string;
  /** Merge a snapshot from exportModel(); newer entries win, malformed input is ignored. */
  importModel(json: string): void;
  /**
   * Predicted position at nowMs without display smoothing (no convergence animation, no
   * monotonic floor) and without touching per-frame state. For evaluation and diagnostics.
   */
  predict(
    vehicleId: string,
    nowMs: number,
  ): { lat: number; lng: number; distM: number | null } | null;
  /** Replace the cold-start pace prior (e.g. once schedules have loaded). */
  setPacePrior(prior: ReadonlyMap<string, number>): void;
  /**
   * Learned times per stretch (profile by hour and day type, recent pace) in place of the
   * trajeto's own pace as the prior. null, the default, changes nothing (README, "Learned times").
   */
  setStretchTimes(times: StretchTimes | null): void;
  /** Match of the vehicle's latest fix at its transmittedAt (null when unmatched). */
  fixMatch(vehicleId: string): MatchedPosition | null;
  /**
   * Seconds from nowMs until the vehicle reaches `stopDistM` on its current trajeto, as
   * `arrivals()` would compute it, or null (unmatched, too old, or already passed).
   */
  etaTo(vehicleId: string, stopId: string, stopDistM: number, nowMs: number): number | null;
  /**
   * Trajeto the engine uses for the vehicle and whether it was inferred (feed gave none, or a
   * sibling replaced a feed trajeto that does not fit). Null when the vehicle is unknown.
   */
  trajetoOf(vehicleId: string): { trajetoId: string | null; inferred: boolean } | null;
  /**
   * Merge the proxy's last-reported-line table (the body of `GET /api/memoria`). Each entry is a
   * prior for that bus's line when the feed reports none; by day, one from the same service day
   * labels the bus once it follows that line (INFER_MEM_ASSIGN_M).
   */
  importLineMemory(json: string): void;
  /**
   * Planned departures (schedules.json) as inference evidence: a candidate line with no planned
   * trip that could be at the bus's point now is penalised, one the bus left the first stop on at
   * a planned departure gains. null removes it. Without a call the inference works as before.
   */
  setTimetable(schedules: Schedules | null): void;
  /** Override inference thresholds (evaluation sweeps). */
  setInferParams(params: Partial<InferParams>): void;
  /**
   * Read-only: learned riding seconds from `fromM` to `toM` along a trajeto and the
   * distance-weighted traversals behind them (`SpeedModel.remaining`). For the trip planner;
   * changes nothing in the model.
   */
  rideTime(trajetoId: string, fromM: number, toM: number, nowMs: number): RemainingTime;
}

/**
 * Create the precision engine for a network.
 *
 * Allocation contract: `views()` returns the same array instance on every call, and each
 * `VehicleView` (and its `match`) is a per-vehicle object mutated in place on every
 * `views()`/`view()` call. Copy anything you need to keep across frames. The array is
 * rebuilt only when the fleet membership changes.
 *
 * Beyond the `Engine` contract the result is an `EngineWithModel`: `exportModel()`,
 * `importModel(json)` and `fixMatch(id)`.
 */
export function createEngineImpl(network: Network, options: EngineOptions = {}): EngineWithModel {
  const states = new Map<string, VState>();
  const model = new SpeedModel();
  const inferrer = new Inferrer(network);
  const headings = new FeedHeading();
  const siblings = new Siblings(network);
  const withOwnTrajeto = feedTrajetoResolver(network);
  const { predDist, displayDist, rawPosition, fillView } = createDisplay(model);
  if (options.pacePrior) model.setPrior(options.pacePrior);
  let list: VehicleView[] = [];
  let order: VState[] = [];
  let dirty = true;

  /** stopId → occurrences on trajetos, in trajeto order, without the stops off the path. */
  const stopIndex = new Map<string, { trajeto: Trajeto; distM: number }[]>();
  const offPath = offPathStops(network);
  for (const t of network.trajetos) {
    for (const s of t.stops) {
      if (offPath.has(s)) continue;
      let l = stopIndex.get(s.stopId);
      if (!l) {
        l = [];
        stopIndex.set(s.stopId, l);
      }
      l.push({ trajeto: t, distM: s.distM });
    }
  }

  /**
   * Fix sanity. A fix implying an impossible speed from the last good one and off the bus's own
   * trajeto (a teleport; a jump onto its route is a new trip) is held:
   * the vehicle keeps its last good state, frozen, until the next fix confirms it (both are then
   * applied: the bus really moved) or refutes it (it is dropped: a jump away and back).
   * Duplicated and backwards timestamps are dropped. Holding the first fix off the shape as well
   * was measured: fewer false off-route samples but more far outliers (a real detour is drawn
   * a fix late), so an off-shape fix is shown as it is.
   */
  function ingestOne(rawFix: VehicleFix): void {
    const feedFix = withOwnTrajeto(rawFix);
    inferrer.observeFleet(feedFix);
    let s = states.get(feedFix.id);
    if (s && feedFix.transmittedAt > s.fix.transmittedAt) headings.observe(s.fix, feedFix);
    const fix = headings.normalise(feedFix);
    if (!s) {
      s = newState(fix);
      states.set(fix.id, s);
      dirty = true;
      applyFix(s, fix);
      return;
    }
    if (fix.transmittedAt <= (s.pending ?? s.fix).transmittedAt) return;
    const held = s.pending;
    s.pending = null;
    if (held && !impossibleJump(held, fix)) {
      applyFix(s, held);
      applyFix(s, fix);
      return;
    }
    if (impossibleJump(s.fix, fix) && !onOwnRoute(s, fix)) {
      s.pending = fix;
      return;
    }
    applyFix(s, fix);
  }

  /** A jump onto the bus's own trajeto (feed or current) is a plausible new trip, not a glitch. */
  function onOwnRoute(s: VState, fix: VehicleFix): boolean {
    const own = fix.trajetoId ? network.trajetoById.get(fix.trajetoId) : s.trajeto;
    if (!own) return false;
    return (
      matchCore(getGeom(own), fix, { prevDistM: null, aheadM: 0, expectedDistM: null }) !== null
    );
  }

  function impossibleJump(a: VehicleFix, b: VehicleFix): boolean {
    const d = haversineM(a.lat, a.lng, b.lat, b.lng);
    if (d < FIX_JUMP_MIN_M) return false;
    const dt = Math.max(1, (b.transmittedAt - a.transmittedAt) / 1000);
    return (d / dt) * 3.6 > FIX_MAX_KMH;
  }

  function applyFix(s: VState, fix: VehicleFix): void {
    const nowMs = Number.isFinite(fix.receivedAt) ? fix.receivedAt : fix.transmittedAt;
    const oldDisplay = s.match && s.trajeto ? displayDist(s, nowMs) : NaN;
    const oldTrajeto = s.trajeto;

    const feed = fix.trajetoId ? (network.trajetoById.get(fix.trajetoId) ?? null) : null;
    let m: MatchResult | null = null;
    let reset = false;
    let trajeto: Trajeto | null;
    let inferred: boolean;
    // The trajeto the feed or the inferrer gives (`base`), unless a direction switch replaced
    // it (`s.flip`, kept while the base stays the one it replaced).
    let base: Trajeto | null;
    let baseInferred: boolean;
    if (s.flip && feed && s.flipFor === feed.id) {
      base = feed;
      baseInferred = false;
    } else {
      let matchedOn: Trajeto | null | undefined;
      const override =
        feed !== null && s.inferred && s.inf.accepted !== null && s.inf.modeKey === `f:${feed.id}`;
      if (feed && !override) {
        // Feed trajeto first; the inferrer looks at siblings only when it does not fit.
        reset = feed !== oldTrajeto;
        m = matchOn(s, feed, fix, reset);
        if (m?.restart) reset = true;
        matchedOn = feed;
      }
      const r = inferrer.update(s.inf, fix, feed, m !== null);
      base = r.trajeto;
      baseInferred = r.inferred;
      if (base !== matchedOn && !(s.flip && base?.id === s.flipFor)) {
        reset = base !== oldTrajeto;
        m = base ? matchOn(s, base, fix, reset) : null;
        if (m?.restart) reset = true;
      }
    }
    if (s.flip && base?.id !== s.flipFor) s.flip = null;
    if (s.flip) {
      trajeto = s.flip;
      inferred = true;
      reset = trajeto !== oldTrajeto;
      m = matchOn(s, trajeto, fix, reset);
      if (m?.restart) reset = true;
    } else {
      trajeto = base;
      inferred = baseInferred;
    }
    const back =
      trajeto && trajeto === oldTrajeto
        ? directionCheck(headings.decided, s, trajeto, fix, m)
        : null;
    if (back && trajeto) {
      // The bus moves against its trajeto (typically it turned around at a terminal, or the feed
      // labels the wrong direction). The opposite sibling on which it moves forward replaces it
      // at once (the base trajeto again when the bus was on a switched one); without one it is
      // drawn at its fix, not moved, until it progresses again. Never held.
      const sib = inferrer.params.repair ? siblings.forward(trajeto, s.fix, fix) : null;
      if (sib && base) {
        trajeto = sib.trajeto;
        m = sib.match;
        s.flip = trajeto === base ? null : trajeto;
        s.flipFor = base.id;
        inferred = s.flip ? true : baseInferred;
        s.backSteps = 0;
      } else {
        m = back;
        s.reversing = true;
      }
      reset = true;
    }
    const geom = trajeto ? getGeom(trajeto) : null;
    // The id → line table learns from the feed (a repaired sibling counts as the feed's line).
    if (feed && trajeto) inferrer.remember(fix.id, trajeto, fix.transmittedAt, m ? m.distM : NaN);

    if (trajeto !== oldTrajeto) {
      s.backSteps = 0;
      s.reversing = false;
    }
    if (reset) {
      s.histT.length = 0;
      s.histD.length = 0;
      s.anchor = null;
      s.ratioT = 0;
      s.ratioE = 0;
      s.ratio = 1;
    }

    if (m && s.anchor && trajeto && VEHICLE_RATIO_PRIOR_S > 0) {
      const dt = (fix.transmittedAt - s.anchorT) / 1000;
      if (dt > 0 && dt <= MODEL_MAX_OBS_DT_S && m.distM >= s.anchor.distM) {
        const expected = model.remaining(
          trajeto.id,
          s.anchor.distM,
          m.distM,
          fix.transmittedAt,
        ).sec;
        const keep = Math.exp(-dt / VEHICLE_RATIO_MEMORY_S);
        s.ratioT = s.ratioT * keep + dt;
        s.ratioE = s.ratioE * keep + expected;
        const r = (s.ratioT + VEHICLE_RATIO_PRIOR_S) / (s.ratioE + VEHICLE_RATIO_PRIOR_S);
        s.ratio = Math.min(VEHICLE_RATIO_MAX, Math.max(VEHICLE_RATIO_MIN, r));
      }
    }

    if (m && s.anchor && trajeto) {
      model.observe(
        trajeto.id,
        trajeto.lengthM,
        s.anchor.distM,
        s.anchorT,
        m.distM,
        fix.transmittedAt,
      );
    }

    const wasFresh = reset || !s.anchor || s.uncertain;
    s.moveBearing = movementBearing(s.fix, fix);
    const resolved = s.moveBearing !== null || headingKnown(fix);
    s.uncertain =
      m !== null && geom !== null && wasFresh && !resolved && otherPassNear(geom, fix, m);
    s.offsetM = m ? m.offsetM : geom ? lateralM(geom, fix.lat, fix.lng, OFFSET_SEARCH_M) : null;
    s.fix = fix;
    s.view.fix = fix;
    s.trajeto = trajeto;
    s.inferred = inferred;
    s.geom = geom;
    s.match = m;

    if (m) {
      s.anchor = m;
      s.anchorT = fix.transmittedAt;
      s.histT.push(fix.transmittedAt);
      s.histD.push(m.distM);
      while (
        s.histT.length > SPEED_HISTORY_N ||
        (s.histT.length > 2 && fix.transmittedAt - s.histT[0]! > SPEED_HISTORY_S * 1000)
      ) {
        s.histT.shift();
        s.histD.shift();
      }
    }
    s.speedMps = estimateSpeed(s, fix);

    // Smooth visual convergence from the previously displayed position.
    s.c0 = 0;
    s.corrT0 = nowMs;
    if (!m || reset || !Number.isFinite(oldDisplay)) {
      s.shownDist = -Infinity;
      s.holdUntil = 0;
      return;
    }
    const gap = oldDisplay - predDist(s, nowMs);
    if (gap > 0) {
      // The new fix lands behind the marker: it waits where it is until the prediction catches
      // up (never drives backwards). A wait already running keeps its deadline.
      if (gap > DISPLAY_HOLD_MAX_M) {
        s.shownDist = -Infinity;
        s.holdUntil = 0;
      } else if (!(s.holdUntil > nowMs)) s.holdUntil = nowMs + DISPLAY_HOLD_MAX_S * 1000;
    } else if (gap < -TELEPORT_M) {
      s.shownDist = -Infinity;
      s.holdUntil = 0;
    } else {
      s.c0 = gap; // forward catch-up
      s.holdUntil = 0;
    }
  }

  /**
   * Arrivals come only from a bus drawn `on-route`: not while its direction is unsettled, its last
   * fix is in doubt, or it has gone silent.
   */
  const predictable = (s: VState, nowMs: number): boolean =>
    !s.reversing &&
    !s.uncertain &&
    s.pending === null &&
    nowMs - s.fix.transmittedAt <= ARRIVAL_MAX_AGE_S * 1000;

  const engine: EngineWithModel = {
    ingestSnapshot(fixes) {
      const keep = new Set<string>();
      for (const f of fixes) keep.add(f.id);
      for (const id of states.keys()) {
        if (!keep.has(id)) {
          states.delete(id);
          dirty = true;
        }
      }
      for (const f of fixes) ingestOne(f);
    },
    ingest(fixes) {
      for (const f of fixes) ingestOne(f);
    },
    remove(ids) {
      for (const id of ids) if (states.delete(id)) dirty = true;
    },
    views(nowMs) {
      if (dirty) {
        order = [...states.values()];
        list = order.map((s) => s.view);
        dirty = false;
      }
      for (let i = 0; i < order.length; i++) fillView(order[i]!, nowMs);
      return list;
    },
    view(vehicleId, nowMs) {
      const s = states.get(vehicleId);
      return s ? fillView(s, nowMs) : null;
    },
    arrivals(stopId, nowMs) {
      const occ = stopIndex.get(stopId);
      if (!occ) return [];
      const out: Arrival[] = [];
      for (const s of states.values()) {
        if (!s.match || !s.trajeto || !predictable(s, nowMs)) continue;
        const age = (nowMs - s.fix.transmittedAt) / 1000;
        const traj = s.trajeto;
        const pos = predDist(s, nowMs);
        let stopDist = -1;
        for (const o of occ) {
          if (o.trajeto === traj && o.distM + STOP_PASSED_TOL_M >= pos) {
            stopDist = o.distM;
            break;
          }
        }
        if (stopDist < 0) continue;
        const { eta, source, modelEta, op, learnedN } = etaCore(
          model,
          s,
          stopId,
          pos,
          stopDist,
          age,
          nowMs,
        );
        const line = network.lineById.get(traj.lineId);
        out.push({
          vehicleId: s.fix.id,
          prefixo: s.fix.prefixo,
          lineId: traj.lineId,
          lineNumber: (s.inferred ? line?.numero : s.fix.lineNumber) ?? line?.numero ?? '',
          trajetoId: traj.id,
          headsign: traj.headsign,
          stopId,
          etaSec: eta,
          distM: Math.max(0, stopDist - pos),
          confidence: capConfidence(s, confidenceOf(age, s.match.offsetM, learnedN, modelEta, op)),
          source,
          passengers: s.fix.passengers,
        });
      }
      out.sort((a, b) => a.etaSec - b.etaSec);
      return out;
    },
    exportModel() {
      let at = 0;
      for (const v of inferrer.memory.values()) at = Math.max(at, v.at);
      return model.export({ ids: inferrer.exportMemory(at) });
    },
    importModel(json) {
      const extra = model.import(json);
      if (extra) inferrer.importMemory(extra.ids);
    },
    setTimetable(s) {
      inferrer.setTimetable(s);
    },
    importLineMemory(json) {
      inferrer.importServerMemory(json);
      // Buses already being scored get the prior now, not only their later candidates.
      for (const [id, s] of states) inferrer.refreshPriors(s.inf, id);
    },
    trajetoOf(vehicleId) {
      const s = states.get(vehicleId);
      if (!s) return null;
      return { trajetoId: s.trajeto?.id ?? null, inferred: s.inferred };
    },
    setInferParams(params) {
      inferrer.params = { ...inferrer.params, ...params };
    },
    predict(vehicleId, nowMs) {
      const s = states.get(vehicleId);
      if (!s) return null;
      if (!s.match || !s.geom || !s.trajeto) {
        const out = { lat: 0, lng: 0, distM: null };
        rawPosition(s, nowMs, out);
        return out;
      }
      const d = predDist(s, nowMs);
      const pt = { trajetoId: '', distM: 0, lat: 0, lng: 0, bearingDeg: 0, offsetM: 0 };
      pointAt(s.geom, d, pt);
      return { lat: pt.lat, lng: pt.lng, distM: d };
    },
    setPacePrior(prior) {
      model.setPrior(prior);
    },
    setStretchTimes(times) {
      model.setStretchTimes(times);
    },
    rideTime: (trajetoId, fromM, toM, nowMs) => model.remaining(trajetoId, fromM, toM, nowMs),
    etaTo(vehicleId, stopId, stopDistM, nowMs) {
      const s = states.get(vehicleId);
      if (!s || !s.match || !s.trajeto || !predictable(s, nowMs)) return null;
      const age = (nowMs - s.fix.transmittedAt) / 1000;
      const pos = predDist(s, nowMs);
      if (stopDistM + STOP_PASSED_TOL_M < pos) return null;
      return etaCore(model, s, stopId, pos, stopDistM, age, nowMs).eta;
    },
    fixMatch(vehicleId) {
      const m = states.get(vehicleId)?.match;
      if (!m) return null;
      return {
        trajetoId: m.trajetoId,
        distM: m.distM,
        lat: m.lat,
        lng: m.lng,
        bearingDeg: m.bearingDeg,
        offsetM: m.offsetM,
      };
    },
  };
  return engine;
}
