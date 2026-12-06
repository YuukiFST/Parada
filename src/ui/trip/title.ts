import type { Route } from '../../state/router';
import { network } from '../../state/app';
import { resolveNow } from './planner';

/** `document.title` of a trip view: "Como chegar a <destino>", "Linha 205 até <destino>". */
export function tripTitle(r: Route): string | null {
  if (r.view !== 'trip') return null;
  const res = resolveNow(r.to, network.value);
  const name = res?.state === 'ok' ? res.at.name : null;
  if (!name) return 'Como chegar';
  const line = r.option && r.option !== 'a-pe' ? lineOfKey(r.option) : null;
  return line ? `Linha ${line} até ${name}` : `Como chegar a ${name}`;
}

/** Line number of the first ride of an option key (`<trajetoId>~<board>~<alight>+…`). */
function lineOfKey(key: string): string | null {
  const t = network.value?.trajetoById.get(key.split('~')[0] ?? '');
  const l = t && network.value?.lineById.get(t.lineId);
  return l?.numero ?? null;
}
