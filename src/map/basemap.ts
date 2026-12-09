/**
 * Mutes the OpenFreeMap style at load: every colour in a layer's paint keeps its lightness and
 * alpha and keeps only a trace of its saturation, so the route, the stops and the buses are the
 * only saturated things on the map; place names read in Portuguese. Pure, so it is tested without
 * MapLibre.
 */

/** Share of the original HSL saturation that survives. */
export const KEEP_SATURATION = 0.12;

type Rgba = [number, number, number, number];

function parseColor(s: string): Rgba | null {
  const t = s.trim().toLowerCase();
  if (t[0] === '#') {
    const h = t.slice(1);
    const full =
      h.length === 3 || h.length === 4
        ? [...h].map((c) => c + c).join('')
        : h.length === 6 || h.length === 8
          ? h
          : null;
    if (!full || !/^[0-9a-f]+$/.test(full)) return null;
    const n = (i: number) => parseInt(full.slice(i, i + 2), 16);
    return [n(0), n(2), n(4), full.length === 8 ? n(6) / 255 : 1];
  }
  const m = /^(rgba?|hsla?)\(([^)]*)\)$/.exec(t);
  if (!m) return null;
  const parts = m[2]!.split(/[\s,/]+/).filter(Boolean);
  if (parts.length < 3) return null;
  const num = (x: string) => parseFloat(x);
  const a = parts[3] !== undefined ? num(parts[3]) * (parts[3].endsWith('%') ? 0.01 : 1) : 1;
  if (m[1]!.startsWith('rgb')) return [num(parts[0]!), num(parts[1]!), num(parts[2]!), a];
  const [r, g, b] = hslToRgb(num(parts[0]!), num(parts[1]!) / 100, num(parts[2]!) / 100);
  return [r, g, b, a];
}

function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  const k = (n: number) => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n: number) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  return [f(0) * 255, f(8) * 255, f(4) * 255];
}

/** The colour with KEEP_SATURATION of its chroma, same perceived lightness; null if not a colour. */
export function muteColor(s: string): string | null {
  const c = parseColor(s);
  if (!c) return null;
  const [r, g, b, a] = c;
  const y = 0.2126 * r + 0.7152 * g + 0.0722 * b; // luma: the grey keeps the perceived lightness
  const mix = (x: number) => Math.round(y + (x - y) * KEEP_SATURATION);
  const alpha = Math.round(a * 1000) / 1000;
  return alpha >= 1
    ? `rgb(${mix(r)},${mix(g)},${mix(b)})`
    : `rgba(${mix(r)},${mix(g)},${mix(b)},${alpha})`;
}

/** Share of white mixed into the roads of the dark map, so streets read under the glass chrome. */
export const ROAD_LIFT = 0.28;

/** The colour moved `amount` of the way to white; null if not a colour. */
export function liftColor(s: string, amount: number): string | null {
  const c = parseColor(s);
  if (!c) return null;
  const up = (x: number) => Math.round(x + (255 - x) * amount);
  const alpha = Math.round(c[3] * 1000) / 1000;
  return alpha >= 1
    ? `rgb(${up(c[0])},${up(c[1])},${up(c[2])})`
    : `rgba(${up(c[0])},${up(c[1])},${up(c[2])},${alpha})`;
}

function muteValue(v: unknown, lift = 0): unknown {
  if (typeof v === 'string') {
    const m = muteColor(v);
    return (m && lift ? liftColor(m, lift) : m) ?? v;
  }
  if (Array.isArray(v)) return v.map((x) => muteValue(x, lift));
  if (v && typeof v === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, x] of Object.entries(v)) out[k] = muteValue(x, lift);
    return out;
  }
  return v;
}

interface StyleLike {
  layers?: { id?: string; paint?: Record<string, unknown>; layout?: Record<string, unknown> }[];
}

const luma = (s: string): number | null => {
  const c = parseColor(s);
  return c ? 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2] : null;
};

/** The first road casing colour in the style: the grey an airport runway is lifted to. */
function casingColor(style: StyleLike): string | null {
  for (const l of style.layers ?? []) {
    const c = l.paint?.['line-color'];
    if (/^highway.*casing$/.test(l.id ?? '') && typeof c === 'string' && luma(c) !== null) return c;
  }
  return null;
}

/** Place names in Portuguese where OpenStreetMap has them, else the local name (never English). */
export const PT_NAME = ['coalesce', ['get', 'name:pt'], ['get', 'name']];

/** True for a text-field that shows a place name (not a road ref or a house number). */
const showsName = (field: unknown): boolean => /\bname/.test(JSON.stringify(field) ?? '');

/**
 * Returns the style with every `*-color` paint property muted, every place-name label in pt-BR
 * and in its own case, and airport areas no darker than a road casing. The input is not modified.
 */
export function muteStyle<S extends StyleLike>(style: S): S {
  const casing = casingColor(style);
  const casingLuma = casing ? luma(casing)! : null;
  const bg = style.layers?.find((l) => l.id === 'background')?.paint?.['background-color'];
  const darkMap = typeof bg === 'string' && (luma(bg) ?? 255) < 60;
  return {
    ...style,
    layers: style.layers?.map((layer) => {
      const named = showsName(layer.layout?.['text-field']);
      if (!layer.paint && !named) return layer;
      const out = { ...layer };
      // Names keep their own case: the dark style shouts them in capitals (r2 audit, F8).
      if (named) out.layout = { ...layer.layout, 'text-field': PT_NAME, 'text-transform': 'none' };
      // An airport never draws darker than a road casing: the dark style paints runways as black
      // bars, the darkest thing on a map that should recede (r2 audit, F8).
      const roadFill = darkMap && /^(highway|road|bridge|tunnel)(?!.*casing)/.test(layer.id ?? '');
      const aeroway = /^aeroway-(?!.*casing)/.test(layer.id ?? '');
      if (layer.paint) {
        const paint: Record<string, unknown> = {};
        for (const [k, v] of Object.entries(layer.paint)) {
          const dark =
            aeroway &&
            casingLuma !== null &&
            typeof v === 'string' &&
            (luma(v) ?? 255) < casingLuma;
          paint[k] = !k.endsWith('-color')
            ? v
            : muteValue(dark ? casing : v, roadFill && k === 'line-color' ? ROAD_LIFT : 0);
        }
        out.paint = paint;
      }
      return out;
    }),
  };
}
