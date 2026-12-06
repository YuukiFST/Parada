import type { LoadNetwork } from '../core/contracts';
import {
  decodeNetwork,
  decodeSchedules,
  type DecodedNetwork,
  type EncodedNetwork,
  type EncodedSchedules,
  type Schedules,
} from './codec';

export type { DayType, DaySchedule, DecodedNetwork, FeedInfo, Schedules } from './codec';
export { DAY_TYPES, dayTypeOf } from './codec';

/** Content hash of public/data at build time (vite.config.ts); absent under vitest. */
const version: unknown = import.meta.env.VITE_DATA_VERSION;
const versioned = typeof version === 'string' && version !== '';

function dataUrl(file: string): string {
  return `${import.meta.env.BASE_URL}data/${file}${versioned ? `?v=${String(version)}` : ''}`;
}

async function fetchJson<T>(file: string): Promise<T> {
  // Versioned: the service worker keeps it until a deploy changes the data (vite.config.ts), and
  // the browser cache may answer too. Unversioned: no-cache, revalidate with the server (cheap 304)
  // so a rebuilt network is never stale.
  const res = await fetch(dataUrl(file), versioned ? {} : { cache: 'no-cache' });
  if (!res.ok) throw new Error(`GET data/${file}: HTTP ${res.status}`);
  return (await res.json()) as T;
}

/** Share one in-flight load between concurrent callers; forget it on failure so a retry refetches. */
function memo<T>(load: () => Promise<T>): () => Promise<T> {
  let pending: Promise<T> | null = null;
  return () => {
    if (!pending) {
      pending = load();
      pending.catch(() => {
        pending = null;
      });
    }
    return pending;
  };
}

/** Static network (lines, trajetos with shapes, stops). Resolves to the contract `Network` plus feed metadata. */
export const loadNetwork: LoadNetwork & (() => Promise<DecodedNetwork>) = memo(async () =>
  decodeNetwork(await fetchJson<EncodedNetwork>('network.json')),
);

/** Planned departures per trajeto for util / sábado / domingo. Load only when a view needs it. */
export const loadSchedules: () => Promise<Schedules> = memo(async () =>
  decodeSchedules(await fetchJson<EncodedSchedules>('schedules.json')),
);
