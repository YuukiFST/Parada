import { describe, expect, it } from 'vitest';
import {
  ageAgo,
  formatAge,
  formatDistance,
  formatEta,
  formatPassengers,
  formatSpeed,
  formatTripMin,
  NBSP,
} from './format';

describe('formatEta', () => {
  it('reads "agora" under one minute, including negative and zero', () => {
    expect(formatEta(0).value).toBe('agora');
    expect(formatEta(59.9).value).toBe('agora');
    expect(formatEta(-5).value).toBe('agora');
  });
  it('floors to whole minutes', () => {
    expect(formatEta(60)).toMatchObject({ value: '1', unit: 'min', label: `em 1${NBSP}minuto` });
    expect(formatEta(119)).toMatchObject({ value: '1', unit: 'min' });
    expect(formatEta(600)).toMatchObject({ value: '10', label: `em 10${NBSP}minutos` });
  });
  it('switches to hours from 60 minutes', () => {
    expect(formatEta(3600).value).toBe('1h00');
    expect(formatEta(3900)).toMatchObject({ value: '1h05', unit: '' });
    expect(formatEta(3900).label).toBe(`em 1${NBSP}hora e 5${NBSP}minutos`);
    expect(formatEta(3600).label).toBe(`em 1${NBSP}hora`); // no "e 0 minutos"
    expect(formatEta(7260).label).toBe(`em 2${NBSP}horas e 1${NBSP}minuto`);
  });
  it('handles non-finite input', () => {
    expect(formatEta(Number.NaN).value).toBe('—');
    expect(formatEta(Infinity).value).toBe('—');
  });
});

describe('formatAge / formatDistance / formatPassengers', () => {
  it('formats ages', () => {
    expect(formatAge(2)).toBe('agora');
    expect(formatAge(12.7)).toBe(`12${NBSP}s`);
    expect(formatAge(185)).toBe(`3${NBSP}min`);
    expect(formatAge(7300)).toBe(`2${NBSP}h`);
  });
  it('formats distances in pt-BR', () => {
    expect(formatDistance(4)).toBe(`10${NBSP}m`);
    expect(formatDistance(347)).toBe(`350${NBSP}m`);
    expect(formatDistance(1234)).toBe(`1,2${NBSP}km`);
  });
  it('omits unknown occupancy', () => {
    expect(formatPassengers(null)).toBeNull();
    expect(formatPassengers(23)).toBe(`23${NBSP}a bordo`);
  });
});

describe('ageAgo / formatSpeed', () => {
  it('phrases ages for riders', () => {
    expect(ageAgo(2)).toBe('agora');
    expect(ageAgo(45)).toBe(`há${NBSP}45${NBSP}s`);
    expect(ageAgo(130)).toBe(`há${NBSP}2${NBSP}min`);
  });
  it('treats a missing speed as unknown, not zero', () => {
    expect(formatSpeed(null)).toBeNull();
    expect(formatSpeed(0)).toBe(`0${NBSP}km/h`);
    expect(formatSpeed(17.4)).toBe(`17${NBSP}km/h`);
  });
});

describe('formatTripMin / thousands', () => {
  it('keeps the number with its unit and groups thousands the pt-BR way', () => {
    expect(formatTripMin(48)).toBe(`~48${NBSP}min de viagem`);
    expect(formatDistance(12_345)).toBe(`12,3${NBSP}km`);
    expect(formatPassengers(1200)).toBe(`1.200${NBSP}a bordo`);
  });
});
