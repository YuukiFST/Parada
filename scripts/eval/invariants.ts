/**
 * Rider-visible invariants of the engine, measured on what the map shows: the recording is fed
 * the way the app's feed does it (src/realtime/feed.ts `parsePayload`, bounding box included;
 * first snapshot → ingestSnapshot, then upserts and removals after two missed snapshots), and
 * `views()` is sampled at 1 Hz of replay time between snapshot arrivals.
 *
 * Ground truth comes from the recording's own fixes: the position at t is interpolated between
 * the fixes around t (≤ 90 s apart); fixes that jump away and come back (spikes) are left out of
 * the truth. Invariants:
 *  1. reverse: displayed distM on an unchanged trajeto never falls by more than 2 m per sample
 *     (a new trip on a loop, end → start, is counted apart as `restarts`).
 *  2. heading: displayed bearing vs the bearing of the displacement between the fixes around t
 *     (when it exceeds 40 m); shares over 90° and 45°, matched and unmatched views.
 *  3. wrong direction: displayed on a trajeto while three consecutive fixes around t, projected
 *     on that trajeto at the pass nearest the displayed distM, fall by > 25 m twice in a row.
 *  4. false off-route: displayed position > 75 m from the bus's shape while both fixes around t
 *     are ≤ 30 m from it (lateral), and the literal variant: > 75 m from the truth snapped to
 *     the shape.
 *  5. far outliers: displayed position > 500 m from the truth, with the cause of the ten worst.
 */
import type { Network, Trajeto, VehicleFix, VehicleView } from '../../src/core/types';
import type { EngineWithModel } from '../../src/engine/index';
import { bearingDeg, haversineM } from '../../src/core/geo';
import { feedTrajetoResolver } from '../../src/engine/feedTrajeto';
import { forEachNearSegment, getGeom, pointAt } from '../../src/engine/geometry';

const TRUTH_MAX_GAP_MS = 90_000;
const SPIKE_KMH = 120;
const REVERSE_MIN_M = 2;
const HEADING_MIN_DISP_M = 40;
const WRONG_DIR_NOISE_M = 25;
const PASS_WINDOW_M = 2000;
const ON_SHAPE_M = 30;
const OFF_ROUTE_M = 75;
const FAR_M = 500;
const PROJ_RADIUS_M = 60;

export interface RecordedLine {
  fetchedAt: number;
  payload: unknown;
}

export interface FarCase {
  id: string;
  at: string;
  dist_m: number;
  cause: string;
}

export interface InvariantReport {
  samples: number;
  reverse: { steps: number; total_m: number; worst_m: number; restarts: number; at_fix: number };
  heading: Record<
    'matched' | 'unmatched',
    {
      n: number;
      over90: number;
      over45: number;
      share90: number;
      share45: number;
      no_bearing: number;
    }
  >;
  /**
   * Bus-seconds shown on route (displayState 'on-route') on a trajeto the fixes around t move
   * backwards along; an episode ends when the bus is switched to a trajeto it moves forward on,
   * or flagged ('uncertain', 'reversing' inside the engine: no trajeto of the line explains the
   * movement).
   */
  wrong_direction: {
    bus_s: number;
    share: number;
    episodes: number;
    ttc_p50_s: number | null;
    ttc_p90_s: number | null;
    ttc_fixes_p50: number | null;
    ttc_fixes_p90: number | null;
    /** Distinct buses with at least one episode. */
    buses: number;
    /** Seconds from the arrival of the first backward fix of an episode to its end. */
    switch_p50_s: number | null;
    switch_p90_s: number | null;
    switch_max_s: number | null;
    /**
     * Samples drawn frozen on route while the fixes say wrong direction and the first backward
     * fix has already been received (a hold masking the evidence): must be 0.
     */
    held_while_wrong: number;
  };
  /**
   * The feed's own direction label, from the fixes alone (no engine): bus-seconds during which
   * three consecutive fixes labelled with one trajeto fall back along it twice in a row, and
   * no pass of the shape explains them as forward.
   */
  feed_label_wrong: {
    bus_s: number;
    share: number;
    buses: number;
    labelled_s: number;
    /** Samples during the fix interval after the engine received both backward steps… */
    samples: number;
    /** …in which the map still draws the bus on the wrongly labelled trajeto, moving along it. */
    shown_on_wrong_label: number;
  };
  off_route: {
    n: number;
    count: number;
    share: number;
    worst_m: number;
    literal_count: number;
    literal_share: number;
  };
  far: {
    n: number;
    count: number;
    share: number;
    by_cause: Record<string, number>;
    worst: FarCase[];
  };
  truth_spikes: number;
  /** |displayed − truth| (m) p50/p90 over the samples with truth, matched and unmatched views. */
  display_error: Record<
    'matched' | 'unmatched',
    { p50: number | null; p90: number | null; n: number }
  >;
}

const pct = (xs: number[], p: number): number | null => {
  if (xs.length === 0) return null;
  const s = Float64Array.from(xs).sort();
  return s[Math.min(s.length - 1, Math.floor(p * s.length))]!;
};
const r3 = (x: number): number => Math.round(x * 1e5) / 1e5;
const angDiff = (a: number, b: number): number => {
  const d = Math.abs((((a - b) % 360) + 360) % 360);
  return d > 180 ? 360 - d : d;
};

/** Along-shape positions (m) of every segment of `t` within `radius` of a point. */
function projections(t: Trajeto, lat: number, lng: number, radius: number): number[] {
  const g = getGeom(t);
  if (g.n < 2) return [];
  const x = (lng - g.lng0) * g.kx;
  const y = (lat - g.lat0) * g.ky;
  const out: number[] = [];
  forEachNearSegment(g, x, y, radius, (s) => {
    const ax = g.xs[s]!;
    const ay = g.ys[s]!;
    const dx = g.xs[s + 1]! - ax;
    const dy = g.ys[s + 1]! - ay;
    const l2 = dx * dx + dy * dy;
    const f = l2 > 0 ? Math.min(1, Math.max(0, ((x - ax) * dx + (y - ay) * dy) / l2)) : 0;
    const off = Math.hypot(ax + f * dx - x, ay + f * dy - y);
    if (off > radius) return;
    out.push(t.cumM[s]! + f * (t.cumM[s + 1]! - t.cumM[s]!));
  });
  return out;
}

/** Lateral distance (m) from a point to the shape; brute force past the index radius. */
function lateral(t: Trajeto, lat: number, lng: number): number {
  const g = getGeom(t);
  if (g.n < 2) return Infinity;
  const x = (lng - g.lng0) * g.kx;
  const y = (lat - g.lat0) * g.ky;
  let best = Infinity;
  const seg = (s: number): void => {
    const ax = g.xs[s]!;
    const ay = g.ys[s]!;
    const dx = g.xs[s + 1]! - ax;
    const dy = g.ys[s + 1]! - ay;
    const l2 = dx * dx + dy * dy;
    const f = l2 > 0 ? Math.min(1, Math.max(0, ((x - ax) * dx + (y - ay) * dy) / l2)) : 0;
    best = Math.min(best, Math.hypot(ax + f * dx - x, ay + f * dy - y));
  };
  forEachNearSegment(g, x, y, 150, seg);
  if (best <= 150) return best;
  for (let s = 0; s < g.n - 1; s++) seg(s);
  return best;
}

/**
 * The app's payload parser (src/realtime/feed.ts `parsePayload`), passed in at run time: feed.ts
 * uses DOM types the node typecheck of scripts/ does not include.
 */
export type ParsePayload = (x: unknown) => {
  vehicles: {
    id: string;
    prefixo: string;
    lat: number;
    lng: number;
    headingDeg: number | null;
    speedKmh: number | null;
    ts: number;
    lineId: string | null;
    lineNumber: string | null;
    trajetoId: string | null;
    dir: 0 | 1 | null;
  }[];
} | null;

/** Feed-mimic: the fixes the app would hand the engine per snapshot (see src/realtime/feed.ts). */
export interface Step {
  T: number;
  snapshot: VehicleFix[] | null;
  upserts: VehicleFix[];
  removals: string[];
}
/** One recorded response at a time; null when the payload is unusable. */
export function createFeedSteps(parsePayload: ParsePayload): (line: RecordedLine) => Step | null {
  const fleet = new Map<string, { fix: VehicleFix; ts: number; misses: number }>();
  let started = false;
  return ({ fetchedAt, payload }) => {
    const p = parsePayload(payload);
    if (!p) return null;
    const changed: VehicleFix[] = [];
    const present = new Set<string>();
    for (const v of p.vehicles) {
      if (v.ts * 1000 > fetchedAt + 5 * 60_000) continue;
      present.add(v.id);
      const prev = fleet.get(v.id);
      if (prev) {
        prev.misses = 0;
        if (v.ts < prev.ts) continue;
        const f = prev.fix;
        if (v.ts === prev.ts && v.lat === f.lat && v.lng === f.lng && v.trajetoId === f.trajetoId)
          continue;
      }
      const fix: VehicleFix = {
        id: v.id,
        prefixo: v.prefixo,
        lat: v.lat,
        lng: v.lng,
        headingDeg: v.headingDeg,
        speedKmh: v.speedKmh,
        transmittedAt: Math.min(v.ts * 1000, fetchedAt),
        receivedAt: fetchedAt,
        lineId: v.lineId,
        lineNumber: v.lineNumber,
        trajetoId: v.trajetoId,
        sentido: v.dir === 0 ? 'ida' : v.dir === 1 ? 'volta' : null,
        progressPct: null,
        passengers: null,
        etaByStopSec: {},
        ignition: true,
        offRoute: false,
        offline: false,
      };
      fleet.set(v.id, { fix, ts: v.ts, misses: 0 });
      changed.push(fix);
    }
    const removals: string[] = [];
    for (const [id, e] of fleet) {
      if (present.has(id)) continue;
      if (++e.misses >= 2) {
        fleet.delete(id);
        removals.push(id);
      }
    }
    if (started) return { T: fetchedAt, snapshot: null, upserts: changed, removals };
    started = true;
    return {
      T: fetchedAt,
      snapshot: [...fleet.values()].map((e) => e.fix),
      upserts: [],
      removals: [],
    };
  };
}
function feedSteps(lines: RecordedLine[], parsePayload: ParsePayload): Step[] {
  const next = createFeedSteps(parsePayload);
  return lines.map(next).filter((s) => s !== null);
}

/** Truth track per vehicle: fixes by time, spikes (away and back at > SPIKE_KMH) removed. */
function truthTracks(steps: Step[]): {
  tracks: Map<string, VehicleFix[]>;
  raw: Map<string, VehicleFix[]>;
  spikes: number;
} {
  const raw = new Map<string, VehicleFix[]>();
  for (const s of steps) {
    for (const f of s.snapshot ?? s.upserts) {
      let h = raw.get(f.id);
      if (!h) raw.set(f.id, (h = []));
      if (h.length && f.transmittedAt <= h.at(-1)!.transmittedAt) continue;
      h.push(f);
    }
  }
  const kmh = (a: VehicleFix, b: VehicleFix): number =>
    (haversineM(a.lat, a.lng, b.lat, b.lng) /
      Math.max(1, (b.transmittedAt - a.transmittedAt) / 1000)) *
    3.6;
  let spikes = 0;
  const tracks = new Map<string, VehicleFix[]>();
  for (const [id, h] of raw) {
    const out: VehicleFix[] = [];
    for (let i = 0; i < h.length; i++) {
      const a = out.at(-1);
      const b = h[i + 1];
      if (
        a &&
        b &&
        kmh(a, h[i]!) > SPIKE_KMH &&
        kmh(h[i]!, b) > SPIKE_KMH &&
        kmh(a, b) < SPIKE_KMH
      ) {
        spikes++;
        continue;
      }
      out.push(h[i]!);
    }
    tracks.set(id, out);
  }
  return { tracks, raw, spikes };
}

interface Prev {
  t: number;
  traj: string | null;
  d: number;
  wrongSince: number;
  wrongFixes: number;
  /** receivedAt of the first backward fix of the running episode. */
  wrongFirstRecv: number;
  lastFixT: number;
}

export function measureInvariants(
  lines: RecordedLine[],
  net: Network,
  engine: EngineWithModel,
  parsePayload: ParsePayload,
): InvariantReport {
  const labelled = feedTrajetoResolver(net);
  const steps = feedSteps(lines, parsePayload).map((s) => ({
    ...s,
    snapshot: s.snapshot?.map(labelled) ?? null,
    upserts: s.upserts.map(labelled),
  }));
  const { tracks, raw, spikes } = truthTracks(steps);
  const projMemo = new Map<string, number[]>();
  const proj = (f: VehicleFix, t: Trajeto, r: number): number[] => {
    const k = `${f.id}@${f.transmittedAt}|${t.id}|${r}`;
    let v = projMemo.get(k);
    if (!v) projMemo.set(k, (v = projections(t, f.lat, f.lng, r)));
    return v;
  };
  const nearest = (xs: number[], d: number): number => {
    let best = NaN;
    for (const x of xs)
      if (Math.abs(x - d) <= PASS_WINDOW_M && !(Math.abs(x - d) >= Math.abs(best - d))) best = x;
    return best;
  };

  const rep: InvariantReport = {
    samples: 0,
    reverse: { steps: 0, total_m: 0, worst_m: 0, restarts: 0, at_fix: 0 },
    heading: {
      matched: { n: 0, over90: 0, over45: 0, share90: 0, share45: 0, no_bearing: 0 },
      unmatched: { n: 0, over90: 0, over45: 0, share90: 0, share45: 0, no_bearing: 0 },
    },
    wrong_direction: {
      bus_s: 0,
      share: 0,
      episodes: 0,
      ttc_p50_s: null,
      ttc_p90_s: null,
      ttc_fixes_p50: null,
      ttc_fixes_p90: null,
      buses: 0,
      switch_p50_s: null,
      switch_p90_s: null,
      switch_max_s: null,
      held_while_wrong: 0,
    },
    feed_label_wrong: {
      bus_s: 0,
      share: 0,
      buses: 0,
      labelled_s: 0,
      samples: 0,
      shown_on_wrong_label: 0,
    },
    off_route: { n: 0, count: 0, share: 0, worst_m: 0, literal_count: 0, literal_share: 0 },
    far: { n: 0, count: 0, share: 0, by_cause: {}, worst: [] },
    truth_spikes: spikes,
    display_error: {
      matched: { p50: null, p90: null, n: 0 },
      unmatched: { p50: null, p90: null, n: 0 },
    },
  };
  const dispErr: Record<'matched' | 'unmatched', number[]> = { matched: [], unmatched: [] };
  const labelWrong = feedLabelWrong(tracks, net);
  rep.feed_label_wrong = labelWrong.report;
  const prevById = new Map<string, Prev>();
  const ttcS: number[] = [];
  const switchS: number[] = [];
  const wrongBuses = new Set<string>();
  const ttcF: number[] = [];
  let wrongN = 0;
  const farBest = new Map<string, { score: number; c: FarCase }>();

  const sample = (v: VehicleView, t: number): void => {
    const id = v.fix.id;
    rep.samples++;
    const m = v.match;
    const traj = m ? (net.trajetoById.get(m.trajetoId) ?? null) : null;
    let pv = prevById.get(id);
    if (!pv)
      prevById.set(
        id,
        (pv = {
          t: -1,
          traj: null,
          d: 0,
          wrongSince: -1,
          wrongFixes: 0,
          wrongFirstRecv: 0,
          lastFixT: v.fix.transmittedAt,
        }),
      );
    // 1. reverse motion
    if (m && traj && pv.t === t - 1000 && pv.traj === m.trajetoId) {
      const step = m.distM - pv.d;
      if (step < -REVERSE_MIN_M) {
        if (pv.d > traj.lengthM - 400 && m.distM < 400) rep.reverse.restarts++;
        else {
          rep.reverse.steps++;
          if (v.fix.transmittedAt !== pv.lastFixT) rep.reverse.at_fix++;
          rep.reverse.total_m += -step;
          rep.reverse.worst_m = Math.max(rep.reverse.worst_m, -step);
        }
      }
    }
    const fixChanged = v.fix.transmittedAt !== pv.lastFixT;
    // Engines that predate displayState: a matched view is on route.
    const onRoute = (v.displayState ?? (m ? 'on-route' : 'unassigned')) === 'on-route';
    const frozen =
      m !== null && pv.t === t - 1000 && pv.traj === m.trajetoId && Math.abs(m.distM - pv.d) < 0.01;
    let firstBackRecv = 0;
    pv.t = t;
    pv.traj = m ? m.trajetoId : null;
    pv.d = m ? m.distM : 0;
    pv.lastFixT = v.fix.transmittedAt;

    // Truth around t
    const h = tracks.get(id);
    let wrong = false;
    if (h) {
      let i = 0;
      let lo = 0;
      let hi = h.length - 1;
      while (lo <= hi) {
        const mid = (lo + hi) >> 1;
        if (h[mid]!.transmittedAt <= t) {
          i = mid;
          lo = mid + 1;
        } else hi = mid - 1;
      }
      const a = h[i]!;
      const b = h[i + 1];
      if (b && a.transmittedAt <= t && b.transmittedAt - a.transmittedAt <= TRUTH_MAX_GAP_MS) {
        const fr = (t - a.transmittedAt) / (b.transmittedAt - a.transmittedAt);
        const qLat = a.lat + fr * (b.lat - a.lat);
        const qLng = a.lng + fr * (b.lng - a.lng);
        // 2. heading
        const disp = haversineM(a.lat, a.lng, b.lat, b.lng);
        if (disp > HEADING_MIN_DISP_M) {
          const hb = rep.heading[m ? 'matched' : 'unmatched'];
          hb.n++;
          if (v.bearingDeg === null) hb.no_bearing++;
          else {
            const e = angDiff(v.bearingDeg, bearingDeg(a.lat, a.lng, b.lat, b.lng));
            if (e > 90) hb.over90++;
            if (e > 45) hb.over45++;
          }
        }
        // 3. wrong direction
        const z = h[i - 1];
        if (m && traj && z && a.transmittedAt - z.transmittedAt <= TRUTH_MAX_GAP_MS) {
          wrongN++;
          const d0 = nearest(proj(z, traj, PROJ_RADIUS_M), m.distM);
          const d1 = nearest(proj(a, traj, PROJ_RADIUS_M), m.distM);
          const d2 = nearest(proj(b, traj, PROJ_RADIUS_M), m.distM);
          wrong = d0 - d1 > WRONG_DIR_NOISE_M && d1 - d2 > WRONG_DIR_NOISE_M;
          firstBackRecv = a.receivedAt;
        }
        // 4. false off-route
        const shapeId = m?.trajetoId ?? engine.trajetoOf(id)?.trajetoId ?? v.fix.trajetoId;
        const shape = shapeId ? net.trajetoById.get(shapeId) : undefined;
        if (
          shape &&
          proj(a, shape, ON_SHAPE_M).length > 0 &&
          proj(b, shape, ON_SHAPE_M).length > 0
        ) {
          rep.off_route.n++;
          const lat = lateral(shape, v.lat, v.lng);
          if (lat > OFF_ROUTE_M) {
            rep.off_route.count++;
            rep.off_route.worst_m = Math.max(rep.off_route.worst_m, lat);
          }
          const q = getGeom(shape);
          const qs = projections(shape, qLat, qLng, PROJ_RADIUS_M);
          if (qs.length > 0) {
            const qd = m && m.trajetoId === shape.id ? nearest(qs, m.distM) : qs[0]!;
            const pt = { distM: 0, lat: 0, lng: 0, bearingDeg: 0 };
            if (Number.isFinite(qd)) {
              pointAt(q, qd, pt);
              if (haversineM(v.lat, v.lng, pt.lat, pt.lng) > OFF_ROUTE_M)
                rep.off_route.literal_count++;
            }
          }
        }
        // 5. far outliers
        rep.far.n++;
        const far = haversineM(v.lat, v.lng, qLat, qLng);
        dispErr[m ? 'matched' : 'unmatched'].push(far);
        if (far > FAR_M) {
          rep.far.count++;
          const c = farCause(v, raw.get(id) ?? [], qLat, qLng, wrong, net, a.transmittedAt);
          rep.far.by_cause[c.kind] = (rep.far.by_cause[c.kind] ?? 0) + 1;
          const key = `${id}@${v.fix.transmittedAt}`;
          const best = farBest.get(key);
          if (!best || far > best.score) {
            farBest.set(key, {
              score: far,
              c: {
                id,
                at: new Date(t).toISOString().slice(11, 19),
                dist_m: Math.round(far),
                cause: `${c.kind}: ${c.text}`,
              },
            });
          }
        }
      }
    }
    // Feed label wrong: is the bus still drawn on that label, moving along it?
    const iv = labelWrong.intervals.get(id);
    if (iv) {
      for (const w of iv) {
        if (t < w.from || t >= w.to) continue;
        rep.feed_label_wrong.samples++;
        if (m && m.trajetoId === w.trajetoId && onRoute)
          rep.feed_label_wrong.shown_on_wrong_label++;
        break;
      }
    }
    // episodes of wrong direction: only while drawn on route moving along that trajeto
    if (wrong && onRoute) {
      rep.wrong_direction.bus_s++;
      wrongBuses.add(id);
      // A hold masks the evidence only once the backward fix has reached the engine.
      if (frozen && onRoute && firstBackRecv <= t) {
        rep.wrong_direction.held_while_wrong++;
      }
      if (pv.wrongSince < 0) {
        pv.wrongFirstRecv = firstBackRecv;
        pv.wrongSince = t;
        pv.wrongFixes = 0;
      } else if (fixChanged) pv.wrongFixes++;
    } else if (pv.wrongSince >= 0) {
      rep.wrong_direction.episodes++;
      ttcS.push((t - pv.wrongSince) / 1000);
      ttcF.push(pv.wrongFixes + (fixChanged ? 1 : 0));
      switchS.push((t - pv.wrongFirstRecv) / 1000);
      pv.wrongSince = -1;
    }
  };

  for (let k = 0; k < steps.length; k++) {
    const s = steps[k]!;
    if (s.snapshot) engine.ingestSnapshot(s.snapshot);
    else {
      if (s.removals.length) engine.remove(s.removals);
      if (s.upserts.length) engine.ingest(s.upserts);
    }
    const end = steps[k + 1]?.T ?? s.T + 16_000;
    for (let t = s.T; t < end; t += 1000) {
      for (const v of engine.views(t)) sample(v, t);
    }
    if (k + 1 < steps.length) for (const id of steps[k + 1]!.removals) prevById.delete(id);
  }

  for (const hb of Object.values(rep.heading)) {
    hb.share90 = r3(hb.over90 / Math.max(1, hb.n));
    hb.share45 = r3(hb.over45 / Math.max(1, hb.n));
  }
  const wd = rep.wrong_direction;
  wd.share = r3(wd.bus_s / Math.max(1, wrongN));
  wd.buses = wrongBuses.size;
  wd.switch_p50_s = pct(switchS, 0.5);
  wd.switch_p90_s = pct(switchS, 0.9);
  wd.switch_max_s = switchS.length ? Math.max(...switchS) : null;
  wd.ttc_p50_s = pct(ttcS, 0.5);
  wd.ttc_p90_s = pct(ttcS, 0.9);
  wd.ttc_fixes_p50 = pct(ttcF, 0.5);
  wd.ttc_fixes_p90 = pct(ttcF, 0.9);
  rep.reverse.total_m = Math.round(rep.reverse.total_m);
  rep.reverse.worst_m = Math.round(rep.reverse.worst_m);
  rep.off_route.share = r3(rep.off_route.count / Math.max(1, rep.off_route.n));
  rep.off_route.literal_share = r3(rep.off_route.literal_count / Math.max(1, rep.off_route.n));
  rep.off_route.worst_m = Math.round(rep.off_route.worst_m);
  for (const k of ['matched', 'unmatched'] as const) {
    const xs = dispErr[k];
    const r = (x: number | null): number | null => (x === null ? null : Math.round(x));
    rep.display_error[k] = { p50: r(pct(xs, 0.5)), p90: r(pct(xs, 0.9)), n: xs.length };
  }
  rep.far.share = r3(rep.far.count / Math.max(1, rep.far.n));
  rep.far.worst = [...farBest.values()]
    .sort((a, b) => b.score - a.score)
    .slice(0, 10)
    .map((x) => x.c);
  return rep;
}

/** See InvariantReport.feed_label_wrong. */
function feedLabelWrong(
  tracks: Map<string, VehicleFix[]>,
  net: Network,
): {
  report: InvariantReport['feed_label_wrong'];
  intervals: Map<string, { from: number; to: number; trajetoId: string }[]>;
} {
  const intervals = new Map<string, { from: number; to: number; trajetoId: string }[]>();
  let bad = 0;
  let all = 0;
  const buses = new Set<string>();
  for (const [id, h] of tracks) {
    for (let i = 1; i + 1 < h.length; i++) {
      const z = h[i - 1]!;
      const a = h[i]!;
      const b = h[i + 1]!;
      const tid = a.trajetoId;
      if (!tid || z.trajetoId !== tid || b.trajetoId !== tid) continue;
      if (b.transmittedAt - z.transmittedAt > 2 * TRUTH_MAX_GAP_MS) continue;
      const traj = net.trajetoById.get(tid);
      if (!traj) continue;
      const w = Math.min(90, (b.transmittedAt - a.transmittedAt) / 1000);
      const pa = projections(traj, a.lat, a.lng, PROJ_RADIUS_M);
      if (pa.length === 0) continue;
      const pz = projections(traj, z.lat, z.lng, PROJ_RADIUS_M);
      const pb = projections(traj, b.lat, b.lng, PROJ_RADIUS_M);
      let fwd = false;
      let back = false;
      for (const c of pa) {
        const dz = nearestTo(pz, c);
        const db = nearestTo(pb, c);
        if (c - dz > WRONG_DIR_NOISE_M && db - c > WRONG_DIR_NOISE_M) fwd = true;
        if (dz - c > WRONG_DIR_NOISE_M && c - db > WRONG_DIR_NOISE_M) back = true;
      }
      all += w;
      if (back && !fwd) {
        bad += w;
        buses.add(id);
        let l = intervals.get(id);
        if (!l) intervals.set(id, (l = []));
        // Once both backward steps (z → a → b) have reached the engine, for one fix interval.
        l.push({
          from: b.receivedAt,
          to: b.receivedAt + (b.transmittedAt - a.transmittedAt),
          trajetoId: tid,
        });
      }
    }
  }
  return {
    report: {
      bus_s: Math.round(bad),
      share: r3(bad / Math.max(1, all)),
      buses: buses.size,
      labelled_s: Math.round(all),
      samples: 0,
      shown_on_wrong_label: 0,
    },
    intervals,
  };
}

/** The value of `xs` nearest `d` within PASS_WINDOW_M, NaN when none. */
function nearestTo(xs: number[], d: number): number {
  let best = NaN;
  for (const x of xs)
    if (Math.abs(x - d) <= PASS_WINDOW_M && !(Math.abs(x - d) >= Math.abs(best - d))) best = x;
  return best;
}

/** Why a displayed position is far from the truth: the first cause that applies. */
function farCause(
  v: VehicleView,
  rawTrack: VehicleFix[],
  qLat: number,
  qLng: number,
  wrongDir: boolean,
  net: Network,
  truthFixT: number,
): { kind: string; text: string } {
  const f = v.fix;
  const k = rawTrack.findIndex((x) => x.transmittedAt === f.transmittedAt);
  const prev = k > 0 ? rawTrack[k - 1] : undefined;
  const fixErr = haversineM(f.lat, f.lng, qLat, qLng);
  const shown = haversineM(v.lat, v.lng, f.lat, f.lng);
  const tag = `${v.match ? `on ${v.match.trajetoId}` : 'unmatched'}${f.trajetoId ? ` feed ${f.trajetoId}` : ''}, age ${Math.round(v.ageSec)} s`;
  if (truthFixT > f.transmittedAt && fixErr > FAR_M) {
    return {
      kind: 'feed_delay',
      text: `a fix ${Math.round((truthFixT - f.transmittedAt) / 1000)} s newer than the shown one exists but was not yet published, shown fix ${Math.round(fixErr)} m from truth [${tag}]`,
    };
  }
  if (fixErr > FAR_M) {
    const kmh = prev
      ? (haversineM(prev.lat, prev.lng, f.lat, f.lng) /
          Math.max(1, (f.transmittedAt - prev.transmittedAt) / 1000)) *
        3.6
      : NaN;
    return {
      kind: kmh > 120 ? 'feed_teleport' : 'feed_jump',
      text: `last fix itself ${Math.round(fixErr)} m from truth (implied ${Number.isFinite(kmh) ? Math.round(kmh) : '?'} km/h from previous fix) [${tag}]`,
    };
  }
  if (v.stale) return { kind: 'stale', text: `drawn ${Math.round(shown)} m from its fix [${tag}]` };
  if (wrongDir)
    return { kind: 'wrong_direction', text: `drawn ${Math.round(shown)} m from its fix [${tag}]` };
  if (v.match && f.trajetoId && v.match.trajetoId !== f.trajetoId) {
    const a = net.trajetoById.get(v.match.trajetoId);
    const b = net.trajetoById.get(f.trajetoId);
    return {
      kind: 'trajeto_differs_from_feed',
      text: `${a?.sentido ?? '?'} vs ${b?.sentido ?? '?'}, drawn ${Math.round(shown)} m from its fix [${tag}]`,
    };
  }
  if (v.match)
    return {
      kind: 'extrapolation',
      text: `drawn ${Math.round(shown)} m from its fix, fix ${Math.round(fixErr)} m from truth [${tag}]`,
    };
  return { kind: 'raw_fix_lag', text: `fix ${Math.round(fixErr)} m from truth [${tag}]` };
}
