/**
 * What the device sends the server for an alert (docs/avisos.md): the fence, and the text the lock
 * screen shows, which the server never sees. Pure: the form, the open app's watch and the tests read
 * the same functions.
 */
import type { Network } from '../core/types';
import { cercaDaParada, type Cerca } from '../aviso/cerca';
import { hrefFor } from './router';
import type { StopAlert } from './notify';

/** The fence of an alert; `servidor` false: only the open app can run it (`cercaDaParada`). */
export function fenceFor(net: Network, a: StopAlert): { cerca: Cerca; servidor: boolean } | null {
  const t = net.trajetoById.get(a.trajetoId);
  const stop = t?.stops.find((s) => s.stopId === a.stopId);
  return t && stop ? cercaDaParada(a.lineId, t, stop.distM) : null;
}

/** What the service worker shows when the push for this alert arrives. */
export interface SavedText {
  id: string;
  title: string;
  body: string;
  /** The line was not reported: the server says so and the worker uses these. */
  titleProbable: string;
  bodyProbable: string;
  url: string;
}

export function savedText(net: Network, a: StopAlert): SavedText | null {
  const stop = net.stopById.get(a.stopId);
  const t = net.trajetoById.get(a.trajetoId);
  const line = net.lineById.get(a.lineId);
  if (!stop || !t || !line) return null;
  const body = `Linha ${line.numero} para ${t.headsign}.`;
  return {
    id: a.id,
    title: `O ${line.numero} chegou em ${stop.nome}`,
    body,
    titleProbable: `Linha provável: o ${line.numero} chegou em ${stop.nome}`,
    bodyProbable: body,
    url: hrefFor({ view: 'stop', stopId: a.stopId }),
  };
}
