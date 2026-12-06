/**
 * Track 1C. "Me avise" at a stop (docs/design/r4/LACUNAS-PONTOOS.md, 3.a; CONTRATOS.md → 1C).
 *
 * - The notification permission is asked only inside "Ativar aviso" (`requestNotify`).
 * - An alert fires once (`markFired`), from the soonest bus of its (line, trajeto) group whose line
 *   the feed reported: "confiável" fires, "aproximada" fires worded "Previsão aproximada", "incerta"
 *   (an old position) waits, and a bus with an inferred line never fires.
 * - The check runs app-wide (src/state/alertWatch.ts), so the alert works on any screen while
 *   Parada is open and visible; the feed pauses in a hidden tab, and the copy under the form says so.
 */
import { useState } from 'preact/hooks';
import type { Network, Sentido, Stop } from '../../../core/types';
import {
  ALERT_LEADS,
  addAlert,
  alertsAt,
  cancelAlert,
  notifyPermission,
  requestNotify,
  type AlertLead,
  type StopAlert,
} from '../../../state/notify';
import { NBSP } from '../../../state/format';
import { formatClock, localTime } from '../../../state/time';
import { byLineNumber } from '../../LineChips';
import { DirTag, LineBadge } from '../../common';
import { Svg, type P } from '../../icons';
import { startAlertWatch } from '../../../state/alertWatch';
import type { Group } from '../../../state/stopArrivals';

export const IconBell = (p: P) => (
  <Svg {...p}>
    {/* Ink from y 3.25 to 20.75: centred on 12 like the other glyphs. */}
    <path d="M6 14.25v-5a6 6 0 0 1 12 0v5l1.5 2h-15z" />
    <path d="M10 18.75a2 2 0 0 0 4 0" />
  </Svg>
);

/** A (line, trajeto) the rider can be alerted about: every one serving this stop. */
interface Option {
  trajetoId: string;
  lineId: string;
  numero: string;
  headsign: string;
  sentido: Sentido;
}

function optionsAt(net: Network, stop: Stop, groups: readonly Group[]): Option[] {
  const out: Option[] = [];
  for (const tid of stop.trajetoIds) {
    const t = net.trajetoById.get(tid);
    const l = t && net.lineById.get(t.lineId);
    if (t && l)
      out.push({
        trajetoId: t.id,
        lineId: l.id,
        numero: l.numero,
        headsign: t.headsign,
        sentido: t.sentido,
      });
  }
  // Lines with a reported bus on the way first, soonest first; then the rest by number.
  const rank = (o: Option) => {
    const i = groups.findIndex((g) => g.trajetoId === o.trajetoId && !g.probable);
    return i < 0 ? Infinity : i;
  };
  return out.sort((a, b) => rank(a) - rank(b) || byLineNumber(a.numero, b.numero));
}

/** Active alerts at this stop, each with "Cancelar". */
export function AlertRows({ net, stop, groups }: { net: Network; stop: Stop; groups: Group[] }) {
  const list = alertsAt(stop.id);
  if (!list.length) return null;
  return (
    <ul class="list stop-alerts" aria-label="Avisos neste ponto">
      {list.map((a) => (
        <AlertRow key={a.id} net={net} a={a} groups={groups} />
      ))}
    </ul>
  );
}

function AlertRow({ net, a, groups }: { net: Network; a: StopAlert; groups: Group[] }) {
  const t = net.trajetoById.get(a.trajetoId);
  const l = net.lineById.get(a.lineId);
  if (!t || !l) return null;
  const reported = groups.some((g) => g.trajetoId === a.trajetoId && !g.probable);
  const probableOnly = !reported && groups.some((g) => g.trajetoId === a.trajetoId && g.probable);
  const perm = notifyPermission.value;
  const status = a.firedAt
    ? `Avisado às ${formatClock(localTime(a.firedAt).secOfDay)}`
    : probableOnly
      ? 'Só há ônibus com linha provável: o aviso espera um com a linha informada'
      : reported
        ? 'Acompanhando o ônibus mais próximo'
        : 'Esperando um ônibus desta linha';
  return (
    <li class="stop-alert">
      <span class="row-icon" aria-hidden="true">
        <IconBell size={20} stroke={2} />
      </span>
      <span class="row-main">
        <span>
          Aviso:{' '}
          <span translate={false}>
            {l.numero} para {t.headsign}
          </span>
          , {a.leadMin}
          {NBSP}min antes
        </span>
        <span class="muted small">
          {status}
          {!a.firedAt && perm !== 'granted' && '. Sem notificação: vibração e aviso na tela'}
        </span>
      </span>
      <button
        type="button"
        class="link-btn stop-alert-cancel"
        aria-label={`Cancelar aviso da linha ${l.numero} para ${t.headsign}`}
        onClick={() => cancelAlert(a.id)}
      >
        Cancelar
      </button>
    </li>
  );
}

/** The "Me avise" form: line and direction, lead time, "Ativar aviso". */
export function AlertForm({
  net,
  stop,
  groups,
  onDone,
}: {
  net: Network;
  stop: Stop;
  groups: Group[];
  onDone: (msg: string) => void;
}) {
  const opts = optionsAt(net, stop, groups);
  const [pick, setPick] = useState<string>(() => opts[0]?.trajetoId ?? '');
  const [lead, setLead] = useState<AlertLead>(5);
  const [busy, setBusy] = useState(false);
  if (!opts.length) return null;
  const chosen = opts.find((o) => o.trajetoId === pick) ?? opts[0]!;

  const activate = async (e: Event) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    // The permission is asked here, when the rider turns the alert on, never before.
    const perm = await requestNotify();
    addAlert({
      stopId: stop.id,
      lineId: chosen.lineId,
      trajetoId: chosen.trajetoId,
      leadMin: lead,
    });
    startAlertWatch();
    setBusy(false);
    onDone(
      `Aviso ativado: ${chosen.numero} para ${chosen.headsign}, ${lead} minutos antes.${
        perm === 'granted'
          ? ''
          : ' Sem permissão de notificação, o aviso vem com vibração e na tela.'
      }`,
    );
  };

  return (
    <form id="stop-alert-form" class="stop-alert-form" onSubmit={(e) => void activate(e)}>
      <fieldset class="stop-fieldset">
        <legend class="section-title">Linha e sentido</legend>
        <ul class="list">
          {opts.map((o) => (
            <li key={o.trajetoId}>
              <label class="row stop-opt">
                <LineBadge numero={o.numero} />
                <span class="row-main">
                  <span translate={false}>para {o.headsign}</span>
                  <span class="muted small meta">
                    <DirTag sentido={o.sentido} />
                  </span>
                </span>
                <input
                  type="radio"
                  name="stop-alert-line"
                  value={o.trajetoId}
                  checked={o.trajetoId === chosen.trajetoId}
                  onChange={() => setPick(o.trajetoId)}
                />
              </label>
            </li>
          ))}
        </ul>
      </fieldset>
      <fieldset class="stop-fieldset">
        <legend class="section-title">Avisar quando faltar</legend>
        <div class="stop-seg" style={{ '--n': ALERT_LEADS.length }}>
          {ALERT_LEADS.map((m) => (
            <label key={m}>
              <input
                type="radio"
                name="stop-alert-lead"
                value={m}
                checked={lead === m}
                onChange={() => setLead(m)}
              />
              {m}
              {NBSP}min
            </label>
          ))}
        </div>
      </fieldset>
      <button type="submit" class="btn stop-alert-go" disabled={busy}>
        Ativar aviso
      </button>
      <p class="hint">
        O aviso funciona com o Parada aberto e visível, em qualquer tela do app. Em segundo plano ou
        com a tela apagada, as posições param de atualizar e o aviso não chega. Sem permissão de
        notificação, avisamos com vibração e um aviso na tela. Ônibus com linha provável não
        disparam aviso.
      </p>
    </form>
  );
}
