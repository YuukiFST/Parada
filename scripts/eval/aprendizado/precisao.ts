/**
 * How right the line-unknown matching is: buses whose line is known are matched with the line
 * hidden, and each stretch found is looked up in what the known line gives for the same bus and time.
 */
import type { DecodedNetwork } from '../../../src/data/codec';
import { readRecordings } from './leitura';
import { observeDays } from './pipeline';
import { TrackRecorder } from './rastro';
import { RoadMatcher } from './semlinha';
import { analyseTrack, type Run } from './travessias';
import { buildSegments } from './trechos';

/** The two matchings time the same passage when they differ by less than half a report period. */
const SAME_PASSAGE_S = 15;

export interface HiddenLineScore {
  /** Stretches found with the line hidden, where the known line can be checked. */
  checked: number;
  right: number;
  /** Found while the known line gives no clean track (off its trajeto, label starting or ending). */
  unchecked: number;
  /** Valid crossings of the same buses with the line known. */
  withLine: number;
  wrong: string[];
}

/** fixtures/live/2026-12-05-noite/labels.json (scripts/eval/labels.ts). */
export interface OperatorLabels {
  /** Epoch ms of each labelled instant. */
  snaps: number[];
  /** Fleet number → [line, direction, trip start, indexes into `snaps`]. */
  buses: Record<string, [string, string, number, number[]][]>;
}

/** A label covers a crossing when the operator confirmed it this close to the crossing's middle. */
const LABEL_NEAR_MS = 30_000;

/** Buses the feed gives no line: is each stretch found on the line the operator had them on? */
export function scoreAgainstLabels(
  net: DecodedNetwork,
  file: string,
  labels: OperatorLabels,
): Pick<HiddenLineScore, 'checked' | 'right' | 'unchecked' | 'wrong'> {
  const score = { checked: 0, right: 0, unchecked: 0, wrong: [] as string[] };
  for (const day of observeDays(net, [file], { unreadableLines: 0 })) {
    for (const c of day.blocks.flatMap((b) => b.noLine)) {
      const middle = ((c.enter + c.exit) / 2) * 1000;
      const trip = labels.buses[c.vehicle]?.find(([, , , seen]) =>
        seen.some((i) => Math.abs(labels.snaps[i]! - middle) < LABEL_NEAR_MS),
      );
      if (!trip) {
        score.unchecked++;
        continue;
      }
      score.checked++;
      if (c.segment.stretch!.lines.has(trip[0])) score.right++;
      else score.wrong.push(`carro ${c.vehicle} linha ${trip[0]} trecho ${c.segment.stretch!.id}`);
    }
  }
  return score;
}

function cleanBetween(run: Run, from: number, to: number): boolean {
  const i = run.points.findLastIndex((x) => x.p.t <= from);
  const j = run.points.findIndex((x) => x.p.t >= to);
  return i >= 0 && j >= 0 && run.steps.slice(i, j).every((s) => s.rules.size === 0);
}

export function scoreHiddenLine(net: DecodedNetwork, file: string): HiddenLineScore {
  const index = buildSegments(net);
  const matcher = new RoadMatcher(net, index);
  const recorder = new TrackRecorder(net);
  for (const s of readRecordings([file], { unreadableLines: 0 })) recorder.add(s);
  const score: HiddenLineScore = { checked: 0, right: 0, unchecked: 0, withLine: 0, wrong: [] };
  for (const track of recorder.tracks.values()) {
    const known = analyseTrack(track, index);
    if (known.runs.length === 0) continue;
    score.withLine += known.crossings.filter((c) => c.rule === null).length;
    for (const c of matcher.crossings(track)) {
      if (!known.runs.some((r) => cleanBetween(r, c.enter, c.exit))) {
        score.unchecked++;
        continue;
      }
      score.checked++;
      const right = known.crossings.some(
        (k) =>
          k.segment.stretch === c.segment.stretch &&
          Math.abs(k.enter - c.enter) < SAME_PASSAGE_S &&
          Math.abs(k.exit - c.exit) < SAME_PASSAGE_S,
      );
      if (right) score.right++;
      else score.wrong.push(`carro ${c.vehicle} trecho ${c.segment.stretch!.id}`);
    }
  }
  return score;
}
