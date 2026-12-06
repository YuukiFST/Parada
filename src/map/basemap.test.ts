import { describe, expect, it } from 'vitest';
import { muteColor, muteStyle, PT_NAME } from './basemap';

const rgb = (s: string) => s.match(/\d+(\.\d+)?/g)!.map(Number);
const spread = (s: string) => {
  const [r, g, b] = rgb(s);
  return Math.max(r!, g!, b!) - Math.min(r!, g!, b!);
};

describe('muteColor', () => {
  it('keeps a trace of the hue and the perceived lightness', () => {
    const out = muteColor('#3b82f6')!;
    expect(spread(out)).toBeGreaterThan(0);
    expect(spread(out)).toBeLessThan(0.15 * (0xf6 - 0x3b));
    const [r, g, b] = rgb(out);
    const luma = 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
    expect(Math.abs(luma - (0.2126 * 0x3b + 0.7152 * 0x82 + 0.0722 * 0xf6))).toBeLessThan(1.5);
  });

  it('reads hsl, hsla, rgba and short hex, and keeps alpha', () => {
    expect(muteColor('hsl(0, 0%, 40%)')).toBe('rgb(102,102,102)');
    expect(muteColor('hsla(210, 60%, 40%, 0.5)')).toMatch(/^rgba\(\d+,\d+,\d+,0\.5\)$/);
    expect(muteColor('rgba(255, 0, 0, 0.25)')).toMatch(/,0\.25\)$/);
    expect(muteColor('#fff')).toBe('rgb(255,255,255)');
  });

  it('leaves non-colours alone', () => {
    expect(muteColor('school')).toBeNull();
    expect(muteColor('#zzz')).toBeNull();
  });
});

describe('muteStyle', () => {
  it('mutes colours inside expressions and only in *-color paint properties', () => {
    const style = {
      layers: [
        {
          paint: {
            'fill-color': ['match', ['get', 'class'], 'park', '#00ff00', '#ff0000'],
            'fill-opacity': 0.5,
          },
        },
        { layout: { visibility: 'visible' } },
      ],
    };
    const out = muteStyle(style);
    const expr = out.layers[0]!.paint!['fill-color'] as unknown[];
    expect(expr[1]).toEqual(['get', 'class']);
    expect(expr[2]).toBe('park');
    expect(spread(expr[3] as string)).toBeLessThan(40);
    expect(out.layers[0]!.paint!['fill-opacity']).toBe(0.5);
    expect(out.layers[1]).toBe(style.layers[1]);
    expect(style.layers[0]!.paint!['fill-color'][3]).toBe('#00ff00'); // input untouched
  });

  it('shows place names in Portuguese and leaves road refs alone', () => {
    const en = ['coalesce', ['get', 'name_en'], ['get', 'name']];
    const ref = ['to-string', ['get', 'ref']];
    const style = {
      layers: [
        { layout: { 'text-field': en, 'text-size': 12 } },
        { layout: { 'text-field': ref } },
        { layout: { 'text-field': '{name:latin}' } },
      ],
    };
    const out = muteStyle(style);
    expect(out.layers[0]!.layout!['text-field']).toEqual(PT_NAME);
    expect(out.layers[0]!.layout!['text-size']).toBe(12);
    expect(out.layers[1]).toBe(style.layers[1]);
    expect(out.layers[2]!.layout!['text-field']).toEqual(PT_NAME);
    expect(style.layers[0]!.layout['text-field']).toBe(en); // input untouched
  });
});
