/**
 * The observation file: one `AAAA-MM-DD.ndjson` per local day.
 *
 * Every line stands alone and starts with its kind, so files can be concatenated or appended to:
 * - `["o", segment, stretch, line, direction, bus, enter, run, enterErr, exitErr, dwell, flags]`
 * - `{"k":"bloco"}`: one per piece of continuous recording, before its observations; carries the
 *   date, the day type, local midnight and the discard counts. `enter` counts from that midnight.
 * - `{"k":"desvio"}`: one bus that left its trajeto and came back.
 * - `{"k":"evento"}`: several buses in a row that did so at the same place, with map coordinates.
 *
 * Seconds are whole; errors are the widest the fixes allow. Field by field in
 * docs/aprendizado-observacoes.md.
 */
import type { Network, Trajeto } from '../../../src/core/types';
import type { DetourEvent, Deviation, DeviationReason, EventReading } from './desvios';
import type { Block, Day } from './pipeline';
import { RULES, type Crossing, type Rule } from './travessias';
import { samplePath } from './trechos';

export const FORMAT_VERSION = 1;

/** g: both stops between the same two fixes; c: direction corrected; n: no line. */
export type ObservationRow = [
  kind: 'o',
  segment: string | null,
  stretch: string,
  line: string | null,
  direction: string | null,
  bus: string,
  enter: number,
  run: number,
  enterErr: number,
  exitErr: number,
  dwell: number | null,
  flags: string,
];

export interface BlockLine {
  k: 'bloco';
  v: number;
  dia: string;
  tipo: string;
  meiaNoite: number;
  rede: string;
  arquivos: string[];
  de: string;
  ate: string;
  horas: number;
  /** Seconds without a new update: the recorder's fault, or the source's. */
  silencioNosso: number;
  silencioDaFonte: number;
  validas: number;
  semLinha: number;
  descartes: Record<Rule, number>;
  exemplos: Partial<Record<Rule, string[]>>;
  saiuSemVoltar: number;
}

export interface DeviationLine {
  k: 'desvio';
  linha: string;
  sentido: string;
  trajeto: string;
  carro: string;
  saiu: string;
  voltou: string;
  doPonto: string;
  aoPonto: string;
  pulados: number;
  afastamentoM: number | null;
  motivo: DeviationReason;
}

export interface EventLine {
  k: 'evento';
  linha: string;
  sentido: string;
  trajeto: string;
  destino: string;
  leitura: EventReading;
  doPonto: { id: string; nome: string };
  aoPonto: { id: string; nome: string };
  pulados: { id: string; nome: string }[];
  primeiro: string;
  ultimo: string;
  carros: string[];
  segundos: (number | null)[];
  normaisAntes: number;
  normaisDepois: number;
  outrasLinhas: string[];
  passagensSemLinha: number;
  /** [lng, lat] lines: the registered trajeto between the two stops, and what each bus drove. */
  cadastrado: [number, number][];
  percorrido: [number, number][][];
}

export type FileLine = ObservationRow | BlockLine | DeviationLine | EventLine;

const clock = (day: Day, t: number): string =>
  new Date((t - day.midnight) * 1000).toISOString().slice(11, 19);
const coordinate = (p: { lng: number; lat: number }): [number, number] => [
  Number(p.lng.toFixed(5)),
  Number(p.lat.toFixed(5)),
];
const numberOf = (net: Network, t: Trajeto): string => net.lineById.get(t.lineId)?.numero ?? '';

function observation(net: Network, day: Day, c: Crossing, known: boolean): ObservationRow {
  const { segment } = c;
  return [
    'o',
    known ? segment.id : null,
    segment.stretch!.id,
    known ? numberOf(net, segment.trajeto) : null,
    known ? segment.trajeto.sentido : null,
    c.vehicle,
    Math.round(c.enter - day.midnight),
    Math.round(c.exit - c.enter),
    Math.round(c.enterErr),
    Math.round(c.exitErr),
    c.dwellS,
    `${c.sameGap ? 'g' : ''}${known && c.corrected ? 'c' : ''}${known ? '' : 'n'}`,
  ];
}

function blockLine(net: Network, rede: string, day: Day, block: Block): BlockLine {
  const by = (rule: Rule): Crossing[] => block.crossings.filter((c) => c.rule === rule);
  const example = (c: Crossing): string =>
    `carro ${c.vehicle} linha ${numberOf(net, c.segment.trajeto)} trecho ${c.segment.id} ${clock(day, c.enter)}–${clock(day, c.exit)}`;
  return {
    k: 'bloco',
    v: FORMAT_VERSION,
    dia: day.date,
    tipo: day.dayType,
    meiaNoite: day.midnight,
    rede,
    arquivos: block.files.map((f) => f.replaceAll('\\', '/').split('/').slice(-2).join('/')),
    de: clock(day, block.startMs / 1000),
    ate: clock(day, block.endMs / 1000),
    horas: Number(((block.endMs - block.startMs) / 3_600_000).toFixed(3)),
    silencioNosso: Math.round(block.ourSilenceS),
    silencioDaFonte: Math.round(block.sourceSilenceS),
    validas: block.crossings.filter((c) => c.rule === null).length,
    semLinha: block.noLine.length,
    descartes: Object.fromEntries(RULES.map((r) => [r, by(r).length])) as Record<Rule, number>,
    exemplos: Object.fromEntries(
      RULES.filter((r) => by(r).length).map((r) => [r, by(r).slice(0, 3).map(example)]),
    ),
    saiuSemVoltar: block.leftForGood,
  };
}

function deviationLine(net: Network, day: Day, d: Deviation): DeviationLine {
  const { stops } = d.trajeto;
  const after = stops.findIndex((s) => s.distM >= d.backM);
  return {
    k: 'desvio',
    linha: numberOf(net, d.trajeto),
    sentido: d.trajeto.sentido,
    trajeto: d.trajeto.id,
    carro: d.vehicle,
    saiu: clock(day, d.leftAt),
    voltou: clock(day, d.backAt),
    doPonto: (stops.findLast((s) => s.distM <= d.leftM) ?? stops[0]!).stopId,
    aoPonto: (stops[after] ?? stops.at(-1)!).stopId,
    pulados: stops.filter((s) => s.distM > d.leftM && s.distM < d.backM).length,
    afastamentoM: Number.isFinite(d.maxOffsetM) ? Math.round(d.maxOffsetM) : null,
    motivo: d.reason,
  };
}

function eventLine(net: Network, day: Day, e: DetourEvent): EventLine {
  const { stops } = e.trajeto;
  const stop = (i: number): { id: string; nome: string } => {
    const id = stops[i]!.stopId;
    return { id, nome: net.stopById.get(id)?.nome ?? id };
  };
  return {
    k: 'evento',
    linha: numberOf(net, e.trajeto),
    sentido: e.trajeto.sentido,
    trajeto: e.trajeto.id,
    destino: e.trajeto.headsign,
    leitura: e.reading,
    doPonto: stop(e.fromStop),
    aoPonto: stop(e.toStop),
    pulados: stops.slice(e.fromStop + 1, e.toStop).map((_, i) => stop(e.fromStop + 1 + i)),
    primeiro: clock(day, e.deviations[0]!.leftAt),
    ultimo: clock(day, e.deviations.at(-1)!.backAt),
    carros: e.deviations.map((d) => d.vehicle),
    segundos: e.seconds.map((s) => (s === null ? null : Math.round(s))),
    normaisAntes: e.normalBefore,
    normaisDepois: e.normalAfter,
    outrasLinhas: e.otherLines,
    passagensSemLinha: e.noLinePasses,
    cadastrado: samplePath(e.trajeto, stops[e.fromStop]!.distM, stops[e.toStop]!.distM).map(
      coordinate,
    ),
    percorrido: e.deviations.map((d) => d.path.map((p) => coordinate(p.fix))),
  };
}

export function linesOf(net: Network, rede: string, day: Day): FileLine[] {
  return [
    ...day.blocks.flatMap((block): FileLine[] => [
      blockLine(net, rede, day, block),
      ...block.crossings.filter((c) => c.rule === null).map((c) => observation(net, day, c, true)),
      ...block.noLine.map((c) => observation(net, day, c, false)),
      ...block.deviations.map((d) => deviationLine(net, day, d)),
    ]),
    ...day.events.map((e) => eventLine(net, day, e)),
  ];
}
