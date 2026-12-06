import type { Network, Trajeto, VehicleFix } from '../../core/types';
import { gauss, mulberry32, uniform, type Rand } from './prng';
import { latLngAt, offsetLatLng } from './network';

export interface SimConfig {
  seed: number;
  startMs: number;
  durationS: number;
  busesPerTrajeto: number;
  /** Fix interval range, seconds (uniform jitter). */
  intervalS: [number, number];
  /** Transmission latency range, seconds (uniform). */
  latencyS: [number, number];
  /** GPS noise standard deviation per axis, metres. */
  gpsSigmaM: number;
  headingSigmaDeg: number;
  /** Probability that a fix carries the operator's ETA forecast. */
  operatorEtaProb: number;
}

export const DEFAULT_SIM: SimConfig = {
  seed: 42,
  startMs: Date.UTC(2026, 11, 1, 10, 0, 0),
  durationS: 4 * 3600,
  busesPerTrajeto: 6,
  intervalS: [5, 40],
  latencyS: [2, 30],
  gpsSigmaM: 8,
  headingSigmaDeg: 8,
  operatorEtaProb: 0.7,
};

/** Ground truth for one replay; the metric harness only uses this interface. */
export interface GroundTruth {
  /** True position at tMs, or null when unknown. `trip` changes on every new trip. */
  position(
    vehicleId: string,
    tMs: number,
  ): { trajetoId: string; distM: number; lat: number; lng: number; trip: number } | null;
  /** When the vehicle reaches stopId on its current trip after tMs (ms), or null. */
  arrival(vehicleId: string, stopId: string, tMs: number): number | null;
}

/** A replayable recording: fixes as delivered, plus (optionally) ground truth. */
export interface Recording {
  network: Network;
  /** Every fix; replay feeds them in receivedAt order. */
  fixes: VehicleFix[];
  startMs: number;
  endMs: number;
  truth: GroundTruth;
  /** Mean true speed of the fleet including dwell (for the constant-speed baseline), m/s. */
  meanSpeedMps: number;
}

interface BusTruth {
  trajeto: Trajeto;
  dist: Float64Array; // per second
  trip: Int32Array; // per second
  /** reach[trip][stopIdx] = second the stop is reached (NaN if never). */
  reach: Float64Array[];
}

const ACC = 1.0;
const DEC = 1.3;
const DEC_HARD = 2.5;
const BLOCK_M = 100;

/** Persistent street character per trajeto: speed per 100 m block and traffic lights. */
function streetProfile(t: Trajeto, rand: Rand): { blockKmh: Float64Array; lights: number[] } {
  const blocks = Math.ceil(t.lengthM / BLOCK_M) + 1;
  const blockKmh = new Float64Array(blocks);
  let level = uniform(rand, 22, 40);
  for (let k = 0; k < blocks; k++) {
    if (k % 5 === 0) level = uniform(rand, 18, 48);
    blockKmh[k] = rand() < 0.12 ? uniform(rand, 7, 13) : level * uniform(rand, 0.85, 1.15);
  }
  const lights: number[] = [];
  for (let d = uniform(rand, 250, 600); d < t.lengthM - 150; d += uniform(rand, 350, 700))
    lights.push(d);
  return { blockKmh, lights };
}

interface Halt {
  d: number;
  waitS: number;
}

function tripHalts(t: Trajeto, lights: number[], rand: Rand): Halt[] {
  const h: Halt[] = [];
  for (const s of t.stops)
    if (rand() < 0.85) h.push({ d: s.distM, waitS: Math.round(uniform(rand, 8, 35)) });
  for (const l of lights)
    if (rand() < 0.4) h.push({ d: l, waitS: Math.round(uniform(rand, 8, 45)) });
  h.sort((a, b) => a.d - b.d);
  return h;
}

function simulateBus(
  t: Trajeto,
  profile: ReturnType<typeof streetProfile>,
  cfg: SimConfig,
  rand: Rand,
): BusTruth {
  const N = cfg.durationS + 1;
  const dist = new Float64Array(N);
  const trip = new Int32Array(N);
  const reach: Float64Array[] = [];
  const len = t.lengthM;
  let tripNo = 0;
  let d = uniform(rand, 0, len * 0.9);
  let v = 0;
  let wait = Math.round(uniform(rand, 0, 30));
  let layover = false;
  let factor = 1;
  let halts: Halt[] = [];
  let hi = 0;
  const newTrip = (startD: number): void => {
    factor = Math.min(1.3, Math.max(0.75, 1 + 0.12 * gauss(rand)));
    halts = tripHalts(t, profile.lights, rand);
    hi = 0;
    while (hi < halts.length && halts[hi]!.d <= startD) hi++;
    const r = new Float64Array(t.stops.length).fill(NaN);
    reach.push(r);
  };
  newTrip(d);
  for (let sec = 0; sec < N; sec++) {
    dist[sec] = d;
    trip[sec] = tripNo;
    if (sec === N - 1) break;
    if (wait > 0) {
      wait--;
      v = 0;
      if (wait === 0 && layover) {
        layover = false;
        tripNo++;
        d = 0;
        newTrip(0);
      }
      continue;
    }
    const block = profile.blockKmh[Math.min(profile.blockKmh.length - 1, Math.floor(d / BLOCK_M))]!;
    let target = (block / 3.6) * factor;
    const halt = halts[hi];
    const haltD = halt ? halt.d : len;
    target = Math.min(target, Math.sqrt(2 * DEC * Math.max(0, haltD - d)) + 0.3);
    v = v < target ? Math.min(target, v + ACC) : Math.max(target, v - DEC_HARD);
    let nd = d + v;
    let stopped = false;
    if (nd >= haltD - 1.5) {
      nd = haltD;
      v = 0;
      stopped = true;
    }
    const r = reach[tripNo]!;
    t.stops.forEach((s, i) => {
      if (Number.isNaN(r[i]!) && s.distM > d - 0.001 && s.distM <= nd) r[i] = sec + 1;
    });
    d = nd;
    if (stopped) {
      if (halt) {
        wait = halt.waitS;
        hi++;
      } else {
        wait = Math.round(uniform(rand, 60, 150));
        layover = true;
      }
    }
  }
  return { trajeto: t, dist, trip, reach };
}

/** Simulate the fleet on `network` and return the delivered fixes with ground truth. */
export function simulate(network: Network, partial: Partial<SimConfig> = {}): Recording {
  const cfg: SimConfig = { ...DEFAULT_SIM, ...partial };
  const rand = mulberry32(cfg.seed);
  const buses = new Map<string, BusTruth>();
  const fixes: VehicleFix[] = [];
  let distSum = 0;
  let timeSum = 0;
  for (const t of network.trajetos) {
    const profile = streetProfile(t, rand);
    const line = network.lineById.get(t.lineId);
    for (let b = 0; b < cfg.busesPerTrajeto; b++) {
      const id = `${t.id}#${b}`;
      const bus = simulateBus(t, profile, cfg, rand);
      buses.set(id, bus);
      for (let s = 1; s < bus.dist.length; s++) {
        if (bus.trip[s] === bus.trip[s - 1] && bus.dist[s]! !== bus.dist[s - 1]!) {
          distSum += bus.dist[s]! - bus.dist[s - 1]!;
        }
        // Time while on a trip (layover excluded: dist pinned at length).
        if (bus.dist[s - 1]! < t.lengthM) timeSum += 1;
      }
      let sec = Math.floor(uniform(rand, 0, cfg.intervalS[1]));
      while (sec < cfg.durationS) {
        const d = bus.dist[sec]!;
        const tripNo = bus.trip[sec]!;
        const v = sec > 0 && bus.trip[sec - 1] === tripNo ? d - bus.dist[sec - 1]! : 0;
        const [lat, lng, brg] = latLngAt(t, d);
        const [nlat, nlng] = offsetLatLng(
          lat,
          lng,
          cfg.gpsSigmaM * gauss(rand),
          cfg.gpsSigmaM * gauss(rand),
        );
        const etaByStopSec: Record<string, number> = {};
        if (rand() < cfg.operatorEtaProb) {
          let k = 0;
          for (const s of t.stops) {
            if (s.distM <= d || k >= 10) continue;
            k++;
            const est = ((s.distM - d) / (19 / 3.6)) * Math.max(0.5, 1 + 0.15 * gauss(rand));
            etaByStopSec[s.stopId] = Math.round(est / 60) * 60;
          }
        }
        const transmittedAt = cfg.startMs + sec * 1000;
        fixes.push({
          id,
          prefixo: String(1000 + buses.size),
          lat: nlat,
          lng: nlng,
          headingDeg: v > 1 ? (brg + cfg.headingSigmaDeg * gauss(rand) + 360) % 360 : null,
          speedKmh: v < 0.3 ? 0 : Math.max(0, Math.round(v * 3.6 + 1.5 * gauss(rand))),
          transmittedAt,
          receivedAt:
            transmittedAt + Math.round(uniform(rand, cfg.latencyS[0], cfg.latencyS[1]) * 1000),
          lineId: t.lineId,
          lineNumber: line?.numero ?? null,
          trajetoId: t.id,
          sentido: t.sentido,
          progressPct: Math.round((d / t.lengthM) * 20) * 5,
          passengers: null,
          etaByStopSec,
          ignition: true,
          offRoute: false,
          offline: false,
        });
        sec += Math.max(1, Math.round(uniform(rand, cfg.intervalS[0], cfg.intervalS[1])));
      }
    }
  }

  const truth: GroundTruth = {
    position(vehicleId, tMs) {
      const bus = buses.get(vehicleId);
      if (!bus) return null;
      const x = (tMs - cfg.startMs) / 1000;
      if (x < 0 || x > cfg.durationS) return null;
      const s0 = Math.floor(x);
      const s1 = Math.min(cfg.durationS, s0 + 1);
      const f = x - s0;
      const tripNo = bus.trip[s0]!;
      const d =
        bus.trip[s1] === tripNo
          ? bus.dist[s0]! + f * (bus.dist[s1]! - bus.dist[s0]!)
          : bus.dist[s0]!;
      const [lat, lng] = latLngAt(bus.trajeto, d);
      return { trajetoId: bus.trajeto.id, distM: d, lat, lng, trip: tripNo };
    },
    arrival(vehicleId, stopId, tMs) {
      const bus = buses.get(vehicleId);
      if (!bus) return null;
      const sec = Math.floor((tMs - cfg.startMs) / 1000);
      if (sec < 0 || sec > cfg.durationS) return null;
      const idx = bus.trajeto.stops.findIndex((s) => s.stopId === stopId);
      if (idx < 0) return null;
      const r = bus.reach[bus.trip[sec]!]![idx]!;
      if (Number.isNaN(r) || r <= sec) return null;
      return cfg.startMs + r * 1000;
    },
  };
  return {
    network,
    fixes,
    startMs: cfg.startMs,
    endMs: cfg.startMs + cfg.durationS * 1000,
    truth,
    meanSpeedMps: timeSum > 0 ? distSum / timeSum : 5,
  };
}
