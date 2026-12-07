/**
 * Ir para tab (track 1F; docs/design/r4/LACUNAS-PONTOOS.md, 3.b; docs/DESIGN-COMO-CHEGAR.md):
 * the destination field first, the origin under it (the rider's location by default, with how
 * far to trust it), Casa and Trabalho as one-tap destinations, recent destinations, and
 * "Escolher no mapa". The field opens the endpoint chooser, whose query is its own (empty here).
 */
import '../styles/settings.css';
import { sheetSnap } from '../../state/layout';
import { locPhase, locStatus, userPos } from '../../state/location';
import { ensureTrip, pickMode, recents, saved } from '../../state/trip';
import { parseEndpoint, type Endpoint } from '../../state/url';
import { RouteLink, ViewHeader } from '../common';
import { IconFlag, IconHome, IconLocate, IconPlace, Svg, type P } from '../icons';
import { accuracyLabel } from '../location/locationCopy';

/** The chooser's "Escolher no mapa" glyph (src/ui/trip/shared.tsx), drawn here to keep the trip
 * chunk out of this tab. */
const IconCrosshair = (p: P) => (
  <Svg {...p}>
    <path d="M12 3v6M12 15v6M3 12h6M15 12h6" />
  </Svg>
);

/** What the origin row says under "Sua localização": the state of the rider's position. */
function originNote(): { text: string; warn: boolean } {
  const pos = userPos.value;
  const phase = locPhase.value;
  if (pos?.source === 'manual') return { text: 'local escolhido por você', warn: false };
  if (pos) {
    const approx = phase === 'approximate' || phase === 'outside-area';
    return {
      text: `${approx ? 'localização aproximada,' : 'precisão'} ${accuracyLabel(pos.accuracyM)}`,
      warn: approx,
    };
  }
  if (phase === 'denied')
    return { text: 'sem permissão de localização: toque para escolher de onde sair', warn: true };
  if (phase === 'unavailable' || phase === 'timeout')
    return { text: 'localização indisponível: toque para escolher de onde sair', warn: true };
  if (locStatus.value === 'pending') return { text: 'procurando sua localização…', warn: false };
  return { text: 'pedida ao calcular o caminho', warn: false };
}

export function GoView() {
  const s = saved.value;
  const rec = recents.value;
  const note = originNote();
  return (
    <>
      <ViewHeader title="Ir para" back={false} />
      {/* A link drawn as the field: the chooser holds the real input, empty on arrival. */}
      <div class="settings-go-wrap" data-peek-end>
        <RouteLink
          class="search settings-go-field"
          to={{ view: 'choose', end: 'para' }}
          aria-label="Buscar destino"
        >
          <span class="search-icon" aria-hidden="true">
            <IconFlag size={20} stroke={1.5} />
          </span>
          <span class="settings-go-placeholder">Para onde? Ex.: UFMT…</span>
        </RouteLink>
      </div>
      <ul class="list" aria-label="Partida">
        <li>
          <RouteLink
            class="row"
            to={{ view: 'choose', end: 'de' }}
            aria-label={`Partida: sua localização, ${note.text}. Alterar partida.`}
          >
            <span class="row-icon" aria-hidden="true">
              <IconLocate size={20} stroke={1.5} />
            </span>
            <span class="row-main">
              <span>Sua localização</span>
              <span class={`small ${note.warn ? 'settings-warn' : 'muted'}`}>
                Partida · {note.text}
              </span>
            </span>
            <span class="row-end">Alterar</span>
          </RouteLink>
        </li>
      </ul>

      <h3 class="section-title">Lugares salvos</h3>
      <ul class="list" aria-label="Lugares salvos">
        {(['casa', 'trabalho'] as const).map((w) => {
          const label = w === 'casa' ? 'Casa' : 'Trabalho';
          const Icon = w === 'casa' ? IconHome : IconPlace;
          const p = s[w];
          const icon = (
            <span class="row-icon" aria-hidden="true">
              <Icon size={20} stroke={1.5} />
            </span>
          );
          return p ? (
            <li key={w} class="settings-pair">
              <RouteLink class="row" to={{ view: 'trip', to: { kind: w } }}>
                {icon}
                <span class="row-main">
                  <span>{label}</span>
                  <span class="muted small" translate={false}>
                    {p.name}
                    {p.detail && ` · ${p.detail}`}
                  </span>
                </span>
              </RouteLink>
              <RouteLink
                class="link-btn"
                to={{ view: 'choose', end: w }}
                aria-label={`Alterar ${w}`}
              >
                Alterar
              </RouteLink>
            </li>
          ) : (
            <li key={w}>
              <RouteLink class="row" to={{ view: 'choose', end: w }}>
                {icon}
                <span class="row-main">
                  <span>{w === 'casa' ? 'Definir casa' : 'Definir trabalho'}</span>
                  <span class="muted small">Depois, um toque calcula o caminho.</span>
                </span>
              </RouteLink>
            </li>
          );
        })}
      </ul>

      {rec.length > 0 && (
        <>
          <h3 class="section-title">Destinos recentes</h3>
          <ul class="list" aria-label="Destinos recentes">
            {rec.map((p) => {
              const e: Endpoint | null = parseEndpoint(p.token);
              return (
                e && (
                  <li key={p.token}>
                    <RouteLink class="row" to={{ view: 'trip', to: e }}>
                      <span class="row-icon" aria-hidden="true">
                        <IconPlace size={20} stroke={1.5} />
                      </span>
                      <span class="row-main">
                        <span translate={false}>{p.name}</span>
                        {p.detail && (
                          <span class="muted small" translate={false}>
                            {p.detail}
                          </span>
                        )}
                      </span>
                    </RouteLink>
                  </li>
                )
              );
            })}
          </ul>
        </>
      )}

      <ul class="list">
        <li>
          <button
            type="button"
            class="row"
            onClick={() => {
              void ensureTrip();
              pickMode.value = { end: 'para', ctx: {} };
              sheetSnap.value = 'peek';
            }}
          >
            <span class="row-icon" aria-hidden="true">
              <IconCrosshair size={20} stroke={1.5} />
            </span>
            <span class="row-main">Escolher no mapa</span>
          </button>
        </li>
      </ul>
      <p class="hint settings-hint">
        A duração aparece sempre como faixa (por exemplo, 32–45&nbsp;min): o ônibus pode adiantar ou
        atrasar.
      </p>
    </>
  );
}
