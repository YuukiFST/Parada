/**
 * One minute of the feed as stored in `minutos.dados`: columns in JSON, deflate-raw. Each row
 * decodes alone. Only what learning needs is kept: no company, fleet number, speed or trip.
 */
import type { SlimVehicle } from '../src/realtime/wire';

export interface Position {
  /** Vehicle id. */
  id: string;
  /** Line as reported. */
  line: string | null;
  dir: 0 | 1 | null;
  /** `patternKey` of the headsign, when the bus reported a pattern. */
  headsign: string | null;
  lat: number;
  lng: number;
  /** As the feed sends it (its angle convention is the reader's problem, src/engine/heading.ts). */
  bearing: number | null;
  /** The position's own time, epoch seconds. */
  t: number;
}

export interface Minute {
  /** When the answer arrived, epoch seconds. */
  at: number;
  positions: Position[];
}

export const toPosition = (v: SlimVehicle): Position => ({
  id: v.i,
  line: v.r,
  dir: v.d,
  headsign: v.p,
  lat: v.a,
  lng: v.o,
  bearing: v.b,
  t: v.t,
});

interface Columns {
  f: 1;
  at: number;
  i: string[];
  /** Distinct `line|dir|headsign` labels, and the one of each bus. */
  L: [string | null, 0 | 1 | null, string | null][];
  l: number[];
  /** 1e-6 degree. */
  a: number[];
  o: number[];
  b: (number | null)[];
  /** Seconds before `at`. */
  t: number[];
}

const E6 = 1e6;

export function minuteJson({ at, positions }: Minute): string {
  const labels = new Map<string, number>();
  const c: Columns = { f: 1, at, i: [], L: [], l: [], a: [], o: [], b: [], t: [] };
  for (const p of positions) {
    const key = `${p.line}|${p.dir}|${p.headsign}`;
    let label = labels.get(key);
    if (label === undefined) {
      label = c.L.push([p.line, p.dir, p.headsign]) - 1;
      labels.set(key, label);
    }
    c.i.push(p.id);
    c.l.push(label);
    c.a.push(Math.round(p.lat * E6));
    c.o.push(Math.round(p.lng * E6));
    c.b.push(p.bearing);
    c.t.push(at - p.t);
  }
  return JSON.stringify(c);
}

const through = async (
  bytes: Uint8Array<ArrayBuffer>,
  stream: CompressionStream | DecompressionStream,
): Promise<Uint8Array<ArrayBuffer>> =>
  new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer());

export const encodeMinute = (m: Minute): Promise<Uint8Array<ArrayBuffer>> =>
  through(new TextEncoder().encode(minuteJson(m)), new CompressionStream('deflate-raw'));

/** `stored` is what D1 gives back for a BLOB: an array of bytes. */
export async function decodeMinute(stored: ArrayLike<number>): Promise<Minute> {
  const bytes = await through(Uint8Array.from(stored), new DecompressionStream('deflate-raw'));
  const c = JSON.parse(new TextDecoder().decode(bytes)) as Columns;
  return {
    at: c.at,
    positions: c.i.map((id, k) => {
      const [line, dir, headsign] = c.L[c.l[k]!]!;
      return {
        id,
        line,
        dir,
        headsign,
        lat: c.a[k]! / E6,
        lng: c.o[k]! / E6,
        bearing: c.b[k]!,
        t: c.at - c.t[k]!,
      };
    }),
  };
}
