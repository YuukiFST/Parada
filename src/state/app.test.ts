import { describe, expect, it, vi } from 'vitest';
import type { FeedHandlers } from '../core/contracts';
import type { VehicleFix, VehicleView } from '../core/types';
import { fix, testNet, view } from './testNet';

const h = vi.hoisted(() => ({
  handlers: null as FeedHandlers | null,
  setLines: [] as string[][],
  ingested: [] as VehicleFix[][],
  options: [] as unknown[],
  priors: 0,
}));

vi.mock('./deps', () => {
  const tracked = new Map<string, VehicleFix>();
  const deps = {
    usingFakes: false,
    loadNetwork: async () => ({
      ...testNet(),
      tripMinByTrajeto: new Map([['T1', { util: 40, sabado: 30, domingo: 30 }]]),
    }),
    createFeed: (handlers: FeedHandlers) => {
      h.handlers = handlers;
      return {
        setLines: (ids: string[]) => h.setLines.push(ids),
        pause() {},
        resume() {},
        close() {},
      };
    },
    createEngine: (_net: unknown, options: unknown) => {
      h.options.push(options);
      const views = (): VehicleView[] =>
        [...tracked.values()].map((f) => view(f, f.id === 'b' ? { inferredTrajetoId: 'T1' } : {}));
      return {
        ingestSnapshot(fixes: VehicleFix[]) {
          tracked.clear();
          for (const f of fixes) tracked.set(f.id, f);
          h.ingested.push(fixes);
        },
        ingest(fixes: VehicleFix[]) {
          for (const f of fixes) tracked.set(f.id, f);
          h.ingested.push(fixes);
        },
        remove: (ids: string[]) => ids.forEach((id) => tracked.delete(id)),
        views,
        view: (id: string) => views().find((v) => v.fix.id === id) ?? null,
        arrivals: () => [],
        setPacePrior: () => h.priors++,
      };
    },
  };
  // The engine and feed load as their own chunk (src/state/deps.ts `loadRealtime`).
  return { ...deps, loadRealtime: async () => deps };
});

const { clock, getEngine, loadNetworkOnce, network, selectedLineId, trackedCount } =
  await import('./app');
const { route } = await import('./router');
const { vehiclesFC } = await import('../map/layers');

describe('whole-fleet engine, display-only line filter', () => {
  it('starts the engine with today’s pace prior and never restricts the feed', async () => {
    await loadNetworkOnce();
    expect(h.options[0]).toMatchObject({ pacePrior: expect.any(Map) });
    expect((h.options[0] as { pacePrior: Map<string, number> }).pacePrior.has('T1')).toBe(true);

    route.value = { view: 'line', lineId: 'L1' };
    const fleet = [
      fix('a', { lineId: 'L1', lineNumber: '307', trajetoId: 'T1' }),
      fix('b'), // no line upstream; the fake engine infers T1
      fix('c'),
      fix('d', { lineId: 'L2', lineNumber: '501', trajetoId: 'T2' }),
    ];
    h.handlers!.onSnapshot(fleet);
    expect(h.ingested.at(-1)!.map((f) => f.id)).toEqual(['a', 'b', 'c', 'd']);
    expect(h.setLines).toEqual([]);
    expect(selectedLineId.value).toBe('L1');
    clock.value = clock.peek() + 1000;
    expect(trackedCount.value).toBe(4);

    const shown = vehiclesFC(
      network.value!,
      getEngine()!.views(Date.now()),
      selectedLineId.value,
      null,
    );
    expect(shown.features.map((f) => f.properties.id)).toEqual(['a', 'b']);

    // Following the inferred bus selects its probable line for display.
    route.value = { view: 'vehicle', vehicleId: 'b' };
    expect(selectedLineId.value).toBe('L1');
    h.handlers!.onUpsert([fix('d', { transmittedAt: 2_000_000 })]);
    expect(h.ingested.at(-1)!.map((f) => f.id)).toEqual(['d']);
    expect(h.setLines).toEqual([]);
  });
});
