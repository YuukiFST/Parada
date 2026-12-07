/**
 * Replays snapshots through the engine as the app does and keeps, per bus, what the engine decided
 * for every new fix: the trajeto, the distance along it, or why there is none.
 */
import type { Network, Trajeto, VehicleFix } from '../../../src/core/types';
import { createEngine } from '../../../src/engine/index';
import { feedTrajetoResolver } from '../../../src/engine/feedTrajeto';
import { FeedHeading } from '../../../src/engine/heading';
import type { SlimVehicle } from '../../../src/realtime/wire';
import type { Snapshot } from './leitura';

export interface TrackPoint {
  /** Fix with a compass heading. */
  fix: VehicleFix;
  /** Fix time, epoch seconds. */
  t: number;
  /** Age (s) when the recording first saw the fix. */
  ageS: number;
  /** Trajeto reported by the feed, when the network has it. */
  reported: Trajeto | null;
  /** The reported trajeto belongs to another public line number than the reported line. */
  foreign: boolean;
  /** Trajeto the engine used (the reported one, or its sibling when the direction was wrong). */
  trajeto: Trajeto | null;
  /** Metres along `trajeto`, or null when the fix is off it (more than the engine's 60 m). */
  distM: number | null;
  offsetM: number | null;
  /** The engine does not know the direction of travel, or the bus moves against the trajeto. */
  uncertain: boolean;
  /** The engine held the fix back as an impossible jump. */
  held: boolean;
  /** Silences in the recording before this fix: two fixes with different counts have one between. */
  silences: number;
}

export type Tracks = Map<string, TrackPoint[]>;

function toFix(v: SlimVehicle, at: number): VehicleFix {
  return {
    id: v.i,
    prefixo: v.l,
    lat: v.a,
    lng: v.o,
    headingDeg: v.b,
    speedKmh: v.s,
    transmittedAt: v.t * 1000,
    receivedAt: at,
    lineId: v.r,
    lineNumber: v.n,
    trajetoId: v.p,
    sentido: v.d === 0 ? 'ida' : v.d === 1 ? 'volta' : null,
    progressPct: null,
    passengers: null,
    etaByStopSec: {},
    ignition: true,
    offRoute: false,
    offline: false,
  };
}

/** One block of continuous recording. */
export class TrackRecorder {
  readonly tracks: Tracks = new Map();
  private readonly net: Network;
  private readonly engine;
  private readonly headings = new FeedHeading();
  private readonly last = new Map<string, VehicleFix>();
  private silences = 0;
  /** The feed names a trajeto by line, direction and headsign; the recorder needs our id. */
  private readonly labelled;

  constructor(net: Network) {
    this.net = net;
    this.engine = createEngine(net);
    this.labelled = feedTrajetoResolver(net);
  }

  add(snapshot: Snapshot): void {
    this.silences += snapshot.silences.length;
    const fixes = snapshot.vehicles.map((v) => this.labelled(toFix(v, snapshot.at)));
    this.engine.ingestSnapshot(fixes);
    for (const fix of fixes) {
      const prev = this.last.get(fix.id);
      if (prev && fix.transmittedAt <= prev.transmittedAt) continue;
      if (prev) this.headings.observe(prev, fix);
      this.last.set(fix.id, fix);
      const point = this.pointOf(fix, snapshot.at);
      const track = this.tracks.get(fix.id);
      if (track) track.push(point);
      else this.tracks.set(fix.id, [point]);
    }
  }

  private pointOf(fix: VehicleFix, at: number): TrackPoint {
    const reported = fix.trajetoId ? (this.net.trajetoById.get(fix.trajetoId) ?? null) : null;
    const numberOf = (lineId: string): string => this.net.lineById.get(lineId)?.numero ?? lineId;
    const view = this.engine.view(fix.id, fix.transmittedAt);
    const held = view !== null && view.fix.transmittedAt !== fix.transmittedAt;
    const used = this.engine.trajetoOf(fix.id)?.trajetoId;
    const match = held ? null : this.engine.fixMatch(fix.id);
    return {
      fix: this.headings.normalise(fix),
      t: fix.transmittedAt / 1000,
      ageS: (at - fix.transmittedAt) / 1000,
      reported,
      foreign:
        reported !== null &&
        fix.lineId !== null &&
        numberOf(reported.lineId) !== numberOf(fix.lineId),
      trajeto: used ? (this.net.trajetoById.get(used) ?? null) : null,
      distM: match?.distM ?? null,
      offsetM: view?.offsetM ?? null,
      uncertain: view?.displayState === 'uncertain',
      held,
      silences: this.silences,
    };
  }
}
