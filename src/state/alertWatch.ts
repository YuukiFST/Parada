/**
 * The app-wide check behind "Me avise" (stop alerts and the trip's leave-time alert): it runs on the
 * 1 Hz clock whatever screen is open, so an alert set at a stop fires while the rider looks at
 * another tab. The clock and the feed pause in a hidden tab, so alerts need Parada open and visible.
 *
 * The lines of stops with an unfired alert travel in the feed request (`watchLines`, never drawn on
 * the map), so their buses keep arriving on any screen. Loaded only once an alert exists.
 *
 * Firing rules (docs/design/r4/LACUNAS-PONTOOS.md 3.a): the soonest bus of the alert's group whose
 * line the feed reported and whose position is not old; "confiável" fires, "aproximada" fires worded
 * "Previsão aproximada", an inferred line never fires; once (`markFired`). "Faltar 5 min" means the early
 * end of the range on screen ("5 a 9 min"), so the rider is told before the bus can be there.
 */
import { effect, untracked } from '@preact/signals';
import type { Network } from '../core/types';
import { clock, network, watchLines } from './app';
import { earliestSec, etaRange } from './etaRange';
import { hrefFor } from './router';
import { NBSP, formatEtaRange } from './format';
import {
  ALERT_TTL_MS,
  alerts,
  cancelAlert,
  expireAlerts,
  leaveAlert,
  markFired,
  notify,
} from './notify';
import { groupArrivals, type Bus } from './stopArrivals';

/** "5 a 9 min", or "2 min" where the screen shows one number. */
function minutes({ a, trust }: Bus): string {
  const r = etaRange(a.etaSec, trust);
  const value = r ? formatEtaRange(r).value : String(Math.max(1, Math.floor(a.etaSec / 60)));
  return `${value.replace(/ /g, NBSP)}${NBSP}min`;
}

function checkStopAlerts(net: Network, now: number): void {
  expireAlerts(now);
  for (const a of alerts.peek()) {
    if (a.firedAt) {
      // It fired on the early end of the range; past about twice that the bus has arrived.
      if (now - a.firedAt > (2 * a.leadMin * 60 + 120) * 1000) cancelAlert(a.id);
      continue;
    }
    const stop = net.stopById.get(a.stopId);
    if (!stop) continue;
    const g = groupArrivals(net, stop, now).find(
      (x) => x.trajetoId === a.trajetoId && x.lineId === a.lineId && !x.probable,
    );
    // An old position may be wrong: it neither fires nor holds back the bus behind it.
    const bus = g?.buses.find((b) => b.trust.level !== 'baixa');
    if (!g || !bus || earliestSec(bus.a.etaSec, bus.trust) > a.leadMin * 60) continue;
    const url = hrefFor({ view: 'stop', stopId: a.stopId });
    const where = `Ponto ${stop.nome}, linha ${g.numero} para ${g.headsign}.`;
    if (bus.trust.level === 'alta') {
      void notify(
        bus.a.etaSec < 60
          ? `O ${g.numero} está chegando`
          : `O ${g.numero} chega em ${minutes(bus)}`,
        where,
        { tag: a.id, url },
      );
      markFired(a.id, now);
    } else {
      void notify(
        'Previsão aproximada',
        `O ${g.numero} deve chegar em ${etaRange(bus.a.etaSec, bus.trust) ? '' : 'cerca de '}${minutes(bus)}. ${where}`,
        { tag: a.id, url },
      );
      markFired(a.id, now);
    }
  }
}

/** Under a minute left: "Saia agora" (the trip detail's `leaveNow`). */
const LEAVE_NOW_MS = 60_000;

function checkLeave(now: number): void {
  const l = leaveAlert.peek();
  if (!l) return;
  if (l.firedAt || now - l.atMs > ALERT_TTL_MS) return;
  if (l.atMs - now >= LEAVE_NOW_MS) return;
  const vary = l.vary ? ' A previsão pode variar.' : '';
  void notify('Hora de sair', `Saia agora para pegar o ${l.lineNumber}.${vary}`, {
    tag: 'parada-saida',
  });
  leaveAlert.value = { ...l, firedAt: now };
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
    void leaveAlert.value;
    untracked(() => {
      if (net) checkStopAlerts(net, now);
      checkLeave(now);
    });
  });
}
