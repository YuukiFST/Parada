import { describe, expect, it } from 'vitest';
import { displayText } from './text';

describe('displayText', () => {
  it('title-cases ALL CAPS line names, keeping acronyms and particles', () => {
    expect(displayText('RES. JACARANDÁ (VG) x CENTRO (CBÁ)')).toBe(
      'Res. Jacarandá (VG) x Centro (CBÁ)',
    );
    expect(displayText('CPA I / SERRA DOURADA')).toBe('CPA I / Serra Dourada');
  });
  it('leaves mixed-case text alone apart from bracket spacing', () => {
    expect(displayText('Term Cpa 1')).toBe('Term Cpa 1');
    expect(displayText('Pedra 90 - Alencastro ( Bispo - M. Luz )')).toBe(
      'Pedra 90 - Alencastro (Bispo - M. Luz)',
    );
  });
});
