import type {
  Arrival,
  FeedStatus,
  MatchedPosition,
  Network,
  Trajeto,
  VehicleFix,
  VehicleView,
} from './types';

/** src/data */
export type LoadNetwork = () => Promise<Network>;

/** src/realtime */
export interface FeedHandlers {
  onSnapshot(fixes: VehicleFix[]): void; // full replacement
  onUpsert(fixes: VehicleFix[]): void;
  onRemove(ids: string[]): void;
  onStatus(status: FeedStatus): void;
}
export interface Feed {
  /**
   * Restrict to these lines; empty array = whole fleet. Emits onSnapshot at once with the filtered fleet.
   * The app never calls this: the engine needs the whole fleet for speed learning and line inference,
   * so selection filters only what is displayed.
   */
  setLines(lineIds: string[]): void;
  pause(): void; // tab hidden
  resume(): void;
  close(): void;
  /** Estimated server clock minus device clock, ms (0 until known). Optional: fakes omit it. */
  clockOffsetMs?(): number;
}
export type CreateFeed = (handlers: FeedHandlers) => Feed;

/** src/engine */
export interface Engine {
  ingestSnapshot(fixes: VehicleFix[]): void;
  ingest(fixes: VehicleFix[]): void;
  remove(ids: string[]): void;
  /** Predicted state of every tracked vehicle at nowMs. Cheap enough to call every animation frame. */
  views(nowMs: number): VehicleView[];
  view(vehicleId: string, nowMs: number): VehicleView | null;
  /** Upcoming arrivals at a stop, sorted by etaSec ascending. */
  arrivals(stopId: string, nowMs: number): Arrival[];
}
export type CreateEngine = (network: Network) => Engine;
export type MatchToTrajeto = (
  trajeto: Trajeto,
  fix: VehicleFix,
  previous: MatchedPosition | null,
) => MatchedPosition | null;
