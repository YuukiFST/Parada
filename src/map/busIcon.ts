/**
 * The bus marker: an original city bus seen from above, drawn on a canvas into the map sprite at
 * the device's pixel density. Spec in docs/DESIGN.md ("Bus marker").
 *
 * One image per combination of
 * - key: the colour (`ida`, `volta`, `unico` ink, `none` grey);
 * - shape: `h` a long bus with the windscreen at the front (heading known), or `n` a short
 *   symmetric token with the same glass at both ends, never rotated (heading or direction unknown);
 * - fill: `f` solid, `p` "provável" (hollow, dashed outline), `s` no signal (flat grey, no lamps,
 *   thin dashed ring);
 * - size: full from zoom 12, `-s` below it (no windows or roof boxes, which blur there).
 * VOLTA also has its rear half shaded, which IDA does not, so the two directions differ in
 * greyscale too (colour is never the only cue).
 *
 * Those images point north, so `icon-rotate` = bearing. The open bus has one image of its own
 * (`drawSelected`), larger, drawn already turned so its shadow stays put and its number reads.
 */
import type { DirKey, MapPalette } from './palette';

export type BusShape = 'h' | 'n';
export type BusFill = 'f' | 'p' | 's';
export const BUS_SHAPES: readonly BusShape[] = ['h', 'n'];
export const BUS_FILLS: readonly BusFill[] = ['f', 'p', 's'];

/**
 * Bus length in an ordinary marker image, in logical pixels (`icon-size` 1): 42 px, up from 34 on
 * the owner's ask (2026-12-14) for a bigger bus that reads at a glance outdoors.
 */
const BUS_LEN = 42;
/** Length of the open bus at `icon-size` 1. */
const SEL_LEN = 64;
/** Logical size of the open bus's image: its no-signal ring fits. */
const SEL_BOX = 100;
/** Logical size of the beam's image, centred on the bus. */
const BEAM_BOX = 3 * SEL_LEN + 8;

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

function box(
  g: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number | number[],
  fill: string | CanvasGradient,
): void {
  g.beginPath();
  g.roundRect(x, y, w, h, r);
  g.fillStyle = fill;
  g.fill();
}

interface BodyLook {
  p: MapPalette;
  color: string;
  volta: boolean;
  /** `h` shape: it has a front. */
  long: boolean;
  fill: BusFill;
  small: boolean;
  brake: boolean;
}

/** Centred at the origin, front toward -y; `len` is the long bus's length (the token is shorter). */
function paintBody(g: CanvasRenderingContext2D, len: number, o: BodyLook): void {
  const u = len / 64;
  const w = o.long ? len * 0.33 : len * 0.5;
  const h = o.long ? len : len * 0.5;
  const x = -w / 2;
  const y = -h / 2;
  const r = o.long ? [5.4 * u, 5.4 * u, 3.4 * u, 3.4 * u] : 6 * u;
  const hollow = o.fill === 'p';
  const silent = o.fill === 's';
  const color = silent ? o.p.dir.none : o.color;

  // Mirrors, then the casing that separates the bus from the route line and the street.
  if (o.long && !o.small && !silent) {
    box(g, x - 2.4 * u, y + 4.6 * u, 3 * u, 3.4 * u, 1.2 * u, o.p.text);
    box(g, -x - 0.6 * u, y + 4.6 * u, 3 * u, 3.4 * u, 1.2 * u, o.p.text);
  }
  const casing = Math.max(1.3 * u, 1.2);
  box(g, x - casing, y - casing, w + 2 * casing, h + 2 * casing, 6.4 * u, o.p.casing);
  box(g, x, y, w, h, r, hollow ? o.p.casing : color);

  g.save();
  g.beginPath();
  g.roundRect(x, y, w, h, r);
  g.clip();
  // Rounded sides: the light comes across the roof. A hollow or silent bus stays flat.
  if (o.fill === 'f') {
    const side = g.createLinearGradient(x, 0, -x, 0);
    side.addColorStop(0, 'rgba(0,0,0,.3)');
    side.addColorStop(0.18, 'rgba(0,0,0,0)');
    side.addColorStop(0.38, 'rgba(255,255,255,.28)');
    side.addColorStop(0.65, 'rgba(255,255,255,.04)');
    side.addColorStop(1, 'rgba(0,0,0,.4)');
    g.fillStyle = side;
    g.fillRect(x, y, w, h);
  }
  // VOLTA's mark runs along the length, so it survives where the body is only a few pixels wide.
  if (o.volta) {
    g.globalAlpha = hollow ? 0.4 : 0.5;
    g.fillStyle = hollow ? color : o.p.glass;
    if (o.long) g.fillRect(x, 0, w, h / 2);
    else g.fillRect(x * 0.5, -h * 0.14, w * 0.5, h * 0.28);
    g.globalAlpha = 1;
  }
  const glass = hollow ? color : '#16202f';
  if (o.long && !o.small) {
    g.fillStyle = glass;
    for (let i = 0; i < 6; i++) {
      const wy = y + (13.5 + i * 7.4) * u;
      g.fillRect(x, wy, 2 * u, 6 * u);
      g.fillRect(-x - 2 * u, wy, 2 * u, 6 * u);
    }
  }
  g.restore();

  if (!o.long) {
    box(g, x + 3 * u, y + 3 * u, w - 6 * u, 5 * u, u, glass);
    box(g, x + 3 * u, -y - 8 * u, w - 6 * u, 5 * u, u, glass);
  } else {
    g.beginPath();
    g.moveTo(x + 1.9 * u, y + 10 * u);
    g.quadraticCurveTo(0, y + 7 * u, -x - 1.9 * u, y + 10 * u);
    g.lineTo(-x - 1.5 * u, y + 4.4 * u);
    g.quadraticCurveTo(0, y + 0.6 * u, x + 1.5 * u, y + 4.4 * u);
    g.closePath();
    g.fillStyle = glass;
    g.fill();
    if (!o.small) {
      // Roof: the air-conditioning box at the front and the hatch at the back.
      g.fillStyle = hollow ? color : 'rgba(255,255,255,.72)';
      g.globalAlpha = hollow ? 0.5 : 1;
      g.fillRect(x + 4.4 * u, y + 13 * u, w - 8.8 * u, 7 * u);
      g.fillRect(-2.6 * u, y + h - 12 * u, 5.2 * u, 5.2 * u);
      g.globalAlpha = 1;
    }
    if (!silent && !hollow) {
      box(g, x + 1.3 * u, y + 1.2 * u, 3.4 * u, 2 * u, u, '#fff6d6');
      box(g, -x - 4.7 * u, y + 1.2 * u, 3.4 * u, 2 * u, u, '#fff6d6');
      g.save();
      if (o.brake) {
        g.shadowColor = '#ff2020';
        g.shadowBlur = 9 * u * g.getTransform().a;
      }
      const lamp = o.brake ? '#ff2b2b' : '#8f1616';
      const tall = (o.brake ? 3.6 : 1.8) * u;
      box(g, x + 1.2 * u, h / 2 - tall, 4.4 * u, tall, 0.8 * u, lamp);
      box(g, -x - 5.6 * u, h / 2 - tall, 4.4 * u, tall, 0.8 * u, lamp);
      g.restore();
    }
  }

  if (hollow) {
    g.beginPath();
    g.roundRect(x, y, w, h, r);
    g.setLineDash([4, 3]);
    g.lineWidth = 2.5;
    g.strokeStyle = color;
    g.stroke();
    g.setLineDash([]);
  }
}

/** No signal: a thin, close-set dashed ring, unlike the off-route one (thick, long dashes). */
function silentRing(g: CanvasRenderingContext2D, radius: number, p: MapPalette): void {
  g.beginPath();
  g.arc(0, 0, radius, 0, Math.PI * 2);
  g.setLineDash([2.5, 3]);
  g.lineWidth = 1.5;
  g.strokeStyle = p.text;
  g.stroke();
  g.setLineDash([]);
}

/** Draws one ordinary variant at `pr` device pixels per logical pixel. */
export function drawBus(p: MapPalette, spec: BusIconSpec, pr: number): ImageData {
  const silent = spec.fill === 's';
  // Only a silent bus carries a ring, so only its image pays for the room.
  const wide = silent ? 58 : 27;
  const tall = silent ? 58 : 48;
  const w = Math.round(wide * pr);
  const h = Math.round(tall * pr);
  const g = surface(w, h);
  g.scale(pr, pr);
  g.translate(wide / 2, tall / 2);
  if (silent) silentRing(g, 27, p);
  paintBody(g, BUS_LEN, {
    p,
    color: spec.color,
    volta: spec.dir === 'volta',
    long: spec.shape === 'h',
    fill: spec.fill,
    small: spec.small,
    brake: false,
  });
  return g.getImageData(0, 0, w, h);
}

export interface SelectedBus {
  dir: DirKey;
  shape: BusShape;
  fill: BusFill;
  /** Heading in degrees; 0 for the token. */
  heading: number;
  /** Line number ("~" when inferred, empty with no line), written on the roof. */
  numero: string;
  brake: boolean;
}

/** The open bus, already turned to its heading. Always the same size, for `updateImage`. */
export function drawSelected(p: MapPalette, s: SelectedBus, pr: number): ImageData {
  const size = Math.round(SEL_BOX * pr);
  const g = surface(size, size);
  g.scale(pr, pr);
  g.translate(SEL_BOX / 2, SEL_BOX / 2);
  const long = s.shape === 'h';
  const rad = (s.heading * Math.PI) / 180;
  if (s.fill === 's') silentRing(g, 46, p);
  g.save();
  g.translate(1.6, 3);
  g.rotate(rad);
  g.shadowColor = 'rgba(8,14,28,.5)';
  g.shadowBlur = 7 * pr;
  const w = SEL_LEN * (long ? 0.33 : 0.5);
  const h = long ? SEL_LEN : w;
  box(g, -w / 2, -h / 2, w, h, 5, 'rgba(8,14,28,.4)');
  g.restore();
  g.rotate(rad);
  paintBody(g, SEL_LEN, {
    p,
    color: p.dir[s.dir],
    volta: s.dir === 'volta',
    long,
    fill: s.fill,
    small: false,
    brake: s.brake,
  });
  // The number runs along the roof, turned so it is never upside down.
  if (long) {
    g.translate(0, 4);
    g.rotate(Math.sin(rad) >= -0.01 ? -Math.PI / 2 : Math.PI / 2);
  }
  g.font = `700 ${long ? 12 : 11}px Geist, system-ui, sans-serif`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.lineJoin = 'round';
  g.lineWidth = 3;
  // The casing colour rings the ink, so the number reads on any body, light or dark.
  g.strokeStyle = p.casing;
  g.strokeText(s.numero, 0, 0.5);
  g.fillStyle = p.text;
  g.fillText(s.numero, 0, 0.5);
  return g.getImageData(0, 0, size, size);
}

/** Light ahead of a moving bus, pointing north; its own image so it turns without a redraw. */
export function drawBeam(color: string, pr: number): ImageData {
  const size = Math.round(BEAM_BOX * pr);
  const g = surface(size, size);
  g.scale(pr, pr);
  g.translate(BEAM_BOX / 2, BEAM_BOX / 2);
  const from = -SEL_LEN * 0.45;
  const light = g.createRadialGradient(0, from, 2, 0, from, SEL_LEN * 1.05);
  light.addColorStop(0, color);
  light.addColorStop(1, 'transparent');
  g.fillStyle = light;
  // Stacked cones of growing width give the beam soft edges.
  g.globalAlpha = 0.12;
  for (let spread = 0.14; spread < 0.42; spread += 0.03) {
    g.beginPath();
    g.moveTo(-SEL_LEN * 0.13, from);
    g.lineTo(-SEL_LEN * spread, -SEL_LEN * 1.5);
    g.lineTo(SEL_LEN * spread, -SEL_LEN * 1.5);
    g.lineTo(SEL_LEN * 0.13, from);
    g.fill();
  }
  return g.getImageData(0, 0, size, size);
}

/** Logical size of the off-route ring: it encloses a bus in any rotation. */
const RING_BOX = 64;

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
  g.setLineDash([9, 6]);
  g.lineWidth = 3;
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
