import { describe, expect, it } from 'vitest';
import { bearingDeg, haversineM, normalizeText } from './geo';

describe('haversineM', () => {
  it('is zero for identical points', () => {
    expect(haversineM(-15.6, -56.1, -15.6, -56.1)).toBe(0);
  });

  it('measures one degree of latitude as ~111.2 km', () => {
    expect(haversineM(0, 0, 1, 0)).toBeCloseTo(111_195, -1);
  });

  it('agrees with a flat-earth approximation over a short Cuiabá hop', () => {
    // ~0.0075° lat, ~0.0239° lng at -15.6°: equirectangular gives ~2692 m.
    expect(haversineM(-15.5961, -56.0967, -15.6036, -56.1206)).toBeCloseTo(2692, -1);
  });

  it('is symmetric', () => {
    expect(haversineM(-15.6, -56.1, -15.7, -56.0)).toBeCloseTo(
      haversineM(-15.7, -56.0, -15.6, -56.1),
      6,
    );
  });
});

describe('bearingDeg', () => {
  it.each([
    [0, 0, 1, 0, 0],
    [0, 0, 0, 1, 90],
    [0, 0, -1, 0, 180],
    [0, 0, 0, -1, 270],
  ])('(%f,%f)->(%f,%f) = %f', (aLat, aLng, bLat, bLng, expected) => {
    expect(bearingDeg(aLat, aLng, bLat, bLng)).toBeCloseTo(expected, 6);
  });

  it('stays within [0, 360)', () => {
    const b = bearingDeg(-15.6, -56.1, -15.59, -56.11);
    expect(b).toBeGreaterThanOrEqual(0);
    expect(b).toBeLessThan(360);
    expect(b).toBeGreaterThan(270);
  });
});

describe('normalizeText', () => {
  it('strips diacritics and lowercases', () => {
    expect(normalizeText('Várzea Grande')).toBe('varzea grande');
    expect(normalizeText('BAÚ Ação Coxipó')).toBe('bau acao coxipo');
  });

  it('collapses and trims whitespace', () => {
    expect(normalizeText('  Av.   Fernando\tCorrêa \n ')).toBe('av. fernando correa');
  });

  it('handles precomposed and decomposed input identically', () => {
    expect(normalizeText('Cuiab\u00e1')).toBe(normalizeText('Cuiaba\u0301'));
  });
});
