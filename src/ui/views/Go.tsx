/**
 * Ir para tab (track 1F owns it from here; docs/design/r4/CONTRATOS.md). Contracts stub: the "Ir
 * para" section of the retired Início.
 */
import { sheetSnap } from '../../state/layout';
import { ensureTrip, pickMode, recents, RECENTS_SHOWN, saved } from '../../state/trip';
import { parseEndpoint, type Endpoint } from '../../state/url';
import { RouteLink, ViewHeader } from '../common';
import { IconHome, IconLocate, IconPlace } from '../icons';

/** Ir para tab: Casa, Trabalho, up to 3 recent destinations, "Escolher no mapa". */
export function GoView() {
  const s = saved.value;
  const rec = recents.value.slice(0, RECENTS_SHOWN);
  return (
    <>
      <ViewHeader title="Ir para" back={false} />
      <ul class="list" aria-label="Destinos">
        {(['casa', 'trabalho'] as const).map((w) => {
          const label = w === 'casa' ? 'Casa' : 'Trabalho';
          const icon = (
            <span class="row-icon" aria-hidden="true">
              {w === 'casa' ? (
                <IconHome size={20} stroke={1.5} />
              ) : (
                <IconPlace size={20} stroke={1.5} />
              )}
            </span>
          );
          return s[w] ? (
            <li key={w} class="goto-row">
              <RouteLink class="row" to={{ view: 'trip', to: { kind: w } }}>
                {icon}
                <span class="row-main">{label}</span>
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
                <span class="row-main">{w === 'casa' ? 'Definir casa' : 'Definir trabalho'}</span>
              </RouteLink>
            </li>
          );
        })}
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
                    {p.detail && <span class="muted small">{p.detail}</span>}
                  </span>
                </RouteLink>
              </li>
            )
          );
        })}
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
              <IconLocate size={20} stroke={1.5} />
            </span>
            <span class="row-main">Escolher no mapa</span>
          </button>
        </li>
      </ul>
    </>
  );
}
