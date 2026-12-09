/**
 * The network as the collector needs it. Projecting the stops and grouping the road stretches
 * takes most of a second, so scripts/coletor/rede.mjs does it at build time (`packRoads`) and the
 * Worker only rebuilds the objects in global scope (`unpackRoads`).
 */
import type { Line, Network, Sentido, Trajeto, VehicleFix } from '../src/core/types';
import { cumulativeM } from '../src/data/codec';
import { Siblings } from '../src/engine/direction';
import { feedTrajetoResolver } from '../src/engine/feedTrajeto';
import { getGeom } from '../src/engine/geometry';
import type { Segment, SegmentIndex, Stretch } from '../scripts/eval/aprendizado/trechos';

const QUANT = 1e5;

export interface PackedRoads {
  /** Content hash of the app's static data (`VITE_DATA_VERSION`, vite.config.ts). */
  version: string;
  lines: [id: string, numero: string][];
  stretches: string[];
  trajetos: {
    id: string;
    line: number;
    sentido: Sentido;
    /** The letreiro the bus shows, the feed's key (`feedTrajetoResolver`), not the destination. */
    headsign: string;
    /** lng, lat deltas in 1e-5 degree. */
    shape: number[];
    stopIds: string[];
    stopM: number[];
    /** Stretch of each segment, -1 when it cannot be timed. */
    stretch: number[];
  }[];
}

export interface Roads {
  version: string;
  network: Network;
  index: SegmentIndex;
  siblings: Siblings;
  resolve: (fix: VehicleFix) => VehicleFix;
  trajetoNumber: Map<Trajeto, number>;
  stretchNumber: Map<Stretch, number>;
}

export function packRoads(
  network: Network & { letreiroByTrajeto?: ReadonlyMap<string, string> },
  index: SegmentIndex,
  version: string,
): PackedRoads {
  const lineNumber = new Map(network.lines.map((l, k) => [l.id, k]));
  const stretches = [...index.stretches.keys()];
  const stretchNumber = new Map(stretches.map((id, k) => [id, k]));
  return {
    version,
    lines: network.lines.map((l) => [l.id, l.numero]),
    stretches,
    trajetos: network.trajetos.map((t) => ({
      id: t.id,
      line: lineNumber.get(t.lineId)!,
      sentido: t.sentido,
      headsign: network.letreiroByTrajeto?.get(t.id) ?? t.headsign,
      shape: t.shape.map(
        (x, k) => Math.round(x * QUANT) - Math.round((t.shape[k - 2] ?? 0) * QUANT),
      ),
      stopIds: t.stops.map((s) => s.stopId),
      stopM: t.stops.map((s) => s.distM),
      stretch: index.byTrajeto
        .get(t.id)!
        .map((s) => (s.stretch ? stretchNumber.get(s.stretch.id)! : -1)),
    })),
  };
}

export function unpackRoads(packed: PackedRoads): Roads {
  const lines: Line[] = packed.lines.map(([id, numero]) => ({
    id,
    numero,
    nome: '',
    trajetoIds: [],
  }));
  const stretches: Partial<Stretch>[] = packed.stretches.map((id) => ({
    id,
    segments: [],
    lines: new Set(),
  }));
  const byTrajeto = new Map<string, Segment[]>();
  const trajetos = packed.trajetos.map((p): Trajeto => {
    const line = lines[p.line]!;
    const shape: number[] = [];
    const at = [0, 0];
    for (const [k, delta] of p.shape.entries()) shape.push((at[k % 2]! += delta) / QUANT);
    const cumM = cumulativeM(shape);
    const trajeto: Trajeto = {
      id: p.id,
      lineId: line.id,
      sentido: p.sentido,
      headsign: p.headsign,
      shape,
      cumM,
      lengthM: cumM.at(-1)!,
      stops: p.stopIds.map((stopId, k) => ({ stopId, distM: p.stopM[k]! })),
    };
    line.trajetoIds.push(p.id);
    byTrajeto.set(
      p.id,
      p.stretch.map((n, index): Segment => {
        const [fromM, toM] = [p.stopM[index]!, p.stopM[index + 1]!];
        const segment: Segment = {
          id: `${p.id}:${index}`,
          trajeto,
          index,
          fromStop: p.stopIds[index]!,
          toStop: p.stopIds[index + 1]!,
          fromM,
          toM,
          lengthM: toM - fromM,
          stretch: null,
          defect: n < 0 ? 'ponto-longe' : null,
        };
        const stretch = stretches[n];
        if (stretch) {
          stretch.reference ??= segment;
          stretch.segments!.push(segment);
          stretch.lines!.add(line.id);
          segment.stretch = stretch as Stretch;
        }
        return segment;
      }),
    );
    getGeom(trajeto);
    return trajeto;
  });
  const network: Network = {
    builtAt: '',
    lines,
    stops: [],
    trajetos,
    lineById: new Map(lines.map((l) => [l.id, l])),
    stopById: new Map(),
    trajetoById: new Map(trajetos.map((t) => [t.id, t])),
  };
  const whole = stretches as Stretch[];
  return {
    version: packed.version,
    network,
    index: {
      segments: [...byTrajeto.values()].flat(),
      byTrajeto,
      stretches: new Map(whole.map((s) => [s.id, s])),
    },
    siblings: new Siblings(network),
    resolve: feedTrajetoResolver(network),
    trajetoNumber: new Map(trajetos.map((t, k) => [t, k])),
    stretchNumber: new Map(whole.map((s, k) => [s, k])),
  };
}

/**
 * What the published pace leaves out because it never changes within one network: the id and the
 * lines of each stretch number, and the aliases. Read by functions/api/ritmo.ts.
 */
export function stretchNames(roads: Roads): string {
  return JSON.stringify({
    v: roads.version,
    trechos: [...roads.stretchNumber.keys()].map((s) => [s.id, [...s.lines].join(' ')]),
    linhas: aliasesOf(roads),
  });
}

/**
 * Per line, the stop pairs whose stretch is not named after them (stops of another line a few
 * metres away, or a second road between the same stops). Null: the line takes both roads.
 */
function aliasesOf(roads: Roads): Record<string, Record<string, string | null>> {
  const out: Record<string, Record<string, string | null>> = {};
  for (const line of roads.network.lines) {
    const ids = new Map<string, string | null>();
    for (const id of line.trajetoIds) {
      for (const s of roads.index.byTrajeto.get(id)!) {
        if (!s.stretch) continue;
        const pair = `${s.fromStop}>${s.toStop}`;
        const known = ids.get(pair);
        ids.set(pair, known === undefined || known === s.stretch.id ? s.stretch.id : null);
      }
    }
    const own = [...ids].filter(([pair, id]) => id !== pair);
    if (own.length) out[line.id] = Object.fromEntries(own);
  }
  return out;
}
