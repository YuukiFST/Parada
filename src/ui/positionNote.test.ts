import { describe, expect, it } from 'vitest';
import { fix, testNet, view } from '../state/testNet';
import { positionNote, positionShort } from './common';

const N = testNet();

describe('positionNote: the words for each display state', () => {
  it('regression: a bus with its line but no trajeto is not said to lack a direction (the feed gives it)', () => {
    const v = view(fix('a', { lineId: 'L1', lineNumber: '307' }), { displayState: 'unassigned' });
    expect(positionNote(N, v)?.short).toBe('trajeto não informado');
  });
  it('unassigned with no line says the line is missing', () => {
    const v = view(fix('b'), { displayState: 'unassigned' });
    expect(positionNote(N, v)?.short).toBe('sem linha informada');
  });
  it('off route names the distance from offsetM', () => {
    const v = view(fix('c', { lineId: 'L1', trajetoId: 'T1' }), {
      displayState: 'off-route',
      offsetM: 240,
    });
    expect(positionNote(N, v)?.short).toBe('a 240 m do trajeto cadastrado');
  });
  it('a note is followed by the age without repeating "posição"', () => {
    const v = view(fix('d', { lineId: 'L1', trajetoId: 'T1' }), { displayState: 'uncertain' });
    expect(positionShort(N, v)).toMatch(/^posição em confirmação · atualizada /);
  });
});
