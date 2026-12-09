import type { Network, Sentido, VehicleFix } from '../core/types';
import { patternKey } from '../realtime/wire.ts';

/**
 * The trajeto of a labelled fix, from its line and direction, never from an upstream pattern id.
 *
 * Upstream numbers its patterns again every time it loads a GTFS file: on 2026-12-06 pattern 134
 * went from line 517 to line 711, and of 48 labelled buses only 7 still carried an id that meant
 * the same trajeto in our static data. Line ids, directions and headsigns survive a reload.
 *
 * Where a line has several trajetos in one direction (A02), the headsign the bus reports picks one
 * (`fix.trajetoId` arrives as `patternKey(headsign)`, src/realtime/wire.ts). When that does not
 * settle it either, the fix keeps its line, loses its trajeto, and the engine infers it inside the
 * line.
 *
 * The headsign compared is the letreiro the bus shows, which on some lines names the origin and
 * then differs from `Trajeto.headsign`, the destination shown to riders (`letreiroByTrajeto`,
 * src/data/codec.ts).
 */
export function feedTrajetoResolver(
  network: Network & { letreiroByTrajeto?: ReadonlyMap<string, string> },
): (fix: VehicleFix) => VehicleFix {
  const byLine = new Map<string, { id: string; key: string }[]>();
  for (const t of network.trajetos) {
    const directions: Sentido[] = t.sentido === 'unico' ? ['ida', 'volta', 'unico'] : [t.sentido];
    for (const d of directions) {
      const k = `${t.lineId}|${d}`;
      const row = { id: t.id, key: patternKey(network.letreiroByTrajeto?.get(t.id) ?? t.headsign) };
      const list = byLine.get(k);
      if (list) list.push(row);
      else byLine.set(k, [row]);
    }
  }
  return (fix) => {
    if (!fix.trajetoId) return fix;
    let list = byLine.get(`${fix.lineId ?? ''}|${fix.sentido ?? 'unico'}`) ?? [];
    // A fix resolved before carries our own id: resolving again changes nothing.
    if (list.length > 1)
      list = list.filter((t) => t.id === fix.trajetoId || t.key === fix.trajetoId);
    const id = list.length === 1 ? list[0]!.id : null;
    return id === fix.trajetoId ? fix : { ...fix, trajetoId: id };
  };
}
