/**
 * A scripted `navigator.geolocation` for the location journeys (e2e/specs/location.spec.ts).
 * It replaces the browser's API in the page before any app code runs: every `watchPosition` (and
 * `getCurrentPosition`) call replays the script from its first step, with each step's delay counted
 * from the previous one, and timestamps set at delivery (`ageMs` makes a cached, older fix).
 * `emit` sends one more step to the open watches on demand. `geoCalls` counts the calls, so a test
 * can prove the permission prompt was never asked for.
 */
import type { Page } from '@playwright/test';

export interface FixStep {
  lat: number;
  lng: number;
  acc: number;
  /** Wait before this step, ms after the previous one (or after the watch call). */
  delayMs?: number;
  /** How old the fix already is when delivered: a cached position. */
  ageMs?: number;
  heading?: number | null;
  speed?: number | null;
}
export interface ErrorStep {
  /** 1 denied, 2 unavailable, 3 timeout: the codes of GeolocationPositionError. */
  error: 1 | 2 | 3;
  delayMs?: number;
}
export type GeoStep = FixStep | ErrorStep;

declare global {
  interface Window {
    __geo: {
      calls: { kind: string; options: PositionOptions | undefined }[];
      emit: (s: GeoStep) => void;
    };
  }
}

export async function scriptGeolocation(page: Page, steps: GeoStep[]): Promise<void> {
  await page.addInitScript((script: GeoStep[]) => {
    type Ok = PositionCallback;
    type Err = PositionErrorCallback | null | undefined;
    const watches = new Map<number, { ok: Ok; err: Err; timers: number[] }>();
    let next = 1;
    const deliver = (ok: Ok, err: Err, s: GeoStep) => {
      if ('error' in s) {
        err?.({
          code: s.error,
          message: ['', 'User denied Geolocation', 'Position unavailable', 'Timeout expired'][
            s.error
          ]!,
          PERMISSION_DENIED: 1,
          POSITION_UNAVAILABLE: 2,
          TIMEOUT: 3,
        } as GeolocationPositionError);
        return;
      }
      const coords = {
        latitude: s.lat,
        longitude: s.lng,
        accuracy: s.acc,
        altitude: null,
        altitudeAccuracy: null,
        heading: s.heading ?? null,
        speed: s.speed ?? null,
      };
      ok({
        coords: { ...coords, toJSON: () => coords },
        timestamp: Date.now() - (s.ageMs ?? 0),
        toJSON: () => ({ coords }),
      } as unknown as GeolocationPosition);
    };
    const play = (ok: Ok, err: Err, timers: number[], once: boolean) => {
      let at = 0;
      for (const s of script) {
        at += s.delayMs ?? 0;
        timers.push(window.setTimeout(() => deliver(ok, err, s), at));
        if (once) break;
      }
    };
    const fake = {
      watchPosition(ok: Ok, err?: Err, options?: PositionOptions): number {
        window.__geo.calls.push({ kind: 'watch', options });
        const id = next++;
        const w = { ok, err, timers: [] as number[] };
        watches.set(id, w);
        play(ok, err, w.timers, false);
        return id;
      },
      clearWatch(id: number): void {
        const w = watches.get(id);
        if (!w) return;
        for (const t of w.timers) clearTimeout(t);
        watches.delete(id);
      },
      getCurrentPosition(ok: Ok, err?: Err, options?: PositionOptions): void {
        window.__geo.calls.push({ kind: 'current', options });
        play(ok, err, [], true);
      },
    };
    window.__geo = {
      calls: [],
      emit: (s) => {
        for (const w of watches.values()) deliver(w.ok, w.err, s);
      },
    };
    Object.defineProperty(navigator, 'geolocation', { value: fake, configurable: true });
  }, steps);
}

/** Sends one step to every open watch, now. */
export async function emit(page: Page, s: GeoStep): Promise<void> {
  await page.evaluate((step) => window.__geo.emit(step), s);
}

export async function geoCalls(page: Page): Promise<{ kind: string; options?: PositionOptions }[]> {
  return page.evaluate(() => window.__geo.calls);
}
