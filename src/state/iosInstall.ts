/**
 * Installing on an iPhone: Safari gives a site no install command, so the app shows the taps for the
 * browser the rider is in. iOS copies only cookies into the installed app, so the favourites ride in
 * one 1-hour cookie (lines and stops only; Casa and Trabalho never leave the device).
 */
import type { Favorites } from './favorites';

export type IosBrowser =
  | { kind: 'safari'; version: number }
  | { kind: 'other' } // Chrome, Firefox, Edge: they install from iOS 16.4
  | { kind: 'in-app' }; // a browser inside another app (Instagram, Facebook…): cannot install

export const isIphone = (ua: string = navigator.userAgent): boolean =>
  /iPhone|iPod/.test(ua) ||
  /iPad/.test(ua) ||
  (ua.includes('Macintosh') && navigator.maxTouchPoints > 1);

/** Safari 26 froze the iOS number at 18, so the browser's Version/N is the reliable one. */
export function iosBrowser(ua: string = navigator.userAgent): IosBrowser {
  if (/CriOS|FxiOS|EdgiOS|OPiOS/.test(ua)) return { kind: 'other' };
  if (/Instagram|FBAN|FBAV|FB_IAB|Line\/|MicroMessenger|Snapchat|Twitter|TikTok/.test(ua))
    return { kind: 'in-app' };
  if (!/Safari\//.test(ua)) return { kind: 'in-app' };
  const m = /Version\/(\d+)/.exec(ua);
  return { kind: 'safari', version: m ? Number(m[1]) : 18 };
}

export const isStandalone = (): boolean =>
  (navigator as { standalone?: boolean }).standalone === true ||
  (typeof matchMedia === 'function' && matchMedia('(display-mode: standalone)').matches);

const COOKIE = 'parada_fav';
const MAX_AGE_S = 3600;

const strings = (v: unknown): string[] =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];

/** Leaves the favourites in a cookie the installed copy will find; returns false when none were saved. */
export function stashFavorites(fav: Favorites): boolean {
  if (!fav.lines.length && !fav.stops.length) return false;
  try {
    const secure = location.protocol === 'https:' ? '; Secure' : '';
    document.cookie = `${COOKIE}=${encodeURIComponent(
      JSON.stringify({ lines: fav.lines, stops: fav.stops }),
    )}; Max-Age=${MAX_AGE_S}; Path=/; SameSite=Lax${secure}`;
    return true;
  } catch {
    return false;
  }
}

/** Reads and deletes the cookie, once. */
export function takeStashedFavorites(): Favorites | null {
  try {
    const hit = document.cookie.split('; ').find((c) => c.startsWith(`${COOKIE}=`));
    if (!hit) return null;
    document.cookie = `${COOKIE}=; Max-Age=0; Path=/; SameSite=Lax`;
    const o: unknown = JSON.parse(decodeURIComponent(hit.slice(COOKIE.length + 1)));
    if (!o || typeof o !== 'object') return null;
    const r = o as Record<string, unknown>;
    const f = { lines: strings(r.lines), stops: strings(r.stops) };
    return f.lines.length || f.stops.length ? f : null;
  } catch {
    return null;
  }
}
