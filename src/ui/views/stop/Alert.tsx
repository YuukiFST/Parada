/**
 * Track 1C and ROTEIRO A3 and A5. "Me avise" at a stop (docs/design/r4/LACUNAS-PONTOOS.md, 3.a).
 *
 * - The notification permission is asked only inside "Ativar aviso" (`requestNotify`).
 * - An alert fires when the bus passes a stop of the line before this one ("Por ponto", the default)
 *   or at 3, 5 or 10 min, once (`markFired`); a bus with an inferred line fires worded "linha provável".
 * - With Parada open the check runs app-wide (src/state/alertWatch.ts); with it closed the server's push
 *   does it (src/state/push.ts, docs/avisos.md). One sentence under the form says which of the two this
 *   phone gets and why, and "Testar aviso" sends a real push.
 */
import { useEffect, useState } from 'preact/hooks';
import type { Network, Sentido, Stop } from '../../../core/types';
import {
  ALERT_LEADS,
  ALERT_TTL_MS,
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
import { fenceFor, upstreamStops } from '../../../state/avisoCerca';
import { VELOCIDADE_PADRAO_MS } from '../../../aviso/cerca';
import { createPaceReader, type PaceBody } from '../../../realtime/ritmo';
import { online } from '../../../state/app';
import type { AppNetwork } from '../../../state/deps';
import { dayTypeAt, pacePriorFor } from '../../../state/pace';
import { saverOn } from '../../../state/saver';
import {
  checkPushSupport,
  pushSupport,
  registerOnServer,
  startPush,
  testAlert,
  testState,
  type PushSupport,
  type RegisterResult,
  type TestState,
} from '../../../state/push';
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
  const until = formatClock(localTime(a.createdAt + ALERT_TTL_MS).secOfDay);
  const status = a.firedAt
    ? `Avisado às ${formatClock(localTime(a.firedAt).secOfDay)}`
    : probableOnly
      ? 'Só há ônibus com linha provável: o aviso sai escrito “linha provável”'
      : reported
        ? 'Acompanhando o ônibus mais próximo'
        : 'Esperando um ônibus desta linha';
  const when =
    a.trigger === 'ponto'
      ? `ao passar em ${net.stopById.get(a.triggerStopId ?? '')?.nome ?? 'um ponto antes'}`
      : `${a.leadMin}${NBSP}min antes`;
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
          , {when}
        </span>
        <span class="muted small">
          {status}
          {!a.firedAt &&
            (a.server
              ? `. Vale até ${until}, mesmo com o Parada fechado`
              : `. Só com o Parada aberto, até ${until}`)}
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

/** One sentence per case a phone may be in (ROTEIRO A5): what the alert does here, and what to do about it. */
const SUPPORT_TEXT: Record<PushSupport, string> = {
  verificando: 'Vendo se este aparelho recebe aviso com o Parada fechado…',
  ok: 'Avisa mesmo com o Parada fechado e a tela bloqueada, por até 2 horas. Para isso, o servidor do Parada guarda o trecho do aviso e o endereço de notificação deste aparelho até o aviso tocar ou vencer.',
  'ios-instalar':
    'No iPhone, o aviso com o Parada fechado só chega com o Parada na Tela de Início: toque em Compartilhar e em Adicionar à Tela de Início. Até lá, o aviso funciona com o Parada aberto e visível.',
  'ios-antigo':
    'Este iPhone usa um iOS anterior ao 16.4 e não recebe aviso com o Parada fechado. O aviso funciona com o Parada aberto e visível.',
  'sem-suporte':
    'Este navegador não recebe aviso com o Parada fechado. O aviso funciona com o Parada aberto e visível.',
  negada:
    'As notificações do Parada estão bloqueadas neste aparelho. Libere-as nas configurações do navegador para receber o aviso com o Parada fechado; até lá, ele funciona com o Parada aberto e visível.',
  servidor:
    'O aviso com o Parada fechado não está disponível agora. O aviso funciona com o Parada aberto e visível.',
};

const TEST_TEXT: Record<TestState, string> = {
  parado: '',
  enviando: 'Enviando o aviso de teste…',
  esperando: 'Enviado. A notificação deve aparecer em alguns segundos.',
  chegou: 'O aviso chegou: este aparelho recebe avisos com o Parada fechado.',
  'nao-chegou':
    'Nada chegou em 20 segundos. Veja se há internet e se o aparelho não está no modo de economia de bateria.',
  'sem-permissao': 'Sem permissão de notificação, o teste não pode chegar.',
  indisponivel: 'O aviso com o Parada fechado não está disponível agora.',
  'muito-rapido': 'Espere um instante antes de testar de novo.',
  erro: 'Não foi possível enviar o teste. Tente de novo.',
};

/** What the rider is told when an alert could not be put on the server. */
const REGISTER_NOTE: Record<Exclude<RegisterResult, 'ok'>, string> = {
  indisponivel: ' Com o Parada fechado ele não chega agora; com o Parada aberto, sim.',
  limite: ' Este aparelho já tem avisos demais no servidor; este só chega com o Parada aberto.',
  erro: ' Não conseguimos registrá-lo no servidor: ele só chega com o Parada aberto.',
};

/** The collector's measured pace, asked only with this form open and never under the saver. */
const paces = createPaceReader({
  url: `${import.meta.env.BASE_URL}api/ritmo`,
  dataVersion: String(import.meta.env.VITE_DATA_VERSION ?? ''),
  fetch: (url) => fetch(url),
  now: () => Date.now(),
  paused: () => saverOn.peek() || !online.peek() || document.hidden,
});

/** Seconds per metre of the trajeto in today's timetable; 18 km/h without one. */
function timetablePace(net: AppNetwork, trajetoId: string): number {
  const tripMin = net.tripMinByTrajeto;
  const pace = tripMin && pacePriorFor(net, tripMin, dayTypeAt(Date.now())).get(trajetoId);
  return pace || 1 / VELOCIDADE_PADRAO_MS;
}

type Choice = 'ponto' | AlertLead;

/** The "Me avise" form: line and direction, when to be told, "Ativar aviso" and "Testar aviso". */
export function AlertForm({
  net,
  stop,
  groups,
  onDone,
}: {
  net: AppNetwork;
  stop: Stop;
  groups: Group[];
  onDone: (msg: string) => void;
}) {
  const opts = optionsAt(net, stop, groups);
  const [pick, setPick] = useState<string>(() => opts[0]?.trajetoId ?? '');
  const chosen = opts.find((o) => o.trajetoId === pick) ?? opts[0];
  const [pace, setPace] = useState<PaceBody | null>(null);
  useEffect(() => {
    if (chosen) void paces.read([chosen.lineId]).then(setPace);
  }, [chosen?.lineId]);
  const up = chosen
    ? upstreamStops(net, chosen.trajetoId, stop.id, pace, timetablePace(net, chosen.trajetoId))
    : null;
  // "Por ponto" is the default (staged `aviso_gatilho_padrao`); a stop too near the start of the
  // line has no stop before it to name, so 5 min (`aviso_faltar_min_padrao`) takes its place.
  const [picked, setChoice] = useState<Choice | null>(null);
  const choice: Choice = picked ?? (up?.suggested ? 'ponto' : 5);
  const effective: Choice = choice === 'ponto' && !up?.suggested ? 5 : choice;
  const [pointPick, setPointPick] = useState<string | null>(null);
  const pointId =
    pointPick && up?.stops.some((s) => s.stopId === pointPick) ? pointPick : (up?.suggested ?? '');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    void checkPushSupport();
  }, []);
  if (!opts.length || !chosen) return null;
  const support = pushSupport.value;
  const test = testState.value;

  const activate = async (e: Event) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    // The permission is asked here, when the rider turns the alert on, never before.
    const perm = await requestNotify();
    const alert = addAlert({
      stopId: stop.id,
      lineId: chosen.lineId,
      trajetoId: chosen.trajetoId,
      leadMin: effective === 'ponto' ? 5 : effective,
      trigger: effective === 'ponto' ? 'ponto' : 'minutos',
      ...(effective === 'ponto' ? { triggerStopId: pointId } : {}),
    });
    startAlertWatch();
    startPush();
    let note: string;
    if (perm !== 'granted') {
      note =
        ' Sem permissão de notificação, o aviso vem com vibração e na tela, com o Parada aberto.';
    } else {
      // The bus coming sets the pace: its distance over its ETA, for the soonest one not yet inside the lead.
      const bus = groups
        .find((g) => g.trajetoId === chosen.trajetoId && !g.probable)
        ?.buses.find((b) => b.a.etaSec > (effective === 'ponto' ? 0 : effective * 60) + 90);
      const cerca = fenceFor(net, alert, bus ? bus.a.distM / bus.a.etaSec : null);
      if (!cerca) {
        note = ' Este ponto fica perto do começo da linha: o aviso só chega com o Parada aberto.';
      } else {
        const r = await registerOnServer(net, alert, cerca);
        note = r === 'ok' ? ' Vale por 2 horas, mesmo com o Parada fechado.' : REGISTER_NOTE[r];
      }
    }
    setBusy(false);
    const when =
      effective === 'ponto'
        ? `ao passar em ${net.stopById.get(pointId)?.nome ?? 'um ponto antes'}`
        : `${effective} minutos antes`;
    onDone(`Aviso ativado: ${chosen.numero} para ${chosen.headsign}, ${when}.${note}`);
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
        <legend class="section-title">Avisar</legend>
        <div class="stop-seg" style={{ '--n': ALERT_LEADS.length + (up?.suggested ? 1 : 0) }}>
          {up?.suggested && (
            <label>
              <input
                type="radio"
                name="stop-alert-lead"
                value="ponto"
                checked={effective === 'ponto'}
                onChange={() => setChoice('ponto')}
              />
              Por ponto
            </label>
          )}
          {ALERT_LEADS.map((m) => (
            <label key={m}>
              <input
                type="radio"
                name="stop-alert-lead"
                value={m}
                checked={effective === m}
                onChange={() => setChoice(m)}
              />
              {m}
              {NBSP}min
            </label>
          ))}
        </div>
        {effective === 'ponto' && up && (
          <label class="stop-alert-point">
            <span class="muted small">Avisar quando o ônibus passar em</span>
            <select
              name="stop-alert-point"
              value={pointId}
              onChange={(e) => setPointPick((e.currentTarget as HTMLSelectElement).value)}
            >
              {up.stops.map((s) => (
                <option key={s.stopId} value={s.stopId}>
                  {`~${s.min}${NBSP}min antes · ${s.nome}`}
                  {s.stopId === up.suggested ? ' (sugerido)' : ''}
                </option>
              ))}
            </select>
          </label>
        )}
      </fieldset>
      <button type="submit" class="btn stop-alert-go" disabled={busy}>
        Ativar aviso
      </button>
      <p class="hint" data-support={support}>
        {SUPPORT_TEXT[support]}
        {' Ônibus com linha provável também disparam o aviso, escrito “linha provável”.'}
      </p>
      {support === 'ok' && (
        <div class="stop-alert-test">
          <button
            type="button"
            class="btn"
            disabled={test === 'enviando' || test === 'esperando'}
            onClick={() => void testAlert()}
          >
            Testar aviso
          </button>
          {test !== 'parado' && (
            <p class="hint" role="status">
              {TEST_TEXT[test]}
            </p>
          )}
        </div>
      )}
    </form>
  );
}
