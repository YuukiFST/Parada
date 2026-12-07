/**
 * A point typed or pasted into the endpoint chooser: "lat, lng" or a maps link that carries its
 * coordinates. Read on the device only: the link is never opened, and the text never reaches the
 * URL (it may be the rider's home).
 */
import type { LatLng } from '../../plan';

const N = String.raw`(-?\d{1,3}(?:\.\d+)?)`;
const PAIR = new RegExp(String.raw`^\s*\(?${N}\s*[,;\s]\s*${N}\)?\s*$`);
/**
 * In links, most exact first: the place's own pin, a route's last waypoint (longitude first), an
 * explicit query, and last the `@` of the map's centre, which may not be the place itself.
 */
const IN_LINK: { re: RegExp; lngFirst?: boolean }[] = [
  { re: new RegExp(`!3d${N}!4d${N}`, 'g') },
  { re: new RegExp(`!1d${N}!2d${N}`, 'g'), lngFirst: true },
  {
    re: new RegExp(
      String.raw`[?&](?:q|ll|query|destination|daddr)=(?:loc:)?${N},[\s+]*${N}(?![\d.])`,
      'g',
    ),
  },
  { re: new RegExp(`@${N},${N}`, 'g') },
];

/** A link, or the start of a coordinate: text kept in the field and out of the URL. */
export const isPointText = (text: string): boolean =>
  /^\s*\(?(?:-\d|\d{1,3}\.\d{2}|https?:|www\.|maps\.|goo\.gl)/i.test(text);

export const isLink = (text: string): boolean => /^\s*(?:https?:|www\.|maps\.|goo\.gl)/i.test(text);

const valid = (lat: number, lng: number): LatLng | null =>
  Math.abs(lat) <= 90 && Math.abs(lng) <= 180 ? { lat, lng } : null;

export function parsePoint(text: string): LatLng | null {
  const pair = PAIR.exec(text);
  if (pair) return valid(Number(pair[1]), Number(pair[2]));
  if (!isLink(text)) return null;
  let link = text;
  try {
    link = decodeURIComponent(text);
  } catch {
    /* a stray "%": read it as it came */
  }
  for (const { re, lngFirst } of IN_LINK) {
    const m = [...link.matchAll(re)].at(-1);
    const at = m && valid(Number(m[lngFirst ? 2 : 1]), Number(m[lngFirst ? 1 : 2]));
    if (at) return at;
  }
  return null;
}
