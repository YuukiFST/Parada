import { describe, expect, it } from 'vitest';
import type { Line, Stop } from '../core/types';
import { buildSearchIndex, search } from './search';

const line = (id: string, numero: string, nome: string): Line => ({
  id,
  numero,
  nome,
  trajetoIds: [],
});
const stop = (id: string, nome: string): Stop => ({ id, nome, lat: 0, lng: 0, trajetoIds: [] });

const lines = [
  line('a', '107', 'Jardim Imperial / Centro'),
  line('b', '007', 'Coxipó / Centro'),
  line('c', '070', 'Várzea Grande / Porto'),
  line('d', '501', 'Praça Alencastro / UFMT 7'),
];
const stops = [
  stop('s1', 'Av. Coxipó, 100'),
  stop('s2', 'Praça Ipiranga'),
  stop('s3', 'Rua 7 de Setembro'),
];
const idx = buildSearchIndex(lines, stops);
const ids = (q: string) =>
  search(idx, q).map((r) => (r.kind === 'line' ? `L${r.line.numero}` : `S${r.stop.id}`));

describe('search', () => {
  it('ranks exact number, then number prefix, then contains, before any name match', () => {
    expect(ids('7')).toEqual(['L007', 'L070', 'L107', 'L501', 'Ss3']);
    expect(ids('07')[0]).toBe('L007');
    expect(ids('10')).toEqual(['L107', 'Ss1']); // "Av. Coxipó, 100" contains 10
  });
  it('is accent- and case-insensitive', () => {
    expect(ids('COXIPO')).toEqual(['L007', 'Ss1']);
    expect(ids('varzea')).toEqual(['L070']);
    expect(ids('praca')).toEqual(['L501', 'Ss2']);
  });
  it('requires every token and ranks word prefixes above infix matches', () => {
    expect(ids('praca ipi')).toEqual(['Ss2']);
    expect(ids('entro')).toEqual(['L007', 'L107']);
    expect(ids('cent')).toEqual(['L007', 'L107']);
  });
  it('returns nothing for blank queries and caps results', () => {
    expect(ids('   ')).toEqual([]);
    const many = buildSearchIndex(
      [],
      Array.from({ length: 50 }, (_, i) => stop(`x${i}`, `Rua ${i}`)),
    );
    expect(search(many, 'rua')).toHaveLength(30);
  });
});
