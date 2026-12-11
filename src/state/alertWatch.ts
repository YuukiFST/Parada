/**
 * The app-wide check behind "Me avise" at a stop: it runs on the 1 Hz clock whatever screen is
 * open, so an alert set at a stop fires while the rider looks at another tab. The clock and the feed
 * pause in a hidden tab, so alerts need Parada open and visible.
 *
 * The lines of stops with an unfired alert travel in the feed request (`watchLines`, never drawn on
 * the map), so their buses keep arriving on any screen. Loaded only once an alert exists.
 *
 * A stop alert fires by the server's own rule (`passo`, src/aviso/cerca.ts) over the reported fixes
 * the phone receives, never over predicted positions, so both ways of telling the rider agree. A bus
 * whose line the engine inferred counts, worded "linha provável" (the rider's decision, 2026-12-09);
 * the inference stands where the server has the collector's last-line table. Once (`markFired`).
 */
import { effect, untracked } from '@preact/signals';
import type { Network } from '../core/types';
import { passo, type Leitura, type Memoria } from '../aviso/cerca';
import { clock, getEngine, network, watchLines } from './app';
import { fenceFor, savedText } from './avisoCerca';
import { alerts, cancelAlert, expireAlerts, markFired, notify, type StopAlert } from './notify';
import { vehicleLine } from './vehicles';

/** A fired alert stays on its stop this long, then goes. */
const FIRED_MS = 10 * 60_000;

/** What each alert's fence remembers between two ticks. */
const memorias = new Map<string, Memoria>();

function check(net: Network, a: StopAlert, now: number): void {
  const fence = fenceFor(net, a);
  const engine = getEngine();
  if (!fence || !engine) return;
  const leituras: Leitura[] = [];
  const inferred = new Map<string, string>();
  for (const v of engine.views(now)) {
    const line = vehicleLine(net, v);
    if (line.kind === 'inferred' && line.lineId) inferred.set(v.fix.id, line.lineId);
    const { id, lat, lng, headingDeg, transmittedAt, lineId, sentido } = v.fix;
    const d = sentido === 'ida' ? 0 : sentido === 'volta' ? 1 : null;
    leituras.push({ i: id, a: lat, o: lng, b: headingDeg, t: transmittedAt / 1000, r: lineId, d });
  }
  let memoria = memorias.get(a.id);
  if (!memoria) memorias.set(a.id, (memoria = new Map()));
  // The phone's clock and not the newest fix: it receives few buses, and one long silent would
  // otherwise count as fresh.
  const hit = passo(fence.cerca, memoria, leituras, inferred, now / 1000);
  const text = hit && savedText(net, a);
  if (!hit || !text) return;
  void notify(
    hit.provavel ? text.titleProbable : text.title,
    hit.provavel ? text.bodyProbable : text.body,
    { tag: a.id, url: text.url },
  );
  markFired(a.id, now);
}

function checkStopAlerts(net: Network, now: number): void {
  expireAlerts(now);
  for (const a of alerts.peek()) {
    if (!a.firedAt) check(net, a, now);
    else if (now - a.firedAt > FIRED_MS) cancelAlert(a.id);
  }
  const waiting = new Set(alerts.peek().flatMap((a) => (a.firedAt ? [] : [a.id])));
  for (const id of memorias.keys()) if (!waiting.has(id)) memorias.delete(id);
}

let started = false;

/** Starts the watch once; called on boot when the session holds alerts, and when one is set. */
export function startAlertWatch(): void {
  if (started) return;
  started = true;
  effect(() => {
    const lines = new Set<string>();
    for (const a of alerts.value) if (!a.firedAt) lines.add(a.lineId);
    const next = [...lines].sort();
    if (next.join() !== untracked(() => watchLines.value).join()) watchLines.value = next;
  });
  effect(() => {
    const now = clock.value;
    const net = network.value;
    void alerts.value;
    untracked(() => {
      if (net) checkStopAlerts(net, now);
    });
  });
}
