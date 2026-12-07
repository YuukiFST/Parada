/**
 * Presentation rules for vehicles and predictions, in one place. Pure apart from MotionTracker's
 * own state.
 *
 * - Which line a bus is shown on: the line the feed reports, else the line of the trajeto the
 *   engine inferred (`VehicleView.inferredTrajetoId`, shown as "provável"), else none.
 * - How much a prediction is trusted: the engine's `confidence`, capped by the fix age rule and,
 *   for an inferred line, at `media`.
 * - What a missing speed means: upstream never sends 0, so a null speed on a bus that did not move
 *   between its last two fixes reads "parado ou em baixa velocidade".
 */
import { haversineM } from '../core/geo';
import type {
  Confidence,
  DisplayState,
  Network,
  Sentido,
  VehicleFix,
  VehicleView,
} from '../core/types';
import { formatBusCount, formatSpeed } from './format';

/** Fixes older than this make a prediction low-confidence regardless of the engine's score. */
export const OLD_FIX_SEC = 90;
/** Displacement between two fixes below this is GPS noise: the bus did not move. */
export const MOVED_M = 20;

export type LineKind = 'reported' | 'inferred' | 'none';

export interface VehicleLine {
  kind: LineKind;
  /** Network line id, null when unknown to the network. */
  lineId: string | null;
  /** Public number to show, null when there is none (show the fleet number instead). */
  numero: string | null;
}

/** Line a vehicle is shown on. */
export function vehicleLine(
  net: Network,
  v: Pick<VehicleView, 'fix' | 'inferredTrajetoId'>,
): VehicleLine {
  const f = v.fix;
  if (f.lineId) {
    return {
      kind: 'reported',
      lineId: f.lineId,
      numero: net.lineById.get(f.lineId)?.numero ?? f.lineNumber,
    };
  }
  const tid = v.inferredTrajetoId;
  const line = tid ? net.lineById.get(net.trajetoById.get(tid)?.lineId ?? '') : undefined;
  if (line) return { kind: 'inferred', lineId: line.id, numero: line.numero };
  return { kind: 'none', lineId: null, numero: f.lineNumber };
}

/**
 * Trajeto the engine places the bus on: the matched one, else the one it inferred (which can be
 * the sibling direction of a mislabelled feed trajeto), else the feed's. The single source of a
 * bus's direction, headsign and direction list.
 */
export const vehicleTrajetoId = (
  v: Pick<VehicleView, 'fix' | 'match' | 'inferredTrajetoId'>,
): string | null => v.match?.trajetoId ?? v.inferredTrajetoId ?? v.fix.trajetoId ?? null;

/**
 * Direction of a bus, resolved through the network from `vehicleTrajetoId`. Never `fix.sentido`:
 * the feed's direction label is wrong in about 1 % of bus-seconds, and the engine corrects it.
 */
export function vehicleSentido(
  net: Network,
  v: Pick<VehicleView, 'fix' | 'match' | 'inferredTrajetoId'>,
): Sentido | null {
  const tid = vehicleTrajetoId(v);
  return (tid && net.trajetoById.get(tid)?.sentido) || null;
}

/**
 * The bus runs the open line's other direction (owner, 2026-12-05: only the selected direction is
 * emphasised). Direction from the engine's trajeto; a bus whose direction is not confirmed
 * (`uncertain`) or a circular line never counts as the other one.
 */
export function inOtherDirection(
  net: Network,
  v: VehicleView,
  active: Sentido | null | undefined,
): boolean {
  if (active !== 'ida' && active !== 'volta') return false;
  if (displayStateOf(v) === 'uncertain') return false;
  const s = vehicleSentido(net, v);
  return (s === 'ida' || s === 'volta') && s !== active;
}

/**
 * True when the feed reported a trajeto for this bus and the engine places it on a different
 * trajeto of the same line: the feed's direction label was corrected from the bus's movement.
 */
export function directionCorrected(
  net: Network,
  v: Pick<VehicleView, 'fix' | 'match' | 'inferredTrajetoId'>,
): boolean {
  const feed = v.fix.trajetoId;
  const engine = v.match?.trajetoId ?? v.inferredTrajetoId ?? null;
  if (!feed || !engine || feed === engine) return false;
  const a = net.trajetoById.get(feed);
  const b = net.trajetoById.get(engine);
  return !!a && !!b && a.lineId === b.lineId && a.sentido !== b.sentido;
}

/**
 * How far the drawn position can be trusted. The engine's `displayState`, or for an engine that
 * predates it the same reading of the older fields: stale first, a match means on its route, no
 * match with a trajeto means off it.
 */
export function displayStateOf(
  v: Pick<VehicleView, 'fix' | 'match' | 'inferredTrajetoId' | 'stale' | 'displayState'>,
): DisplayState {
  if (v.displayState) return v.displayState;
  if (v.stale) return 'stale';
  if (v.match) return 'on-route';
  return v.fix.trajetoId || v.inferredTrajetoId ? 'off-route' : 'unassigned';
}

/** Positions are current up to 90 s, old up to 180 s; past that the bus is silent. */
export type SignalAge = 'live' | 'old' | 'silent';
export const signalAge = (v: VehicleView): SignalAge =>
  displayStateOf(v) === 'stale' ? 'silent' : v.ageSec > OLD_FIX_SEC ? 'old' : 'live';

/** Buses on a line or one of its directions, each in exactly one group. */
export interface BusCount {
  /** The feed reported the line, and the bus was seen running the direction. */
  running: number;
  /** The feed reported the line; the direction is not confirmed, so it may be either one's. */
  unconfirmed: number;
  /** The engine inferred the line ("linha provável"). */
  probable: number;
  /** No position for 180 s or more: not "em operação". */
  silent: number;
}

/**
 * The only count of buses: Favoritos, Linhas and the line view say the same numbers in the same
 * words (`countTexts`). `onDirection`: whether a bus was seen running what is being counted.
 */
export function countBuses(
  views: readonly VehicleView[],
  onDirection: (v: VehicleView) => boolean,
): BusCount {
  const c: BusCount = { running: 0, unconfirmed: 0, probable: 0, silent: 0 };
  for (const v of views) {
    if (signalAge(v) === 'silent') c.silent++;
    else if (isInferred(v)) c.probable++;
    else if (onDirection(v)) c.running++;
    else c.unconfirmed++;
  }
  return c;
}

/** Buses of the whole line; with one trajeto there is no direction to confirm. */
export const countLine = (net: Network, views: readonly VehicleView[], lineId: string): BusCount =>
  countBuses(
    views.filter((v) => onLine(net, v, lineId)),
    (v) => net.lineById.get(lineId)?.trajetoIds.length === 1 || confirmedTrajetoId(v) !== null,
  );

/** "2 ônibus em operação", "1 com sentido não confirmado"…; empty when none was found. */
export function countTexts(c: BusCount): string[] {
  const groups: [number, string][] = [
    [c.running, 'em operação'],
    [c.unconfirmed, 'com sentido não confirmado'],
    [c.probable, 'com linha provável'],
    [c.silent, 'sem sinal'],
  ];
  return groups
    .filter(([n]) => n > 0)
    .map(([n, what], i) => `${i === 0 ? formatBusCount(n) : n} ${what}`);
}

/** Trajeto the bus was seen moving on; null while its direction is only the feed's word. */
export function confirmedTrajetoId(v: VehicleView): string | null {
  const st = displayStateOf(v);
  return (st === 'on-route' || st === 'stale') && v.match ? v.match.trajetoId : null;
}

/** True when the bus is shown on `lineId` (reported or inferred). */
export const onLine = (net: Network, v: VehicleView, lineId: string): boolean =>
  vehicleLine(net, v).lineId === lineId;

/** True when the engine snapped this bus to a trajeto it inferred, not one the feed reported. */
export const isInferred = (
  v: Pick<VehicleView, 'fix' | 'inferredTrajetoId'> | null | undefined,
): boolean => !!v && !v.fix.lineId && !v.fix.trajetoId && !!v.inferredTrajetoId;

export type ConfidenceReason = 'old' | 'inferred' | null;

export interface PredictionTrust {
  level: Confidence;
  /** Why the level was lowered below the engine's own, for a visible note. */
  reason: ConfidenceReason;
}

const RANK: Record<Confidence, number> = { baixa: 0, media: 1, alta: 2 };

/**
 * The single confidence rule. `engine` is the arrival's `confidence`; `view` the vehicle it
 * belongs to (null when the engine no longer knows it: treated as old).
 */
export function predictionTrust(
  engine: Confidence,
  view: Pick<VehicleView, 'fix' | 'inferredTrajetoId' | 'ageSec'> | null | undefined,
): PredictionTrust {
  if (!view || view.ageSec > OLD_FIX_SEC) return { level: 'baixa', reason: 'old' };
  if (isInferred(view) && RANK[engine] > RANK.media) return { level: 'media', reason: 'inferred' };
  return { level: engine, reason: isInferred(view) ? 'inferred' : null };
}

/** Screen-reader text of a confidence level. */
export const CONFIDENCE_SR: Record<Confidence, string> = {
  alta: 'previsão confiável',
  media: 'previsão aproximada',
  baixa: 'previsão incerta',
};

// ---------------------------------------------------------------- motion

interface Track {
  lat: number;
  lng: number;
  t: number;
  moved: boolean | null;
}

/** Remembers each bus's last fix to tell whether it moved between its last two. */
export class MotionTracker {
  private tracks = new Map<string, Track>();

  get size(): number {
    return this.tracks.size;
  }

  note(fixes: readonly VehicleFix[]): void {
    for (const f of fixes) {
      const prev = this.tracks.get(f.id);
      if (!prev) {
        this.tracks.set(f.id, { lat: f.lat, lng: f.lng, t: f.transmittedAt, moved: null });
      } else if (f.transmittedAt > prev.t) {
        prev.moved = haversineM(prev.lat, prev.lng, f.lat, f.lng) >= MOVED_M;
        prev.lat = f.lat;
        prev.lng = f.lng;
        prev.t = f.transmittedAt;
      }
    }
  }

  /** Full replacement: forget buses absent from `fixes`, then note them. */
  replace(fixes: readonly VehicleFix[]): void {
    const keep = new Set(fixes.map((f) => f.id));
    for (const id of this.tracks.keys()) if (!keep.has(id)) this.tracks.delete(id);
    this.note(fixes);
  }

  remove(ids: readonly string[]): void {
    for (const id of ids) this.tracks.delete(id);
  }

  /** Whether the bus moved between its last two fixes; null before the second fix. */
  moved(id: string): boolean | null {
    return this.tracks.get(id)?.moved ?? null;
  }
}

/** Speed fact for the vehicle view. */
export function speedText(
  kmh: number | null,
  moved: boolean | null,
): { text: string; known: boolean } {
  const s = formatSpeed(kmh);
  if (s) return { text: s, known: true };
  if (kmh === null && moved === false)
    return { text: 'parado ou em baixa velocidade', known: false };
  return { text: 'não informada', known: false };
}
