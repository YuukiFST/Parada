/**
 * Track 1C and ROTEIRO A3 and A5. "Me avise" at a stop (docs/design/r4/LACUNAS-PONTOOS.md, 3.a).
 *
 * - The notification permission is asked only inside "Ativar aviso" (`requestNotify`).
 * - An alert fires when a bus of the chosen line and direction gets to this stop, once
 *   (`markFired`); a bus with an inferred line fires worded "linha provável".
 * - With Parada open the check runs app-wide (src/state/alertWatch.ts); with it closed the server's push
 *   does it (src/state/push.ts, docs/avisos.md). One sentence under the form says which of the two this
 *   phone gets and why, and "Testar aviso" sends a real push.
 */
import { IosInstall } from '../../IosInstall';
import { useEffect, useState } from 'preact/hooks';
import type { Network, Sentido, Stop } from '../../../core/types';
import {
  ALERT_TTL_MS,
  addAlert,
  alertsAt,
  cancelAlert,
  notifyPermission,
  requestNotify,
  type StopAlert,
} from '../../../state/notify';
import { formatClock, localTime } from '../../../state/time';
import { byLineNumber } from '../../LineChips';
import { DirTag, LineBadge } from '../../common';
import { Svg, type P } from '../../icons';
import { startAlertWatch } from '../../../state/alertWatch';
import { fenceFor } from '../../../state/avisoCerca';
import {
  checkPushSupport,
  pushSupport,
  registerFailed,
  registerOnServer,
  registering,
  retryRegistration,
  startPush,
  testAlert,
  testState,
  type PushSupport,
  type RegisterFailure,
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
  const busy = registering.value.has(a.id);
  const failed = registerFailed.value[a.id];
  const status = a.firedAt
    ? `Avisado às ${formatClock(localTime(a.firedAt).secOfDay)}`
    : probableOnly
      ? 'Só há ônibus com linha provável: o aviso sai escrito “linha provável”'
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
          , quando chegar aqui
        </span>
        <span class="muted small">
          {status}
          {!a.firedAt && '. '}
          {!a.firedAt &&
            (a.server ? (
              `Vale até ${until}, mesmo com o Parada fechado`
            ) : busy ? (
              'Registrando para tocar com o Parada fechado…'
            ) : (
              // Only with Parada open is less than the rider may expect: it never reads like the rest.
              <span class="warn-text">
                {failed ? FAILED_TEXT[failed] : ''}Só com o Parada aberto, até {until}
              </span>
            ))}
          {!a.firedAt && perm !== 'granted' && '. Sem notificação: vibração e aviso na tela'}
        </span>
        {!a.firedAt && !a.server && !busy && failed && (
          <button
            type="button"
            class="link-btn stop-alert-retry"
            aria-label={`Tentar de novo registrar no servidor o aviso da linha ${l.numero} para ${t.headsign}`}
            onClick={() => retryRegistration(a.id)}
          >
            Tentar de novo
          </button>
        )}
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
  ok: 'Toca quando o ônibus chega neste ponto, mesmo com o Parada fechado e a tela bloqueada, por até 2 horas. Para isso, o servidor do Parada guarda o trecho do aviso e o endereço de notificação deste aparelho até o aviso tocar ou vencer.',
  'ios-instalar':
    'No iPhone, o aviso com o Parada fechado só chega com o Parada na Tela de Início. Até lá, o aviso toca quando o ônibus chega neste ponto, com o Parada aberto e visível.',
  'ios-antigo':
    'Este iPhone usa um iOS anterior ao 16.4 e não recebe aviso com o Parada fechado. O aviso toca quando o ônibus chega neste ponto, com o Parada aberto e visível.',
  'sem-suporte':
    'Este navegador não recebe aviso com o Parada fechado. O aviso toca quando o ônibus chega neste ponto, com o Parada aberto e visível.',
  negada:
    'As notificações do Parada estão bloqueadas neste aparelho. Libere-as nas configurações do navegador para receber o aviso com o Parada fechado; até lá, ele toca quando o ônibus chega neste ponto, com o Parada aberto e visível.',
  servidor:
    'O aviso com o Parada fechado não está disponível agora. O aviso toca quando o ônibus chega neste ponto, com o Parada aberto e visível.',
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

/** What the rider is told when an alert could not be put on the server; it is tried again on its own. */
const REGISTER_NOTE: Record<RegisterFailure, string> = {
  indisponivel:
    ' Com o Parada fechado ele não chega agora; com o Parada aberto, sim. O Parada tenta registrá-lo de novo.',
  limite:
    ' Este aparelho já tem avisos demais no servidor: este só chega com o Parada aberto, até um deles tocar.',
  erro: ' O registro no servidor falhou: por enquanto ele só chega com o Parada aberto. O Parada tenta de novo.',
};

/** The reason an alert's row gives for being only with Parada open, before "Só com o Parada aberto". */
const FAILED_TEXT: Record<RegisterFailure, string> = {
  indisponivel: 'Servidor de avisos fora do ar. ',
  limite: 'Avisos demais neste aparelho. ',
  erro: 'O registro no servidor falhou. ',
};

/** The "Me avise" form: line and direction, "Ativar aviso" and "Testar aviso". */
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
  const chosen = opts.find((o) => o.trajetoId === pick) ?? opts[0];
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
      trigger: 'chegada',
    });
    startAlertWatch();
    startPush();
    let note: string;
    if (perm !== 'granted') {
      note =
        ' Sem permissão de notificação, o aviso vem com vibração e na tela, com o Parada aberto.';
    } else {
      const fence = fenceFor(net, alert);
      if (!fence?.servidor) {
        note = ' Este ponto fica perto do começo da linha: o aviso só chega com o Parada aberto.';
      } else {
        const r = await registerOnServer(net, alert, fence.cerca);
        note = r === 'ok' ? ' Vale por 2 horas, mesmo com o Parada fechado.' : REGISTER_NOTE[r];
      }
    }
    setBusy(false);
    onDone(`Aviso ativado: ${chosen.numero} para ${chosen.headsign}, quando chegar aqui.${note}`);
  };

  return (
    <form id="stop-alert-form" class="stop-alert-form" onSubmit={(e) => void activate(e)}>
      <fieldset class="stop-fieldset">
        <legend class="section-title">Avisar quando chegar aqui</legend>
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
      <button type="submit" class="btn stop-alert-go" disabled={busy}>
        Ativar aviso
      </button>
      <p class="hint" data-support={support}>
        {SUPPORT_TEXT[support]}
        {' Ônibus com linha provável também tocam, com “linha provável” no aviso.'}
      </p>
      {support === 'ios-instalar' && <IosInstall />}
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
