/** Tiny network and fix builders shared by state tests. Test-only. */
import type { Line, Network, Trajeto, VehicleFix, VehicleView } from '../core/types';

const trajeto = (id: string, lineId: string, lengthM: number): Trajeto => ({
  id,
  lineId,
  sentido: 'ida',
  headsign: `Fim ${id}`,
  shape: [-56.1, -15.6, -56.0, -15.6],
  cumM: [0, lengthM],
  lengthM,
  stops: [],
});

export function testNet(): Network {
  const lines: Line[] = [
    { id: 'L1', numero: '307', nome: 'UM', trajetoIds: ['T1'] },
    { id: 'L2', numero: '501', nome: 'DOIS', trajetoIds: ['T2'] },
  ];
  const trajetos = [trajeto('T1', 'L1', 12_000), trajeto('T2', 'L2', 20_000)];
  return {
    builtAt: '2026-12-05T00:00:00Z',
    lines,
    stops: [],
    trajetos,
    lineById: new Map(lines.map((l) => [l.id, l])),
    stopById: new Map(),
    trajetoById: new Map(trajetos.map((t) => [t.id, t])),
  };
}

export function fix(id: string, over: Partial<VehicleFix> = {}): VehicleFix {
  return {
    id,
    prefixo: `P${id}`,
    lat: -15.6,
    lng: -56.05,
    headingDeg: null,
    speedKmh: null,
    transmittedAt: 1_000_000,
    receivedAt: 1_000_000,
    lineId: null,
    lineNumber: null,
    trajetoId: null,
    sentido: null,
    progressPct: null,
    passengers: null,
    etaByStopSec: {},
    ignition: true,
    offRoute: false,
    offline: false,
    ...over,
  };
}

export function view(f: VehicleFix, over: Partial<VehicleView> = {}): VehicleView {
  return {
    fix: f,
    match: null,
    lat: f.lat,
    lng: f.lng,
    bearingDeg: null,
    ageSec: 10,
    stale: false,
    ...over,
  };
}
