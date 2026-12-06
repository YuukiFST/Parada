import type { FeedHandlers } from '../core/contracts';
import { createFeedWith, type FeedDeps, type SubsetFeed } from './feed';

export { createFeedWith, type FeedDeps, type SubsetFeed } from './feed';
export { type Box, type Subset } from './subset';

function feedUrl(): string {
  const configured: unknown = import.meta.env.VITE_FEED_URL;
  if (typeof configured === 'string' && configured.length > 0) return configured;
  return `${import.meta.env.BASE_URL}api/vehicles`;
}

/** /api/memoria next to the vehicles endpoint; null for a feed URL of another shape. */
function memoryUrl(feed: string): string | null {
  return /\/api\/vehicles$/.test(feed) ? feed.replace(/vehicles$/, 'memoria') : null;
}

function browserDeps(): FeedDeps {
  return {
    url: feedUrl(),
    memoryUrl: memoryUrl(feedUrl()),
    fetch: (url, init) => fetch(url, init),
    now: () => Date.now(),
    setTimeout: (fn, ms) => setTimeout(fn, ms),
    clearTimeout: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
    random: Math.random,
    isOnline: () => typeof navigator === 'undefined' || navigator.onLine !== false,
    onConnectivity(fn) {
      if (typeof window === 'undefined') return () => undefined;
      const on = () => fn(true);
      const off = () => fn(false);
      window.addEventListener('online', on);
      window.addEventListener('offline', off);
      return () => {
        window.removeEventListener('online', on);
        window.removeEventListener('offline', off);
      };
    },
  };
}

export const createFeed: (handlers: FeedHandlers) => SubsetFeed = (handlers) =>
  createFeedWith(browserDeps(), handlers);
