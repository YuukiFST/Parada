/**
 * What the device sends the server for an alert (docs/avisos.md): the fence, and the text the lock
 * screen shows, which the server never sees. Pure: the form and the tests read the same functions.
 */
import type { Network, Trajeto, TrajetoStop } from '../core/types';
import { paceBetween, type PaceBody } from '../realtime/ritmo';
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

/**
 * Seconds a bus takes from each stop before `stopId` to it: each stretch between two stops from the
 * collector's measured pace (`pace`), and where nobody drove it lately from the timetable's pace
 * (`secPerM`, seconds per metre).
 */
function secondsTo(
  t: Trajeto,
  at: number,
  pace: PaceBody | null,
  secPerM: number,
): Map<TrajetoStop, number> {
  const out = new Map<TrajetoStop, number>();
  let s = 0;
  for (let i = at - 1; i >= 0; i--) {
    const from = t.stops[i]!;
    const to = t.stops[i + 1]!;
    const measured = pace && paceBetween(pace, t.lineId, from.stopId, to.stopId);
    s += measured ? measured[1] : (to.distM - from.distM) * secPerM;
    out.set(from, s);
  }
  return out;
}

/** The trajeto's stops before `stopId` that a "Por ponto" alert can use, and the suggested one. */
export function upstreamStops(
  net: Network,
  trajetoId: string,
  stopId: string,
  pace: PaceBody | null,
  secPerM: number,
): { stops: { stopId: string; nome: string; min: number }[]; suggested: string | null } {
  const t = net.trajetoById.get(trajetoId);
  const index = t?.stops.findIndex((s) => s.stopId === stopId) ?? -1;
  const at = t?.stops[index];
  if (!t || !at) return { stops: [], suggested: null };
  const seconds = secondsTo(t, index, pace, secPerM);
  const before = t.stops.slice(0, index);
  const pick = pontoSugerido(before, at.distM, SUGGESTED_POINT_MIN, (p) => seconds.get(p)!);
  return {
    stops: before.flatMap((s) => {
      const nome = net.stopById.get(s.stopId)?.nome;
      if (!nome || s.distM < 100 || s.distM > at.distM - 400) return [];
      return [{ stopId: s.stopId, nome, min: Math.max(1, Math.round(seconds.get(s)! / 60)) }];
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
    a.trigger === 'ponto' && passed ? `Passou em ${passed}. ${where}` : `Está a caminho. ${where}`;
  return {
    id: a.id,
    title: `O ${line.numero} está perto do seu ponto`,
    body,
    titleProbable: `Linha provável: o ${line.numero} está perto do seu ponto`,
    bodyProbable: `${body} A linha deste ônibus não foi informada: previsão aproximada.`,
    url: hrefFor({ view: 'stop', stopId: a.stopId }),
  };
}
