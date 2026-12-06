import { describe, expect, it } from 'vitest';
import {
  clampRubber,
  nearest,
  project,
  releaseVelocity,
  rubberBand,
  sampleVelocity,
  springSettled,
  springStep,
  type SpringState,
} from './sheetPhysics';

describe('sheet physics', () => {
  it('releases with the last sample, or none after the finger rested', () => {
    const v = sampleVelocity(300, 280, 1016, 1000);
    expect(v).toBeCloseTo(1.25);
    expect(releaseVelocity(v, 16)).toBe(v);
    expect(releaseVelocity(v, 150)).toBe(0);
  });

  it('projects a flick with the 0.998 deceleration rate', () => {
    expect(project(100, 0)).toBe(100);
    expect(project(100, 1)).toBeCloseTo(599); // 1 px/ms → 499 px further
    expect(project(100, -0.5)).toBeCloseTo(-149.5);
  });

  it('lands on the snap nearest the projection', () => {
    const snaps = [
      { key: 'peek', at: 236 },
      { key: 'half', at: 498 },
      { key: 'full', at: 704 },
    ];
    expect(nearest(250, snaps)).toBe('peek');
    expect(nearest(project(260, 0.6), snaps)).toBe('half');
    expect(nearest(project(260, 0.9), snaps)).toBe('full'); // a faster flick passes half
    expect(nearest(367, snaps)).toBe('peek'); // tie keeps the earlier snap
    expect(nearest(5000, snaps)).toBe('full');
  });

  it('rubber-bands past the ends and never passes the asymptote', () => {
    expect(rubberBand(0, 700)).toBe(0);
    expect(rubberBand(-5, 700)).toBe(0);
    expect(rubberBand(10, 700)).toBeLessThan(10);
    expect(rubberBand(10_000, 700)).toBeLessThan(700);
    expect(rubberBand(200, 700)).toBeGreaterThan(rubberBand(100, 700));
    expect(clampRubber(50, 0, 100, 700)).toBe(50);
    expect(clampRubber(-40, 0, 100, 700)).toBeCloseTo(-rubberBand(40, 700));
    expect(clampRubber(1100, 0, 100, 700)).toBeCloseTo(100 + rubberBand(1000, 700));
  });

  it('springs to the target with one small overshoot and settles within about 0.6 s', () => {
    let s: SpringState = { x: 300, v: 0 };
    let minX = 0;
    let t = 0;
    while (!springSettled(s) && t < 3000) {
      s = springStep(s, 16);
      minX = Math.min(minX, s.x);
      t += 16;
    }
    expect(springSettled(s)).toBe(true);
    expect(t).toBeLessThan(900);
    expect(minX).toBeLessThan(0); // bounce 0.2: it overshoots…
    expect(minX).toBeGreaterThan(-300 * 0.1); // …by a few percent only
  });

  it('carries release velocity into the spring and is frame-rate independent', () => {
    const fast = springStep({ x: 0, v: -2 }, 16);
    expect(fast.x).toBeLessThan(0);
    const a = springStep({ x: 200, v: 0 }, 32);
    const b = springStep(springStep({ x: 200, v: 0 }, 16), 16);
    expect(a.x).toBeCloseTo(b.x, 5);
  });
});
