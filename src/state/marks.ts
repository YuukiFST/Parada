/**
 * Performance marks of the load milestones, read by the perf ratchet (.perf/measure/browser.mjs)
 * and visible in any DevTools performance trace. Each is set once per page load.
 *
 *   shell        first frame with the app rendered (panel laid out)
 *   interactive  first panel render with the network loaded (search and views usable)
 *   vehicles     first frame drawn with a non-empty fleet in the map's vehicle source
 */
export const MARK = {
  shell: 'parada:shell-visible',
  interactive: 'parada:panel-interactive',
  vehicles: 'parada:vehicles-drawn',
} as const;

const done = new Set<string>();

export function markOnce(name: (typeof MARK)[keyof typeof MARK]): void {
  if (done.has(name)) return;
  done.add(name);
  try {
    performance.mark(name);
  } catch {
    /* no User Timing (old engines): the marks are diagnostics only */
  }
}
