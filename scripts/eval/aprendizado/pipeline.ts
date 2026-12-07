/**
 * Recording → observations, one day at a time. A block is a continuous piece of recording; it ends
 * at a recording gap and at local midnight, so each day's result depends only on that day's files.
 */
import { dayTypeOf, type DayType, type DecodedNetwork } from '../../../src/data/codec';
import { TIMETABLE_UTC_OFFSET_MS } from '../../../src/engine/params';
import { detourEvents, deviationsOf, type DetourEvent, type Deviation } from './desvios';
import { readRecordings, type ReadProblems } from './leitura';
import { TrackRecorder, type TrackPoint, type Tracks } from './rastro';
import { BLOCK_GAP_MS } from './regras';
import { RoadMatcher } from './semlinha';
import { analyseTrack, type Crossing, type Run } from './travessias';
import { buildSegments, type SegmentIndex } from './trechos';

const DAY_MS = 24 * 3600 * 1000;
const localDay = (ms: number): number => Math.floor((ms + TIMETABLE_UTC_OFFSET_MS) / DAY_MS);

export interface Block {
  files: string[];
  startMs: number;
  endMs: number;
  /** Seconds the recorder was silent inside the block, and seconds the source published nothing. */
  ourSilenceS: number;
  sourceSilenceS: number;
  crossings: Crossing[];
  noLine: Crossing[];
  deviations: Deviation[];
  /** Buses that left their trajeto for two fixes or more and were not seen back on it. */
  leftForGood: number;
}

export interface Day {
  /** AAAA-MM-DD, local. */
  date: string;
  dayType: DayType;
  /** Local midnight, epoch seconds. */
  midnight: number;
  blocks: Block[];
  events: DetourEvent[];
}

/** Pieces of a track where the feed gave no line at all. */
function withoutLine(track: TrackPoint[]): TrackPoint[][] {
  const pieces: TrackPoint[][] = [];
  let piece: TrackPoint[] | null = null;
  for (const p of track) {
    if (p.fix.lineId !== null || p.fix.trajetoId !== null) piece = null;
    else if (piece) piece.push(p);
    else pieces.push((piece = [p]));
  }
  return pieces;
}

interface OpenBlock {
  files: Set<string>;
  startMs: number;
  endMs: number;
  ourSilenceS: number;
  sourceSilenceS: number;
  recorder: TrackRecorder;
}

class DayBuilder {
  private readonly blocks: Block[] = [];
  private readonly runs: Run[] = [];
  private readonly net: DecodedNetwork;
  private readonly index: SegmentIndex;
  private readonly matcher: RoadMatcher;
  readonly day: number;

  constructor(net: DecodedNetwork, index: SegmentIndex, matcher: RoadMatcher, day: number) {
    this.net = net;
    this.index = index;
    this.matcher = matcher;
    this.day = day;
  }

  addBlock(open: OpenBlock): void {
    const block: Block = {
      files: [...open.files],
      startMs: open.startMs,
      endMs: open.endMs,
      ourSilenceS: open.ourSilenceS,
      sourceSilenceS: open.sourceSilenceS,
      crossings: [],
      noLine: [],
      deviations: [],
      leftForGood: 0,
    };
    const tracks: Tracks = open.recorder.tracks;
    for (const track of tracks.values()) {
      const result = analyseTrack(track, this.index);
      block.crossings.push(...result.crossings);
      block.deviations.push(...deviationsOf(result.runs));
      block.leftForGood += result.leftForGood;
      this.runs.push(...result.runs);
      for (const piece of withoutLine(track)) block.noLine.push(...this.matcher.crossings(piece));
    }
    this.blocks.push(block);
  }

  finish(): Day {
    const startMs = this.day * DAY_MS - TIMETABLE_UTC_OFFSET_MS;
    return {
      date: new Date(this.day * DAY_MS).toISOString().slice(0, 10),
      dayType: dayTypeOf(new Date(startMs + DAY_MS / 2)),
      midnight: startMs / 1000,
      blocks: this.blocks,
      events: detourEvents(
        this.net,
        this.index,
        this.runs,
        this.blocks.flatMap((b) => b.crossings),
        this.blocks.flatMap((b) => b.noLine),
      ),
    };
  }
}

export function* observeDays(
  net: DecodedNetwork,
  paths: string[],
  problems: ReadProblems,
): Generator<Day> {
  const index = buildSegments(net);
  const matcher = new RoadMatcher(net, index);
  let day: DayBuilder | null = null;
  let block: OpenBlock | null = null;
  for (const snapshot of readRecordings(paths, problems)) {
    const today = localDay(snapshot.at);
    if (block && day && (today !== day.day || snapshot.at - block.endMs > BLOCK_GAP_MS)) {
      day.addBlock(block);
      block = null;
    }
    if (day && today !== day.day) {
      yield day.finish();
      day = null;
    }
    day ??= new DayBuilder(net, index, matcher, today);
    for (const s of block ? snapshot.silences : []) {
      if (s.ours) block!.ourSilenceS += (s.to - s.from) / 1000;
      else block!.sourceSilenceS += (s.to - s.from) / 1000;
    }
    block ??= {
      files: new Set(),
      startMs: snapshot.at,
      endMs: snapshot.at,
      ourSilenceS: 0,
      sourceSilenceS: 0,
      recorder: new TrackRecorder(net),
    };
    block.files.add(snapshot.file);
    block.endMs = snapshot.at;
    block.recorder.add(snapshot);
  }
  if (!day) return;
  if (block) day.addBlock(block);
  yield day.finish();
}
