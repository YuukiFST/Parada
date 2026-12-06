/**
 * The bus marker: a top-down city bus drawn from SVG path data (Path2D) into the map sprite at the
 * device's pixel density, front pointing north so `icon-rotate` = bearing. Spec in docs/DESIGN.md
 * ("Bus marker").
 *
 * One image per combination of
 * - key: the colour (`ida`, `volta`, `unico` ink, `none` grey);
 * - shape: `h` a long bus with a flat windscreen at the front (heading known), or `n` a short
 *   symmetric token with the same glass at both ends, never rotated (heading or direction unknown);
 * - fill: `f` solid, `p` "provável" (hollow, dashed outline), `s` stale (hollow, solid outline);
 * - size: full from zoom 12, `-s` below it (no roof hatches, which blur into the body there).
 * VOLTA also has its rear half shaded, which IDA does not, so the two directions differ in
 * greyscale too (colour is never the only cue).
 */
import type { MapPalette } from './palette';
import type { DirKey } from './palette';

export type BusShape = 'h' | 'n';
export type BusFill = 'f' | 'p' | 's';
export const BUS_SHAPES: readonly BusShape[] = ['h', 'n'];
export const BUS_FILLS: readonly BusFill[] = ['f', 'p', 's'];

/** Logical height of the drawing (MapLibre scales it with `icon-size`); the bus is 42 long in it. */
export const BUS_BOX = 48;
/** Logical width: the 12-wide body plus its casing, or the 18-wide token plus its casing. */
const BOX_W = 24;
/** The paths below are written in a 48 × 48 frame centred on x = 24. */
const SHIFT_X = (BUS_BOX - BOX_W) / 2;

// Long bus, 12 × 42 (about a city bus's 1:3.5 from above), boxy r = 2.5 corners.
const BODY =
  'M20.5 3h7a2.5 2.5 0 0 1 2.5 2.5v37a2.5 2.5 0 0 1-2.5 2.5h-7a2.5 2.5 0 0 1-2.5-2.5v-37a2.5 2.5 0 0 1 2.5-2.5z';
const WINDSCREEN = 'M19 4.5h10v5H19z';
const HATCHES = 'M21 16h6v5h-6zM21 25h6v5h-6zM21 34h6v5h-6z';
// VOLTA: the rear 19 of the 42 (clipped to the body).
const VOLTA_REAR = 'M15 26.5h18v21H15z';
// Token, 18 × 18 r = 3: same band at both ends, no long axis, so it claims no direction.
const TOKEN = 'M18 15h12a3 3 0 0 1 3 3v12a3 3 0 0 1-3 3H18a3 3 0 0 1-3-3V18a3 3 0 0 1 3-3z';
const TOKEN_BANDS = 'M16.5 16.5h15v3.5h-15zM16.5 28h15v3.5h-15z';
const TOKEN_MARK = 'M19 21.5h10v5H19z';

const ids = new Map<string, string>();
/** Image id of a variant; `-s` is appended in the layer expression below zoom 12. Interned. */
export function busIconId(dir: DirKey, shape: BusShape, fill: BusFill): string {
  const k = dir + shape + fill;
  let id = ids.get(k);
  if (id === undefined) ids.set(k, (id = `parada-bus-${dir}-${shape}-${fill}`));
  return id;
}

export interface BusIconSpec {
  color: string;
  dir: DirKey;
  shape: BusShape;
  fill: BusFill;
  small: boolean;
}

let canvas: HTMLCanvasElement | null = null;
function surface(w: number, h: number): CanvasRenderingContext2D {
  canvas ??= document.createElement('canvas');
  canvas.width = w; // resizing also clears and resets the context state
  canvas.height = h;
  return canvas.getContext('2d', { willReadFrequently: true })!;
}

/** Draws one variant at `pr` device pixels per logical pixel. */
export function drawBus(p: MapPalette, spec: BusIconSpec, pr: number): ImageData {
  const w = Math.round(BOX_W * pr);
  const h = Math.round(BUS_BOX * pr);
  const g = surface(w, h);
  g.scale(pr, pr);
  g.translate(-SHIFT_X, 0);
  const long = spec.shape === 'h';
  const body = new Path2D(long ? BODY : TOKEN);
  const hollow = spec.fill !== 'f';

  // Casing: separates the bus from the route line and the street under it.
  g.lineJoin = 'round';
  g.strokeStyle = p.casing;
  g.lineWidth = 5;
  g.stroke(body);
  g.fillStyle = hollow ? p.casing : spec.color;
  g.fill(body);

  // VOLTA's mark: the rear half of the body shaded (solid) or tinted (hollow). Drawn along the
  // bus's length, so it survives at zoom 10 where the body is 5 px wide and any lengthwise stripe
  // blurs into the body or reads as a hollow (stale) bus.
  if (spec.dir === 'volta') {
    g.save();
    g.clip(body);
    // Shaded toward the map glass: lighter on light maps, darker on dark ones, so the two halves
    // stay apart in greyscale on either.
    g.fillStyle = hollow ? spec.color : p.glass;
    g.globalAlpha = hollow ? 0.45 : 0.5;
    g.fill(new Path2D(long ? VOLTA_REAR : TOKEN_MARK));
    g.restore();
  }

  // Glass: map glass on a solid body, the direction colour inside a hollow one.
  g.fillStyle = hollow ? spec.color : p.glass;
  g.globalAlpha = hollow ? 0.85 : 0.92;
  g.fill(new Path2D(long ? WINDSCREEN : TOKEN_BANDS));
  if (long && !spec.small) {
    g.globalAlpha = hollow ? 0.45 : 0.3;
    g.fill(new Path2D(HATCHES));
  }
  g.globalAlpha = 1;

  if (hollow) {
    g.setLineDash(spec.fill === 'p' ? [4, 3] : []);
    g.lineWidth = 2.5;
    g.strokeStyle = spec.color;
    g.stroke(body);
    g.setLineDash([]);
  }
  return g.getImageData(0, 0, w, h);
}

/** Logical size of the off-route ring: it encloses a bus in any rotation. */
export const RING_BOX = 52;

/** Dashed ring drawn under a bus reported away from its trajeto. */
export function drawRing(p: MapPalette, pr: number): ImageData {
  const size = Math.round(RING_BOX * pr);
  const g = surface(size, size);
  g.scale(pr, pr);
  const c = RING_BOX / 2;
  g.beginPath();
  g.arc(c, c, c - 3, 0, Math.PI * 2);
  g.lineWidth = 5;
  g.strokeStyle = p.casing;
  g.stroke();
  g.setLineDash([5, 4]);
  g.lineWidth = 2.5;
  g.strokeStyle = p.text;
  g.stroke();
  return g.getImageData(0, 0, size, size);
}

/** White chevron for the direction arrows along a route line; points along +x (line direction). */
export function drawChevron(color: string, pr: number): ImageData {
  const box = 14;
  const size = Math.round(box * pr);
  const g = surface(size, size);
  g.scale(pr, pr);
  g.strokeStyle = color;
  g.lineWidth = 2.4;
  g.lineCap = 'round';
  g.lineJoin = 'round';
  g.stroke(new Path2D('M5 3.5L9.5 7L5 10.5'));
  return g.getImageData(0, 0, size, size);
}
