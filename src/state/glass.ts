/**
 * "Modo opaco": the glass chrome (blur on the top card, the map buttons and the tab bar) turns off
 * to plain surfaces when the phone is likely to pay for it: little memory or few cores, "Economia de
 * dados", the system's "reduce transparency", or frames measured slow on this phone. The decision
 * is written to `<html data-opaque>`; `src/ui/styles/glass.css` reads it.
 */
import { computed, effect, signal } from '@preact/signals';
import { saverOn } from './saver';

/** A median frame slower than this (about 30 fps) means blur would cost the rider smoothness. */
export const SLOW_FRAME_MS = 34;
const SAMPLE_FRAMES = 24;

type Nav = { deviceMemory?: number; hardwareConcurrency?: number };

/** True for a device with 4 or fewer GB of memory or 4 or fewer cores. */
export function weakDevice(nav: Nav = typeof navigator === 'undefined' ? {} : navigator): boolean {
  const mem = nav.deviceMemory;
  const cores = nav.hardwareConcurrency;
  return (mem !== undefined && mem <= 4) || (cores !== undefined && cores <= 4);
}

const reducedTransparency = signal(false);
const slowFrames = signal(false);
const weak = signal(weakDevice());

export const opaqueMode = computed(
  () => weak.value || saverOn.value || reducedTransparency.value || slowFrames.value,
);

/** Median of frame gaps over the first frames after start, in ms (rAF timestamps). */
function measureFrames(): void {
  const gaps: number[] = [];
  let last = 0;
  const step = (t: number) => {
    if (last) gaps.push(t - last);
    last = t;
    if (gaps.length < SAMPLE_FRAMES) return requestAnimationFrame(step);
    gaps.sort((a, b) => a - b);
    if (gaps[gaps.length >> 1]! > SLOW_FRAME_MS) slowFrames.value = true;
  };
  requestAnimationFrame(step);
}

export function startGlass(): void {
  const mq = matchMedia('(prefers-reduced-transparency: reduce)');
  reducedTransparency.value = mq.matches;
  mq.addEventListener?.('change', () => (reducedTransparency.value = mq.matches));
  effect(() => {
    const root = document.documentElement;
    if (opaqueMode.value) root.dataset.opaque = '';
    else delete root.dataset.opaque;
  });
  // Wait for the first paint to settle before sampling: start-up frames are always slow.
  setTimeout(measureFrames, 1500);
}
