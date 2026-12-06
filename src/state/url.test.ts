import { describe, expect, it } from 'vitest';
import type { Line } from '../core/types';
import { decodeUrl, encodeUrl, pickDevParams, resolveLineKey, type UrlRoute } from './url';

describe('URL state', () => {
  it('round-trips every route', () => {
    const routes: UrlRoute[] = [
      { kind: 'none' },
      { kind: 'line', key: '40697' },
      { kind: 'line', key: '40697', trajetoId: '56' },
      { kind: 'stop', stopId: '5012' },
      { kind: 'vehicle', vehicleId: 'v 1/2&x' },
      { kind: 'search', q: '' },
      { kind: 'search', q: 'Praça & 7/8 ção' },
      { kind: 'tab', tab: 'perto' },
      { kind: 'tab', tab: 'favoritos' },
    ];
    for (const r of routes) expect(decodeUrl(encodeUrl(r))).toEqual(r);
  });
  it('encodes to the documented params', () => {
    expect(encodeUrl({ kind: 'line', key: '40746' })).toBe('?linha=40746');
    expect(encodeUrl({ kind: 'line', key: '40746', trajetoId: '165' })).toBe(
      '?linha=40746&sentido=165',
    );
    expect(encodeUrl({ kind: 'stop', stopId: '42' })).toBe('?ponto=42');
    expect(encodeUrl({ kind: 'vehicle', vehicleId: 'a1' })).toBe('?veiculo=a1');
    expect(encodeUrl({ kind: 'none' })).toBe('');
    expect(encodeUrl({ kind: 'search', q: '407' })).toBe('?busca=407');
    expect(encodeUrl({ kind: 'search', q: '' })).toBe('?busca=');
    expect(encodeUrl({ kind: 'tab', tab: 'perto' })).toBe('?aba=perto');
    expect(encodeUrl({ kind: 'tab', tab: 'favoritos' })).toBe('?aba=favoritos');
  });
  it('reads busca and aba below the view params, and ignores unknown tabs', () => {
    expect(decodeUrl('?busca=609B&aba=perto')).toEqual({ kind: 'search', q: '609B' });
    expect(decodeUrl('?ponto=9&busca=x')).toEqual({ kind: 'stop', stopId: '9' });
    expect(decodeUrl('?aba=inicio')).toEqual({ kind: 'none' });
    expect(decodeUrl(encodeUrl({ kind: 'tab', tab: 'perto' }, 'fake=1'))).toEqual({
      kind: 'tab',
      tab: 'perto',
    });
  });
  it('keeps the dev params across navigation, after the view params', () => {
    const keep = pickDevParams('?linha=1&fake=1&x=2&frota=450');
    expect(keep).toBe('fake=1&frota=450');
    expect(encodeUrl({ kind: 'stop', stopId: '42' }, keep)).toBe('?ponto=42&fake=1&frota=450');
    expect(encodeUrl({ kind: 'none' }, keep)).toBe('?fake=1&frota=450');
    expect(decodeUrl(encodeUrl({ kind: 'line', key: '9', trajetoId: 'V' }, keep))).toEqual({
      kind: 'line',
      key: '9',
      trajetoId: 'V',
    });
    expect(pickDevParams('?linha=1')).toBe('');
  });
  it('prefers the most specific param and ignores blanks', () => {
    expect(decodeUrl('?linha=101&ponto=9')).toEqual({ kind: 'stop', stopId: '9' });
    expect(decodeUrl('?linha=101&veiculo=x&ponto=9')).toEqual({ kind: 'vehicle', vehicleId: 'x' });
    expect(decodeUrl('?linha=%20%20')).toEqual({ kind: 'none' });
    expect(decodeUrl('')).toEqual({ kind: 'none' });
    expect(decodeUrl('?foo=1')).toEqual({ kind: 'none' });
  });
});

describe('resolveLineKey', () => {
  const lines: Line[] = [
    { id: '40697', numero: '007', nome: 'A', trajetoIds: [] },
    { id: '40746', numero: '409', nome: 'PRAEIRO / CENTRO', trajetoIds: [] },
    { id: '40747', numero: '409', nome: 'PRAEIRO / CENTRO', trajetoIds: [] },
    { id: '24690', numero: 'A07', nome: 'B', trajetoIds: [] },
  ];
  const byId = new Map(lines.map((l) => [l.id, l]));
  it('resolves a route id', () => {
    expect(resolveLineKey('40747', byId, lines)).toEqual({ kind: 'line', lineId: '40747' });
  });
  it('resolves a unique number from an old link, case-insensitively', () => {
    expect(resolveLineKey('007', byId, lines)).toEqual({ kind: 'line', lineId: '40697' });
    expect(resolveLineKey('a07', byId, lines)).toEqual({ kind: 'line', lineId: '24690' });
  });
  it('flags a duplicated number as ambiguous', () => {
    expect(resolveLineKey('409', byId, lines)).toEqual({ kind: 'ambiguous', numero: '409' });
  });
  it('reports unknown keys', () => {
    expect(resolveLineKey('999', byId, lines)).toEqual({ kind: 'unknown' });
  });
});

describe('URL state of "Como chegar"', () => {
  it('round-trips trip, chooser and destination-carrying routes', () => {
    const routes: UrlRoute[] = [
      { kind: 'trip', to: { kind: 'lugar', id: 'w123456' } },
      { kind: 'trip', to: { kind: 'ponto', id: '5007' }, from: { kind: 'ponto', id: '5012' } },
      { kind: 'trip', to: { kind: 'casa' }, option: '56~5001~5007+71~5007~5020', walkM: 1500 },
      { kind: 'trip', to: { kind: 'mapa', lat: -15.60123, lng: -56.09876 }, option: 'a-pe' },
      { kind: 'trip', to: { kind: 'trabalho' }, from: { kind: 'casa' } },
      { kind: 'choose', end: 'de', q: 'shopping', to: { kind: 'lugar', id: 'n9' } },
      { kind: 'choose', end: 'casa', q: '' },
      { kind: 'stop', stopId: '5012', to: { kind: 'lugar', id: 'w1' } },
      { kind: 'tab', tab: 'perto', to: { kind: 'ponto', id: '5007' } },
    ];
    for (const r of routes) expect(decodeUrl(encodeUrl(r))).toEqual(r);
  });
  it('writes para, de, opcao and caminhada as documented', () => {
    expect(
      encodeUrl({
        kind: 'trip',
        to: { kind: 'lugar', id: 'w1' },
        from: { kind: 'ponto', id: '5012' },
        option: '56~5001~5007',
        walkM: 1500,
      }),
    ).toBe('?para=lugar%3Aw1&de=ponto%3A5012&opcao=56%7E5001%7E5007&caminhada=1500');
  });
  it('never writes the rider location or saved places as coordinates', () => {
    const aqui = encodeUrl({ kind: 'trip', to: { kind: 'casa' }, from: { kind: 'aqui' } });
    expect(aqui).toBe('?para=casa');
    expect(encodeUrl({ kind: 'trip', to: { kind: 'trabalho' } })).toBe('?para=trabalho');
    for (const s of [aqui, encodeUrl({ kind: 'choose', end: 'casa', q: '' })])
      expect(s).not.toMatch(/-?\d+\.\d+,-?\d+\.\d+/);
    // `de=aqui` from a shared link reads as the default origin, not as a stored point.
    expect(decodeUrl('?para=casa&de=aqui')).toEqual({ kind: 'trip', to: { kind: 'casa' } });
  });
  it('rounds a map pick to 5 decimals and rejects malformed endpoints', () => {
    expect(
      encodeUrl({ kind: 'trip', to: { kind: 'mapa', lat: -15.6012345, lng: -56.0987654 } }),
    ).toBe('?para=-15.60123%2C-56.09877');
    expect(decodeUrl('?para=lixo')).toEqual({ kind: 'none' });
    expect(decodeUrl('?para=200,10')).toEqual({ kind: 'none' });
    expect(decodeUrl('?para=ponto:5007&caminhada=999')).toEqual({
      kind: 'trip',
      to: { kind: 'ponto', id: '5007' },
    });
  });
  it('keeps para beside ponto and aba=perto, and drops it for line and vehicle views', () => {
    expect(decodeUrl('?ponto=5007&para=casa')).toEqual({
      kind: 'stop',
      stopId: '5007',
      to: { kind: 'casa' },
    });
    expect(decodeUrl('?aba=perto&para=casa')).toEqual({
      kind: 'tab',
      tab: 'perto',
      to: { kind: 'casa' },
    });
    expect(decodeUrl('?linha=40697&para=casa')).toEqual({ kind: 'line', key: '40697' });
    expect(decodeUrl('?veiculo=9&para=casa')).toEqual({ kind: 'vehicle', vehicleId: '9' });
    expect(decodeUrl('?escolher=para&busca=ufmt&para=casa')).toEqual({
      kind: 'choose',
      end: 'para',
      q: 'ufmt',
      to: { kind: 'casa' },
    });
  });
});
