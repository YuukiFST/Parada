/**
 * The real engine and feed, a chunk of its own (`loadRealtime` in ./deps.ts) fetched next to
 * network.json, so the entry carries neither.
 *
 * The feed's browser dependencies are those of src/realtime/index.ts plus one guard on `fetch`:
 * the published Worker has a daily request limit, and over it Cloudflare answers with an error page
 * (HTTP 429, or 5xx when the Worker fails). Then the live feed is unavailable: the guard tells the
 * app (`onUnavailable`), and refuses every live request locally until `UNAVAILABLE_RETRY_MS` has
 * passed since the last real one, so a failing endpoint is asked no faster than once a minute
 * whatever the feed's own backoff. The first answer that is not an error ends it; the feed then
 * resumes its normal cadence. The line memory (`/api/memoria`) goes through the same guard.
 */
import { createEngine } from '../engine';
import { createFeedWith, type FeedDeps } from '../realtime';
import type { FeedOptions, RealtimeDeps } from './deps';

/** While the live endpoint answers 429 or 5xx, at most one real request per this interval. */
export const UNAVAILABLE_RETRY_MS = 60_000;

const unavailableStatus = (status: number): boolean => status === 429 || status >= 500;

/** Same endpoints as src/realtime/index.ts. */
function feedUrl(): string {
  const configured: unknown = import.meta.env.VITE_FEED_URL;
  if (typeof configured === 'string' && configured.length > 0) return configured;
  return `${import.meta.env.BASE_URL}api/vehicles`;
}
const memoryUrl = (feed: string): string | null =>
  /\/api\/vehicles$/.test(feed) ? feed.replace(/vehicles$/, 'memoria') : null;

export function guardFetch(
  fetchFn: FeedDeps['fetch'],
  now: () => number,
  onUnavailable: (unavailable: boolean) => void,
): FeedDeps['fetch'] {
  let down = false;
  let nextTryAt = 0;
  return async (url, init) => {
    if (down && now() < nextTryAt)
      throw new Error('live feed unavailable: waiting before retrying');
    const res = await fetchFn(url, init);
    if (unavailableStatus(res.status)) {
      nextTryAt = now() + UNAVAILABLE_RETRY_MS;
      if (!down) {
        down = true;
        onUnavailable(true);
      }
    } else if (down) {
      down = false;
      onUnavailable(false);
    }
    return res;
  };
}

function browserDeps(options: FeedOptions): FeedDeps {
  const url = feedUrl();
  const now = () => Date.now();
  const raw: FeedDeps['fetch'] = (u, init) => fetch(u, init);
  return {
    url,
    memoryUrl: memoryUrl(url),
    fetch: guardFetch(raw, now, (u) => options.onUnavailable?.(u)),
    now,
    setTimeout: (fn, ms) => setTimeout(fn, ms),
    clearTimeout: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
    random: Math.random,
    isOnline: () => typeof navigator === 'undefined' || navigator.onLine !== false,
    onConnectivity(fn) {
      const on = () => fn(true);
      const off = () => fn(false);
      addEventListener('online', on);
      addEventListener('offline', off);
      return () => {
        removeEventListener('online', on);
        removeEventListener('offline', off);
      };
    },
  };
}

export const realtimeDeps: RealtimeDeps = {
  createFeed: (handlers, options = {}) => createFeedWith(browserDeps(options), handlers),
  createEngine,
};
