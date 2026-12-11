/**
 * The fence of a server alert (docs/avisos.md): a stretch of the line's path and the distance along it
 * where the rider wants to be told. The device builds it (`construirCerca`); the Durable Object
 * (worker/avisos.ts) tests it against each fleet read (`passo`), without running the engine. With
 * Parada open the device runs the same `passo` over the buses it receives (src/state/alertWatch.ts).
 *
 * A bus fires the alert when two consecutive reads of it are on the stretch, advancing, and the
 * second is at or past the target while the first was before it, or at once when the first read of it
 * is already between the target and just past the rider's stop (`ateParadaM`) and it runs the
 * alert's direction. A bus the feed gives the alert's
 * line always counts; a bus with no line counts only when the last line it reported today (the
 * collector's table, `TEXT.lines` in coletor/banco.ts) is the alert's and it keeps to the stretch, heading along it
 * ("linha provável", worded so by the app): without that table, any line's bus on a shared avenue
 * would use up the alert. Pure module: no DOM, no Worker API; the replay
 * evaluation (scripts/eval/cerca.ts) runs this same code.
 */
import { haversineM } from '../core/geo.ts';

/** Most points the stretch may carry (the request stays well under 1 KB). */
export const CERCA_MAX_PONTOS = 20;
/** A fix farther than this from the stretch is not on it (the engine's own limit is 60 m). */
export const CERCA_LATERAL_M = 50;
/** The stretch starts this far before the target: two reads of a bus at 60 km/h. */
export const CERCA_ANTES_M = 900;
/** And goes on this far after it, so a bus that jumps past the target is still on the stretch. */
export const CERCA_DEPOIS_M = 350;
/** Two reads of one bus closer than this along the stretch are the same place (GPS jitter). */
const AVANCO_MIN_M = 5;
/** One read cannot move a bus farther than 130 km/h over 16 s; more is a jump to another trip. */
const AVANCO_MAX_M = 600;
/** The reserve for a bus first seen near the stop goes on this far past it. */
const RESERVA_DEPOIS_M = 50;
/**
 * A bus silent this long is only drawn where it was (DisplayState), so its position cannot fire the
 * reserve: a bus parked near the stop since long ago would ring the alert as it is set.
 */
const RESERVA_IDADE_MAX_S = 180;
/** A bus without a line, or seen once with no direction, must head within this of the stretch's. */
const RUMO_MAX_GRAUS = 50;
/** Memory of a bus not seen for this long is dropped. */
const ESQUECER_S = 5 * 60;

export interface Cerca {
  /** The feed's line id (`SlimVehicle.r`). */
  linha: string;
  /** Flat `[lng, lat, …]`, 2 to `CERCA_MAX_PONTOS` points, in the direction of travel. */
  trecho: number[];
  /** Metres along `trecho` where the alert fires. */
  alvoM: number;
  /** Metres from `alvoM` on to the rider's stop; absent on fences set before it existed. */
  ateParadaM?: number;
  /** The feed's direction of the alert's trajeto (0 ida, 1 volta); absent where it has none. */
  d?: 0 | 1;
}

/** What `passo` reads of a fleet row (a subset of `SlimVehicle`). */
export interface Leitura {
  i: string;
  a: number;
  o: number;
  b: number | null;
  t: number;
  r: string | null;
  d?: 0 | 1 | null;
}

export interface Disparo {
  veiculo: string;
  /** The line was not reported: the bus only kept to the stretch. */
  provavel: boolean;
  /** Epoch seconds at which the bus crossed the target, interpolated between its two reads. */
  cruzouEm: number;
}

/** Bus id → the last line it reported today (feed line id). */
export type UltimaLinha = ReadonlyMap<string, string>;

/** Where each bus was on the stretch at its last read; one table per alert. */
export type Memoria = Map<string, { s: number; t: number }>;

const finite = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);

/** The request's `cerca`, or null when it is not one: the server trusts nothing from the device. */
export function lerCerca(x: unknown): Cerca | null {
  if (!x || typeof x !== 'object') return null;
  const { linha, trecho, alvoM, ateParadaM, d } = x as Record<string, unknown>;
  if (typeof linha !== 'string' || linha.length === 0 || linha.length > 64) return null;
  if (!Array.isArray(trecho) || trecho.length < 4 || trecho.length > CERCA_MAX_PONTOS * 2)
    return null;
  if (trecho.length % 2 !== 0 || !trecho.every(finite)) return null;
  for (let i = 0; i < trecho.length; i += 2) {
    if (Math.abs(trecho[i]!) > 180 || Math.abs(trecho[i + 1]!) > 90) return null;
  }
  if (!finite(alvoM) || alvoM <= 0) return null;
  const t = trecho as number[];
  if (alvoM > comprimento(t) + 1) return null;
  if (ateParadaM === undefined) return { linha, trecho: t, alvoM };
  if (!finite(ateParadaM) || ateParadaM < 0 || ateParadaM > CERCA_DEPOIS_M) return null;
  if (d !== undefined && d !== 0 && d !== 1) return null;
  return { linha, trecho: t, alvoM, ateParadaM, ...(d === undefined ? {} : { d }) };
}

/** Metres from the first to the last point of a flat stretch. */
export function comprimento(trecho: readonly number[]): number {
  let m = 0;
  for (let i = 2; i < trecho.length; i += 2)
    m += haversineM(trecho[i - 1]!, trecho[i - 2]!, trecho[i + 1]!, trecho[i]!);
  return m;
}

export interface Local {
  /** Metres east and north of the first point, per vertex. */
  x: number[];
  y: number[];
  cum: number[];
}

const M_PER_DEG = (Math.PI / 180) * 6_371_008.8;

export function localizar(trecho: readonly number[]): Local {
  const lat0 = trecho[1]!;
  const lng0 = trecho[0]!;
  const k = Math.cos((lat0 * Math.PI) / 180);
  const x: number[] = [];
  const y: number[] = [];
  const cum: number[] = [];
  for (let i = 0; i < trecho.length; i += 2) {
    x.push((trecho[i]! - lng0) * M_PER_DEG * k);
    y.push((trecho[i + 1]! - lat0) * M_PER_DEG);
    const n = x.length - 1;
    cum.push(n === 0 ? 0 : cum[n - 1]! + Math.hypot(x[n]! - x[n - 1]!, y[n]! - y[n - 1]!));
  }
  return { x, y, cum };
}

/** Distance along the stretch of the point nearest to (lat, lng), and how far off it is. */
export function projetar(
  trecho: readonly number[],
  lat: number,
  lng: number,
  local: Local = localizar(trecho),
): { s: number; lateralM: number; rumo: number } {
  const k = Math.cos((trecho[1]! * Math.PI) / 180);
  const px = (lng - trecho[0]!) * M_PER_DEG * k;
  const py = (lat - trecho[1]!) * M_PER_DEG;
  let best = { s: 0, lateralM: Infinity, rumo: 0 };
  for (let i = 1; i < local.x.length; i++) {
    const ax = local.x[i - 1]!;
    const ay = local.y[i - 1]!;
    const dx = local.x[i]! - ax;
    const dy = local.y[i]! - ay;
    const len2 = dx * dx + dy * dy;
    const u = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len2));
    const d = Math.hypot(px - (ax + u * dx), py - (ay + u * dy));
    if (d < best.lateralM) {
      best = {
        s: local.cum[i - 1]! + u * Math.sqrt(len2),
        lateralM: d,
        rumo: ((Math.atan2(dx, dy) * 180) / Math.PI + 360) % 360,
      };
    }
  }
  return best;
}

const diferencaGraus = (a: number, b: number): number => {
  const d = Math.abs(a - b) % 360;
  return d > 180 ? 360 - d : d;
};

/** The newest fix of a read, which `memoria` ages against. */
export function maisRecente(leituras: readonly Leitura[]): number {
  let recente = 0;
  for (const v of leituras) recente = Math.max(recente, v.t);
  return recente;
}

/**
 * One fleet read against one fence. Returns the bus that crossed the target in this read, if any;
 * `memoria` keeps what the next read needs. A caller that passes only the buses that can count for
 * the line gives `recente`, the newest fix of the whole read.
 */
export function passo(
  cerca: Cerca,
  memoria: Memoria,
  leituras: readonly Leitura[],
  ultimaLinha: UltimaLinha = new Map(),
  recente: number = maisRecente(leituras),
): Disparo | null {
  const local = localizar(cerca.trecho);
  let achado: Disparo | null = null;
  for (const v of leituras) {
    if ((v.r ?? ultimaLinha.get(v.i)) !== cerca.linha) continue;
    const p = projetar(cerca.trecho, v.a, v.o, local);
    let prev = memoria.get(v.i);
    if (prev && v.t <= prev.t) continue;
    const provavel = v.r === null;
    const naTrilha =
      p.lateralM <= CERCA_LATERAL_M &&
      (!provavel || v.b === null || diferencaGraus(v.b, p.rumo) <= RUMO_MAX_GRAUS);
    if (!naTrilha) {
      memoria.delete(v.i);
      continue;
    }
    const comSentido = cerca.d !== undefined && v.d != null;
    const outroSentido = comSentido && v.d !== cerca.d;
    // A jump shows no advance either: after a signal gap the bus is seen for the first time.
    if (prev && p.s - prev.s > AVANCO_MAX_M) prev = undefined;
    let cruzouEm: number;
    if (prev) {
      const avanco = p.s - prev.s;
      // Jitter keeps the old place, so a bus creeping over the target still crosses it.
      memoria.set(v.i, { s: Math.abs(avanco) < AVANCO_MIN_M ? prev.s : p.s, t: v.t });
      if (avanco < AVANCO_MIN_M) continue;
      // The source gets the direction wrong at times, so an advance over the target counts under
      // either label; at or past it, a bus labelled the other way is not kept as seen.
      if (outroSentido && p.s >= cerca.alvoM) memoria.delete(v.i);
      if (prev.s >= cerca.alvoM || p.s < cerca.alvoM) continue;
      cruzouEm = prev.t + ((cerca.alvoM - prev.s) / avanco) * (v.t - prev.t);
    } else {
      // One read shows no advance, so the direction keeps out the line's other one. A parked bus's
      // heading is unreliable, so it decides only where there is no direction.
      const suspeita =
        recente - v.t > RESERVA_IDADE_MAX_S ||
        outroSentido ||
        (!comSentido && v.b !== null && diferencaGraus(v.b, p.rumo) > RUMO_MAX_GRAUS);
      // What `memoria` holds at or past the target can no longer ring, so a read that cannot count
      // there is not remembered: the next good one is new.
      if (p.s >= cerca.alvoM && suspeita) {
        memoria.delete(v.i);
        continue;
      }
      memoria.set(v.i, { s: p.s, t: v.t });
      if (
        cerca.ateParadaM === undefined ||
        p.s < cerca.alvoM ||
        p.s > cerca.alvoM + cerca.ateParadaM + RESERVA_DEPOIS_M
      )
        continue;
      cruzouEm = v.t;
    }
    // A reported line wins over a bus that merely kept to the stretch.
    if (
      !achado ||
      (achado.provavel && !provavel) ||
      (!achado.provavel === !provavel && cruzouEm < achado.cruzouEm)
    )
      achado = { veiculo: v.i, provavel, cruzouEm };
  }
  // Against the newest fix, not a clock: a read whose fixes are all old must not wipe the table.
  for (const [id, m] of memoria) if (recente - m.t > ESQUECER_S) memoria.delete(id);
  return achado;
}

// ── Device side ─────────────────────────────────────────────────────────────────────────────────

/** What `construirCerca` reads of a trajeto (the app's `Trajeto`). */
export interface FormaTrajeto {
  shape: readonly number[];
  cumM: readonly number[];
  lengthM: number;
  sentido?: string;
}

function pontoEm(f: FormaTrajeto, distM: number): [number, number] {
  const n = f.cumM.length;
  const d = Math.max(0, Math.min(f.lengthM, distM));
  let i = 1;
  while (i < n - 1 && f.cumM[i]! < d) i++;
  const a = f.cumM[i - 1]!;
  const span = f.cumM[i]! - a;
  const u = span <= 0 ? 0 : (d - a) / span;
  const lng = f.shape[2 * (i - 1)]! + u * (f.shape[2 * i]! - f.shape[2 * (i - 1)]!);
  const lat = f.shape[2 * (i - 1) + 1]! + u * (f.shape[2 * i + 1]! - f.shape[2 * (i - 1) + 1]!);
  return [lng, lat];
}

/** Drops the vertex that bends the path least until at most `max` points are left. */
function simplificar(pontos: [number, number][], max: number): [number, number][] {
  const p = pontos.slice();
  const k = Math.cos((p[0]![1] * Math.PI) / 180);
  const desvio = (i: number): number => {
    const [ax, ay] = [p[i - 1]![0] * k, p[i - 1]![1]];
    const [bx, by] = [p[i]![0] * k, p[i]![1]];
    const [cx, cy] = [p[i + 1]![0] * k, p[i + 1]![1]];
    const area = Math.abs((bx - ax) * (cy - ay) - (cx - ax) * (by - ay));
    const base = Math.hypot(cx - ax, cy - ay);
    return base === 0 ? 0 : (area / base) * M_PER_DEG;
  };
  while (p.length > max) {
    let at = 1;
    let min = Infinity;
    for (let i = 1; i < p.length - 1; i++) {
      const d = desvio(i);
      if (d < min) {
        min = d;
        at = i;
      }
    }
    p.splice(at, 1);
  }
  return p;
}

/**
 * The fence for firing when a bus of `linha` reaches `alvoDistM` along the trajeto: a stretch from
 * `CERCA_ANTES_M` before it to `CERCA_DEPOIS_M` after, cut to the trajeto's ends. Null when the
 * target is not on the trajeto. `paradaDistM` is the rider's stop, for the reserve.
 */
export function construirCerca(
  linha: string,
  forma: FormaTrajeto,
  alvoDistM: number,
  paradaDistM?: number,
): Cerca | null {
  if (!(alvoDistM >= 0) || alvoDistM > forma.lengthM) return null;
  const de = Math.max(0, alvoDistM - CERCA_ANTES_M);
  const ate = Math.min(forma.lengthM, alvoDistM + CERCA_DEPOIS_M);
  const pontos: [number, number][] = [pontoEm(forma, de)];
  for (let i = 0; i < forma.cumM.length; i++) {
    const c = forma.cumM[i]!;
    if (c > de && c < ate) pontos.push([forma.shape[2 * i]!, forma.shape[2 * i + 1]!]);
  }
  pontos.push(pontoEm(forma, ate));
  if (pontos.length < 2) return null;
  const poucos = simplificar(pontos, CERCA_MAX_PONTOS);
  const trecho = poucos.flatMap(([lng, lat]) => [round6(lng), round6(lat)]);
  const [alvoLng, alvoLat] = pontoEm(forma, alvoDistM);
  const alvoM = Math.round(projetar(trecho, alvoLat, alvoLng).s);
  if (paradaDistM === undefined) return { linha, trecho, alvoM };
  // Measured along the path, not by projecting the stop: a path that comes back on itself would
  // project it onto the other pass.
  const ateParadaM = Math.max(0, Math.min(CERCA_DEPOIS_M, Math.round(paradaDistM - alvoDistM)));
  const d = forma.sentido === 'ida' ? 0 : forma.sentido === 'volta' ? 1 : undefined;
  return { linha, trecho, alvoM, ateParadaM, ...(d === undefined ? {} : { d }) };
}

const round6 = (x: number): number => Math.round(x * 1e6) / 1e6;

/**
 * How old a position is, typically, when the Durable Object reads it: the fix's own age at the
 * source plus half a read cycle. Measured as the median lag of the recordings (scripts/eval/cerca.ts).
 */
export const LATENCIA_TIPICA_S = 45;

/** Average speed of a bus in the plan's own terms: 18 km/h until something better is measured. */
export const VELOCIDADE_PADRAO_MS = 5;

/** How far before the stop the alert aims, to make up for the age of the positions. */
export const ANTECEDENCIA_M = LATENCIA_TIPICA_S * VELOCIDADE_PADRAO_MS;
/** The server needs this much path before the target to see a bus advance onto it. */
const SERVIDOR_ANTES_MIN_M = 50;

/**
 * The fence of "the bus of `linha` got to the stop at `paradaDistM`". `servidor` is false for a stop
 * so near the start of the line that only the open app can tell. Such a fence aims at the stop
 * itself: aiming before it would put the target at the terminal, where a bus standing short of the
 * stop would count as arrived.
 */
export function cercaDaParada(
  linha: string,
  forma: FormaTrajeto,
  paradaDistM: number,
): { cerca: Cerca; servidor: boolean } | null {
  const servidor = paradaDistM - ANTECEDENCIA_M >= SERVIDOR_ANTES_MIN_M;
  // At a first stop the target is the very start, where a bus standing there projects.
  const alvo = servidor ? paradaDistM - ANTECEDENCIA_M : paradaDistM <= 1 ? 0 : paradaDistM;
  const cerca = construirCerca(linha, forma, alvo, paradaDistM);
  return cerca && { cerca, servidor };
}
