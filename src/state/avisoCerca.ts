/**
 * What the device sends the server for an alert (docs/avisos.md): the fence, and the text the lock
 * screen shows, which the server never sees. Pure: the form and the tests read the same functions.
 */
import type { Network } from '../core/types';
import {
  LATENCIA_TIPICA_S,
  VELOCIDADE_PADRAO_MS,
  alvoPorMinutos,
  construirCerca,
  pontoSugerido,
  type Cerca,
} from '../aviso/cerca';
import { hrefFor } from './router';
import type { StopAlert } from './notify';

/** The suggestion for "Por ponto": the stop about this many minutes upstream (staged `aviso_ponto_sugerido_min_antes`). */
export const SUGGESTED_POINT_MIN = 8;

/** The trajeto's stops before `stopId` that a "Por ponto" alert can use, and the suggested one. */
export function upstreamStops(
  net: Network,
  trajetoId: string,
  stopId: string,
): { stops: { stopId: string; nome: string }[]; suggested: string | null } {
  const t = net.trajetoById.get(trajetoId);
  const at = t?.stops.find((s) => s.stopId === stopId);
  if (!t || !at) return { stops: [], suggested: null };
  const before = t.stops.filter((s) => s.distM >= 100 && s.distM <= at.distM - 400);
  const pick = pontoSugerido(t.stops, at.distM, SUGGESTED_POINT_MIN);
  return {
    stops: before.flatMap((s) => {
      const nome = net.stopById.get(s.stopId)?.nome;
      return nome ? [{ stopId: s.stopId, nome }] : [];
    }),
    suggested: pick?.stopId ?? null,
  };
}

/**
 * The fence of an alert; `speedMs` is the speed of the bus coming (the distance it has to go over
 * its ETA), or null for the 18 km/h the engine assumes. Null when the stop is too near the start of
 * the line to be told ahead of it.
 */
export function fenceFor(net: Network, a: StopAlert, speedMs: number | null): Cerca | null {
  const t = net.trajetoById.get(a.trajetoId);
  const stop = t?.stops.find((s) => s.stopId === a.stopId);
  if (!t || !stop) return null;
  const alvo =
    a.trigger === 'ponto'
      ? (t.stops.find((s) => s.stopId === a.triggerStopId && s.distM < stop.distM)?.distM ?? null)
      : alvoPorMinutos(stop.distM, a.leadMin, speedMs ?? VELOCIDADE_PADRAO_MS, LATENCIA_TIPICA_S);
  return alvo === null ? null : construirCerca(a.lineId, t, alvo);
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
  const where = `Ponto ${stop.nome}, linha ${line.numero} para ${t.headsign}.`;
  const passed = a.triggerStopId ? net.stopById.get(a.triggerStopId)?.nome : undefined;
  const body =
    a.trigger === 'ponto' && passed
      ? `Passou em ${passed}. ${where}`
      : `Deve chegar em cerca de ${a.leadMin} min. ${where}`;
  return {
    id: a.id,
    title: `O ${line.numero} está perto do seu ponto`,
    body,
    titleProbable: `Linha provável: o ${line.numero} está perto do seu ponto`,
    bodyProbable: `${body} A linha deste ônibus não foi informada: previsão aproximada.`,
    url: hrefFor({ view: 'stop', stopId: a.stopId }),
  };
}
