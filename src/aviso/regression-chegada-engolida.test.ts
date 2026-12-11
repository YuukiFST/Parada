/**
 * Regression of "the alert misses a bus that really arrives" (2026-12-11, found in review): a read
 * the rule could not count was remembered as seen, and a bus remembered at or past the target never
 * rang. Real network; the reads are placed at metres along a real trajeto.
 */
import { describe, expect, it } from 'vitest';
import networkRaw from '../../public/data/network.json?raw';
import { decodeNetwork } from '../data/codec';
import type { EncodedNetwork } from '../data/codec';
import { cercaDaParada, passo, type Leitura, type Memoria } from './cerca';

const net = decodeNetwork(JSON.parse(networkRaw) as EncodedNetwork);
const trajeto = net.trajetos.find(
  (t) =>
    t.sentido === 'ida' &&
    t.stops[0]!.distM <= 1 &&
    t.stops.some((s) => s.distM > 120 && s.distM < 200) &&
    t.stops.some((s) => s.distM > 3000),
)!;
const inicio = trajeto.stops[0]!;
const perto = trajeto.stops.find((s) => s.distM > 120 && s.distM < 200)!;
const longe = trajeto.stops.find((s) => s.distM > 3000)!;

/** A read of one bus of the line, `metros` along the trajeto, `t` seconds in. */
function leitura(metros: number, t: number, d: 0 | 1 = 0): Leitura {
  const { cumM, shape } = trajeto;
  let i = 1;
  while (cumM[i]! < metros) i++;
  const u = (metros - cumM[i - 1]!) / (cumM[i]! - cumM[i - 1]!);
  const at = (k: number) =>
    shape[2 * (i - 1) + k]! + u * (shape[2 * i + k]! - shape[2 * i - 2 + k]!);
  return { i: 'onibus', o: at(0), a: at(1), b: null, t, r: trajeto.lineId, d };
}

/** Which reads, in order, made the alert of the stop at `paradaM` ring. */
function tocou(paradaM: number, leituras: Leitura[], agora?: number): boolean[] {
  const { cerca } = cercaDaParada(trajeto.lineId, trajeto, paradaM)!;
  const memoria: Memoria = new Map();
  return leituras.map((l) => !!passo(cerca, memoria, [l], new Map(), agora ?? l.t));
}

describe('a bus that really arrives still rings', () => {
  it('near the start of the line, after reading the other direction and standing at the terminal', () => {
    const m = perto.distM;
    expect(
      tocou(m, [
        leitura(60, 0, 1),
        leitura(10, 30),
        leitura(40, 60),
        leitura(m - 30, 90),
        leitura(m + 10, 120),
      ]),
    ).toEqual([false, false, false, false, true]);
  });

  it('after a first position too old to count', () => {
    const m = longe.distM;
    expect(tocou(m, [leitura(m - 100, 780), leitura(m - 20, 970)], 1000)).toEqual([false, true]);
  });

  it('after a signal gap that jumps it to just before the stop', () => {
    const m = longe.distM;
    expect(tocou(m, [leitura(m - 900, 0), leitura(m - 50, 120)])).toEqual([false, true]);
  });

  it('advancing along ida past the target while the source labels it volta', () => {
    const alvo = longe.distM - 225;
    const lidas = [leitura(alvo - 80, 0, 1), leitura(alvo + 60, 16, 1)];
    expect(tocou(longe.distM, lidas)).toEqual([false, true]);
  });

  it('standing at the first stop of the line', () => {
    expect(tocou(inicio.distM, [leitura(0, 0)])).toEqual([true]);
  });

  it('creeping over the target a few metres at a time', () => {
    const alvo = longe.distM - 225;
    expect(
      tocou(longe.distM, [leitura(alvo - 4, 0), leitura(alvo - 1, 16), leitura(alvo + 3, 32)]),
    ).toEqual([false, false, true]);
  });
});
