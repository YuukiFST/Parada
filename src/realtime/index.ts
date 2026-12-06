import type { FeedHandlers } from '../core/contracts';
import { createFeedWith, type FeedDeps, type SubsetFeed } from './feed';

export { createFeedWith, type FeedDeps, type SubsetFeed } from './feed';
export { type Box, type Subset } from './subset';

function feedUrl(): string {
  const configured: unknown = import.meta.env.VITE_FEED_URL;
  if (typeof configured === 'string' && configured.length > 0) return configured;
  return `${import.meta.env.BASE_URL}api/vehicles`;
}

function browserDeps(): FeedDeps {
  return {
    url: feedUrl(),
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
