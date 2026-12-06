/**
 * What the rider is told about their own location: a card over the map (any view but Perto, which
 * carries the same words in its list as LocationNote), the "Ajustar no mapa" mode, and the
 * hand-set state. Strings in ./locationCopy.ts.
 */
import '../styles/location.css';
import { signal } from '@preact/signals';
import { useEffect } from 'preact/hooks';
import {
  adjusting,
  locPhase,
  locRefining,
  requestLocation,
  setManualLocation,
  userPos,
} from '../../state/location';
import { sheetSnap, isWide } from '../../state/layout';
import { route } from '../../state/router';
import { mapBridge } from '../../state/trip';
import { IconClose } from '../icons';
import { ADJUST_TITLE, locMessage, MANUAL_TITLE, type LocMessage } from './locationCopy';

/** The card's text the rider closed; it comes back when the text changes. */
const dismissed = signal('');

/** Opens "Ajustar no mapa"; on phones the sheet drops to its lowest snap so the map shows. */
export function startAdjust(): void {
  if (!isWide.peek()) sheetSnap.value = 'peek';
  adjusting.value = true;
}

function confirmAdjust(): void {
  const c = mapBridge.center();
  // No map yet (its chunk is still loading): stay in the mode rather than drop the rider's intent.
  if (c) setManualLocation(c.lat, c.lng);
}

function Actions({ m }: { m: LocMessage }) {
  if (!m.adjust && !m.retry) return null;
  return (
    <div class="loc-actions">
      {m.adjust && (
        <button type="button" class="btn" onClick={startAdjust}>
          Ajustar no mapa
        </button>
      )}
      {m.retry && (
        <button type="button" class="btn btn-quiet" onClick={requestLocation}>
          Tentar de novo
        </button>
      )}
    </div>
  );
}

function AdjustCard() {
  useEffect(() => {
    requestAnimationFrame(() => document.querySelector<HTMLElement>('.loc-confirm')?.focus());
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') adjusting.value = false;
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, []);
  return (
    <div class="loc-card" role="group" aria-label="Ajustar sua localização">
      <p class="loc-title">{ADJUST_TITLE}</p>
      <div class="loc-actions">
        <button type="button" class="btn loc-confirm" onClick={confirmAdjust}>
          Usar este local
        </button>
        <button type="button" class="btn btn-quiet" onClick={() => (adjusting.value = false)}>
          Cancelar
        </button>
      </div>
    </div>
  );
}

/** The current message, or null; a hand-set position has its own. */
function current(): { key: string; m: LocMessage | null; manual: boolean } {
  const u = userPos.value;
  if (u?.source === 'manual') return { key: 'manual', m: null, manual: true };
  const ph = locPhase.value;
  const m = locMessage(ph, u?.accuracyM ?? null, locRefining.value);
  return { key: m ? `${ph}|${m.title}` : '', m, manual: false };
}

function ManualBody() {
  return (
    <>
      <p class="loc-title">{MANUAL_TITLE}</p>
      <div class="loc-actions">
        <button type="button" class="btn btn-quiet" onClick={requestLocation}>
          Usar localização do aparelho
        </button>
      </div>
    </>
  );
}

/** Over the map: hidden on Perto (the list says it) and once closed, back when the text changes. */
export function LocationCard() {
  if (adjusting.value) return <AdjustCard />;
  const { key, m, manual } = current();
  // Perto says it in its list; on Início the list may be out of sight under the sheet, so the card stays.
  if ((!m && !manual) || route.value.view === 'near' || dismissed.value === key) return null;
  return (
    <div class={`loc-card${m?.warn ? ' loc-warn' : ''}`} role="status">
      <div class="loc-head">
        {manual ? <p class="loc-title">{MANUAL_TITLE}</p> : <p class="loc-title">{m!.title}</p>}
        <button
          type="button"
          class="icon-btn"
          aria-label="Fechar aviso de localização"
          onClick={() => (dismissed.value = key)}
        >
          <IconClose size={20} />
        </button>
      </div>
      {m?.detail && <p class="loc-detail">{m.detail}</p>}
      {manual ? (
        <div class="loc-actions">
          <button type="button" class="btn btn-quiet" onClick={requestLocation}>
            Usar localização do aparelho
          </button>
        </div>
      ) : (
        <Actions m={m!} />
      )}
    </div>
  );
}

/**
 * In Perto (and anywhere a list depends on the location): the same words inline. For the states
 * with no position it is the whole answer; otherwise a line above the list.
 */
export function LocationNote() {
  const { m, manual } = current();
  if (manual)
    return (
      <div class="loc-note" role="status">
        <ManualBody />
      </div>
    );
  if (!m) return null;
  return (
    <div class={`loc-note${m.warn ? ' loc-warn' : ''}`} role="status">
      <p class="loc-title">{m.title}</p>
      {m.detail && <p class="loc-detail">{m.detail}</p>}
      <Actions m={m} />
    </div>
  );
}
